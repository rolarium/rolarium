import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { AccountState } from "./accountContract";
import { startWebAccount, type WebAccountState } from "./webAccount";

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
const signedIn = (activeRoleId: string): AccountState => ({
  status: "signed-in",
  offline: false,
  activeRoleId,
  user: { name: "Ada", email: null, roles: [] },
});

let states: Array<WebAccountState>;
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const start = () => startWebAccount((state) => states.push(state));

beforeEach(() => {
  states = [];
  fetchMock.mockReset();
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("document", { hidden: false, addEventListener: () => {} });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("ignores an answer older than the user's last choice", async () => {
  let answerLate = (_response: Response) => {};
  fetchMock.mockReturnValueOnce(new Promise((resolve) => (answerLate = resolve)));
  const account = start();
  fetchMock.mockResolvedValueOnce(json({ state: signedIn("qa") }));
  await account.setActiveRole("qa");
  answerLate(json({ state: signedIn("sales") }));
  await vi.advanceTimersByTimeAsync(0);
  expect(states).toEqual([signedIn("qa")]);
});

it.each([
  ["a page served on its own", () => new Response("<html>", { status: 200 }), "disabled"],
  ["a server without the route", () => new Response("", { status: 404 }), "disabled"],
  ["a browser T3 Code has not let in", () => json({}, 401), "unpaired"],
])("stops asking for %s", async (_case, response, status) => {
  fetchMock.mockImplementation(async () => response());
  start();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(states).toEqual([{ status }]);
  expect(fetchMock).toHaveBeenCalledOnce();
});

it("keeps the last state while the server does not answer, and asks again", async () => {
  fetchMock.mockResolvedValueOnce(json({ state: signedIn("qa") }));
  start();
  await vi.advanceTimersByTimeAsync(0);
  fetchMock.mockRejectedValueOnce(new TypeError("offline"));
  await vi.advanceTimersByTimeAsync(20_000);
  expect(states).toEqual([signedIn("qa")]);
  fetchMock.mockResolvedValueOnce(json({ state: { status: "signed-out" } }));
  await vi.advanceTimersByTimeAsync(20_000);
  expect(states.at(-1)).toEqual({ status: "signed-out" });
});
