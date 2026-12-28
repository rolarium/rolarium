import type { AccountBridge, AccountState, WorkflowCall } from "@rolarium/client/account";
import { RoleHome } from "@rolarium/client";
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
    setActiveRole: vi.fn(async (_id: string) => {}),
    callWorkflows: vi.fn(async (_call: WorkflowCall) => ({ status: 0, body: null as unknown })),
    onChange: (next: (state: AccountState) => void) => {
      listener = next;
      return () => {};
    },
  } satisfies AccountBridge;
  Object.assign(window, { rolariumAccount: bridge });
  return { ...bridge, change: (state: AccountState) => listener(state) };
});

const PULL_REQUESTS = {
  id: "pull-requests",
  label: "Pull request",
  icon: "pull-requests",
  type: "page",
};
const assigned = (id: string) => ({
  id,
  name: id,
  version: 1,
  config: {
    schema: 1,
    name: id,
    shortName: "XX",
    screens: [
      { id: "chat", label: "Chat", icon: "chat", type: "page", page: "chat" },
      ...(id === "qa" ? [] : [{ ...PULL_REQUESTS, page: "pull-requests" }]),
    ],
  },
});

const signedIn = (...roles: ReadonlyArray<string>): AccountState => ({
  status: "signed-in",
  offline: false,
  activeRoleId: null,
  user: { name: "Ada", email: "ada@example.test", roles: roles.map(assigned) },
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
  const selector = page.getByRole("button", { name: /Change role/ });

  await page.getByRole("button", { name: "Sign in with your browser" }).click();
  expect(desktop.signIn).toHaveBeenCalledOnce();
  await expect.element(chatPage).not.toBeInTheDocument();

  desktop.change(signedIn());
  await expect.element(page.getByText("You do not have a role yet")).toBeVisible();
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
  expect(desktop.setActiveRole).toHaveBeenLastCalledWith("software-engineer");
  await expect.element(page.getByRole("button", { name: "Pull request" })).toBeVisible();

  // Another window chooses a role.
  desktop.change({ ...signedIn("qa", "software-engineer"), activeRoleId: "qa" } as AccountState);
  await expect.element(page.getByRole("button", { name: "Pull request" })).not.toBeInTheDocument();
  await selector.click();
  await page.getByRole("menuitemradio", { name: "software-engineer" }).click();
  await expect.element(page.getByRole("button", { name: "Pull request" })).toBeVisible();

  // An admin removes the active role.
  desktop.change(signedIn("qa"));
  await vi.waitFor(() => expect(desktop.setActiveRole).toHaveBeenLastCalledWith("qa"));
  await expect.element(page.getByRole("button", { name: "Pull request" })).not.toBeInTheDocument();

  await page.getByRole("button", { name: "Account: Ada" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  expect(desktop.signOut).toHaveBeenCalledOnce();
  desktop.change({ status: "signed-out" });
  await expect.element(chatPage).not.toBeInTheDocument();
});

it("starts on the role's first screen and turns a published button into a draft", async () => {
  const root = createRootRoute({ component: Outlet });
  const at = (path: string, component: () => React.ReactNode) =>
    createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({
    routeTree: root.addChildren([
      at("/", () => <p>chat page</p>),
      at("/org", RoleHome),
      at("/new", () => <p>draft page</p>),
      at("/welcome", () => <p>welcome page</p>),
    ]),
    history: createMemoryHistory({ initialEntries: ["/welcome"] }),
  });
  const buttons = [
    {
      id: "brief",
      label: "Scheda cliente",
      fields: [{ id: "who", label: "Cliente" }],
      run: { type: "prompt", prompt: "Scheda su {{who}}" },
    },
    { id: "offer", label: "Scrivi un'offerta", fields: [], run: { type: "skill", skill: "offer" } },
    { id: "later", label: "Avvia il workflow", fields: [], run: { type: "later" } },
  ];
  const blocks = (id: string, title: string, content: ReadonlyArray<unknown>) => ({
    id,
    label: id,
    icon: "people",
    type: "blocks",
    title,
    blocks: content,
  });
  const publish = (title: string): AccountState => ({
    status: "signed-in",
    offline: false,
    activeRoleId: null,
    user: {
      name: "Ada",
      email: null,
      roles: [
        {
          ...assigned("sales"),
          config: {
            ...assigned("sales").config,
            screens: [
              blocks("clienti", title, [
                { type: "text", text: "<b>Dati riservati</b>" },
                { type: "buttons", buttons },
              ]),
              blocks("guida", "Guida alle vendite", [{ type: "text", text: "Prima ascolta." }]),
            ],
          },
        },
      ],
    },
  });
  desktop.change(publish("I tuoi clienti"));
  await using _screen = await render(<AppRoot router={router as unknown as AppRouter} />);

  await expect.element(page.getByText("welcome page")).toBeVisible();
  router.history.push("/");
  await expect.element(page.getByRole("heading", { name: "I tuoi clienti" })).toBeVisible();
  await expect.element(page.getByText("<b>Dati riservati</b>")).toBeVisible();
  await expect.element(page.getByText("Avvia il workflow")).not.toBeInTheDocument();

  // A new publication reaches the open page.
  desktop.change(publish("Clienti e contatti"));
  await expect.element(page.getByRole("heading", { name: "Clienti e contatti" })).toBeVisible();

  await page.getByRole("button", { name: "guida" }).click();
  await expect.element(page.getByText("Prima ascolta.")).toBeVisible();
  await page.getByRole("button", { name: "clienti" }).click();

  await page.getByRole("button", { name: "Scheda cliente" }).click();
  await page.getByLabelText("Cliente").fill("Acme");
  await page.getByRole("button", { name: "Open the draft in the chat" }).click();
  await expect.element(page.getByText("draft page")).toBeVisible();
  expect(router.state.location.search).toEqual({ prompt: "Scheda su Acme" });

  await page.getByRole("button", { name: "clienti" }).click();
  await page.getByRole("button", { name: "Scrivi un'offerta" }).click();
  await expect.element(page.getByText("draft page")).toBeVisible();
  expect(router.state.location.search).toEqual({ prompt: "$offer" });
});

it("starts a workflow from a button and answers the steps that wait", async () => {
  const root = createRootRoute({ component: Outlet });
  const at = (path: string, component: () => React.ReactNode) =>
    createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({
    routeTree: root.addChildren([
      at("/", () => <p>chat page</p>),
      at("/org", RoleHome),
      at("/new", () => <p>draft page</p>),
    ]),
    history: createMemoryHistory({ initialEntries: ["/org"] }),
  });
  const task = { runId: "r1", workflow: "PRD", openedAt: "2026-12-28T08:00:00Z", ownWork: false };
  let tasks: Array<unknown> = [
    { ...task, position: 0, type: "chat", title: "Write", content: "Write about SSO" },
    { ...task, position: 1, type: "approval", title: "Check", content: "Mine", ownWork: true },
  ];
  const calls: Array<WorkflowCall> = [];
  desktop.callWorkflows.mockImplementation(async (call) => {
    if (call.call === "list") {
      const fields = [{ id: "topic", label: "Topic" }];
      return { status: 200, body: { startable: [{ id: "prd", version: 3, name: "PRD", fields }] } };
    }
    if (call.call === "tasks") return { status: 200, body: { tasks, more: false } };
    if (call.call === "runs") return { status: 200, body: { runs: [], more: false } };
    calls.push(call);
    if (call.call === "answer" && call.result === "Too short") {
      return { status: 422, body: { error: "incomplete", missing: ["title", "Goal"] } };
    }
    if (call.call === "answer") tasks = [];
    return { status: call.call === "start" ? 201 : 204, body: null };
  });
  const home = {
    id: "home",
    label: "Home",
    icon: "home",
    type: "blocks",
    title: "Home",
    blocks: [
      {
        type: "buttons",
        buttons: [
          { id: "go", label: "New PRD", fields: [], run: { type: "workflow", workflow: "prd" } },
        ],
      },
    ],
  };
  const todo = { id: "todo", label: "To do", icon: "home", type: "page", page: "workflow-tasks" };
  desktop.change({
    ...signedIn("po"),
    user: {
      name: "Ada",
      email: null,
      roles: [{ ...assigned("po"), config: { ...assigned("po").config, screens: [home, todo] } }],
    },
  } as AccountState);
  await using _screen = await render(<AppRoot router={router as unknown as AppRouter} />);

  await page.getByRole("button", { name: "New PRD" }).click();
  await page.getByLabelText("Topic").fill("SSO");
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByRole("button", { name: "Open To do" }).click();

  await expect.element(page.getByText(/^Someone else must approve this/)).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Approve" })).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Open the draft in the chat" }).click();
  await expect.element(page.getByText("draft page")).toBeVisible();
  expect(router.state.location.search).toEqual({ prompt: "Write about SSO" });

  await page.getByRole("button", { name: "To do" }).click();
  await page.getByRole("textbox", { name: "Result" }).fill("Too short");
  await page.getByRole("button", { name: "Hand in" }).click();
  await expect
    .element(page.getByText("Not complete yet. Still to write: title, Goal."))
    .toBeVisible();
  await expect.element(page.getByRole("textbox", { name: "Result" })).toHaveValue("Too short");
  await page.getByRole("textbox", { name: "Result" }).fill("The text");
  await page.getByRole("button", { name: "Hand in" }).click();
  await expect.element(page.getByText("Nothing is waiting.")).toBeVisible();
  const role = "po";
  expect(calls).toEqual([
    { role, call: "start", workflow: "prd", version: 3, input: { topic: "SSO" } },
    { role, call: "answer", run: "r1", position: 0, outcome: "done", result: "Too short" },
    { role, call: "answer", run: "r1", position: 0, outcome: "done", result: "The text" },
  ]);
});

it("reaches the role's first screen before T3 Code can open a page of its own", async () => {
  const root = createRootRoute({ component: Outlet });
  const chatMounted = vi.fn();
  const at = (path: string, component: () => React.ReactNode) =>
    createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({
    routeTree: root.addChildren([
      at("/", () => {
        chatMounted();
        return <p>chat page</p>;
      }),
      at("/org", () => <p>role page</p>),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  // As T3 Code does while the page starts.
  await router.load();
  const { config } = assigned("sales");
  const home = {
    id: "home",
    label: "Home",
    icon: "home",
    type: "blocks",
    title: "Home",
    blocks: [],
  };
  desktop.change({
    ...signedIn("sales"),
    user: {
      name: "Ada",
      email: null,
      roles: [{ ...assigned("sales"), config: { ...config, screens: [home, ...config.screens] } }],
    },
  } as AccountState);
  await using _screen = await render(<AppRoot router={router as unknown as AppRouter} />);
  await expect.element(page.getByText("role page")).toBeVisible();
  expect(chatMounted).not.toHaveBeenCalled();
});
