import type { AccountBridge, AccountState } from "@rolegate/client/account";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from "@tanstack/react-router";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../test/render";
import { AppRoot } from "./AppRoot";
import type { AppRouter } from "./router";

// The desktop preload runs before any page script, so the bridge must exist before the imports.
const desktop = vi.hoisted(() => {
  let listener: (state: AccountState) => void = () => {};
  const bridge = {
    getState: async () => ({ status: "signed-out" as const }),
    signIn: vi.fn(async () => {}),
    cancelSignIn: vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
    onChange: (next: (state: AccountState) => void) => {
      listener = next;
      return () => {};
    },
  } satisfies AccountBridge;
  Object.assign(window, { rolegateAccount: bridge });
  return { ...bridge, change: (state: AccountState) => listener(state) };
});

const signedIn = (...roles: ReadonlyArray<string>): AccountState => ({
  status: "signed-in",
  offline: false,
  user: { name: "Ada", email: "ada@example.test", roles: roles.map((id) => ({ id, name: id })) },
});

it("shows the app only to a signed-in user, with the roles the server assigned", async () => {
  const root = createRootRoute({ component: Outlet });
  const chat = createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => <p>chat page</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([chat]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await using _screen = await render(<AppRoot router={router as unknown as AppRouter} />);
  const chatPage = page.getByText("chat page");
  const selector = page.getByRole("button", { name: /Cambia ruolo/ });

  await page.getByRole("button", { name: "Accedi con il browser" }).click();
  expect(desktop.signIn).toHaveBeenCalledOnce();
  await expect.element(chatPage).not.toBeInTheDocument();

  desktop.change(signedIn());
  await expect.element(page.getByText("Non hai ancora un ruolo")).toBeVisible();
  await expect.element(chatPage).not.toBeInTheDocument();

  desktop.change(signedIn("qa"));
  await expect.element(chatPage).toBeVisible();
  await expect.element(selector).not.toBeInTheDocument();

  desktop.change(signedIn("qa", "software-engineer"));
  await selector.click();
  expect(
    page
      .getByRole("menuitemradio")
      .elements()
      .map((item) => item.textContent),
  ).toEqual(["qa", "software-engineer"]);
  await page.getByRole("menuitemradio", { name: "software-engineer" }).click();
  await expect.element(page.getByRole("button", { name: "Pull request" })).toBeVisible();

  // An admin removes the active role.
  desktop.change(signedIn("qa"));
  await expect.element(page.getByRole("button", { name: "Pull request" })).not.toBeInTheDocument();

  await page.getByRole("button", { name: "Account: Ada" }).click();
  await page.getByRole("menuitem", { name: "Esci" }).click();
  expect(desktop.signOut).toHaveBeenCalledOnce();
  desktop.change({ status: "signed-out" });
  await expect.element(chatPage).not.toBeInTheDocument();
});
