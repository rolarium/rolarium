import type { AccountBridge, AccountState, WorkflowCall } from "@rolarium/client/account";
import { type OpenStep, RoleHome } from "@rolarium/client";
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

const EMPTY_STEP = {
  position: 0,
  open: true,
  title: "Write",
  project: { name: "Shop" },
  draft: "",
  draftVersion: 0,
  rejection: null,
  missing: [] as ReadonlyArray<string>,
};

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
      at("/org", () => <RoleHome onOpenStep={async () => true} />),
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
  // The chat does not open right after the start.
  const openStep = vi.fn(async () => true).mockResolvedValueOnce(false);
  const root = createRootRoute({ component: Outlet });
  const at = (path: string, component: () => React.ReactNode) =>
    createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({
    routeTree: root.addChildren([
      at("/", () => <p>chat page</p>),
      at("/org", () => <RoleHome onOpenStep={openStep} />),
    ]),
    history: createMemoryHistory({ initialEntries: ["/org"] }),
  });
  const task = {
    runId: "r1",
    stepId: "draft",
    project: "Shop",
    workflow: "PRD",
    openedAt: "2026-12-28T08:00:00Z",
    ownWork: false,
    previews: [],
  };
  const published = { position: 2, step: "Publish", task: false, title: "SSO", problem: null };
  const publications = [
    { ...published, view: null, place: "Docs · full", url: null, document: "SSO.md" },
    { ...published, view: "official", place: "Wiki", url: "https://wiki.example/1", document: "1" },
    {
      ...published,
      task: true,
      title: "Pay",
      view: null,
      place: "Jira",
      url: null,
      document: "A-1",
    },
  ];
  const failure = {
    ...published,
    view: "official",
    place: "Wiki",
    problem: "conflict",
    title: null,
  };
  let runStatus = "not_published";
  const official = {
    task: false,
    view: "official",
    place: "Wiki",
    title: "SSO",
    markdown: "The public part",
  };
  let tasks: Array<unknown> = [
    {
      ...task,
      position: 0,
      type: "chat",
      title: "Write",
      content: "Write about SSO",
      about: { title: "Access", url: null },
    },
    { ...task, position: 1, type: "approval", title: "Check", content: "Mine", ownWork: true },
    {
      ...task,
      position: 3,
      type: "approval",
      title: "Decide",
      content: "All",
      previews: [official, { ...official, task: true, title: "Pay", markdown: "The task" }],
    },
  ];
  const calls: Array<WorkflowCall> = [];
  const writing = { ...EMPTY_STEP };
  desktop.callWorkflows.mockImplementation(async (call) => {
    if (call.call === "list") {
      const fields = [{ id: "topic", label: "Topic" }];
      const projects = [
        { id: "p1", name: "Shop" },
        { id: "p2", name: "Vault" },
      ];
      const startable = [{ id: "prd", version: 3, name: "PRD", fields, about: ["brief"] }];
      const brief = { template: "brief", project: "p2", publishedAt: task.openedAt, related: [] };
      const done = [{ run: "d1", title: "Earlier", url: "https://wiki.example/2" }];
      const documents = [
        { ...brief, run: "b1", title: "Access", related: done },
        { ...brief, run: "b2", title: "Of the shop", project: "p1" },
        { ...brief, run: "b3", title: "Another kind", template: "adr" },
      ];
      const changeable = [
        { run: "old", workflow: "prd", project: "Shop", title: "Pay", publishedAt: task.openedAt },
        {
          run: "x",
          workflow: "adr",
          project: "Shop",
          title: "Not this",
          publishedAt: task.openedAt,
        },
      ];
      return { status: 200, body: { startable, projects, changeable, published: documents } };
    }
    if (call.call === "tasks") return { status: 200, body: { tasks, more: false } };
    if (call.call === "runs") {
      const run = { id: "r1", name: "PRD", startedAt: task.openedAt };
      const runs = [
        { ...run, id: "r2", status: "completed" },
        { ...run, status: runStatus },
      ];
      return { status: 200, body: { runs, more: false } };
    }
    if (call.call === "run") {
      const failed = runStatus === "not_published";
      return { status: 200, body: { tasks: [], publications: failed ? [failure] : publications } };
    }
    if (call.call === "conversation") return { status: 200, body: writing };
    calls.push(call);
    if (call.call === "draft") {
      Object.assign(writing, { draft: call.content, draftVersion: writing.draftVersion + 1 });
      return { status: 200, body: { version: writing.draftVersion, missing: [] } };
    }
    if (call.call === "answer" && call.result === "Too short") {
      return { status: 422, body: { error: "incomplete", missing: ["title", "Goal"] } };
    }
    if (call.call === "answer") tasks = [];
    if (call.call === "publish") runStatus = "completed";
    if (call.call === "revise") return { status: 409, body: { error: "not_changeable" } };
    return call.call === "start"
      ? { status: 201, body: { id: "r1" } }
      : { status: 204, body: null };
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
  // Someone else began to change it first.
  const document = page.getByRole("combobox", { name: "Document" });
  await expect.element(page.getByRole("option", { name: /Not this/ })).not.toBeInTheDocument();
  await document.selectOptions("old");
  await expect.element(page.getByLabelText("Topic")).not.toBeInTheDocument();
  await page.getByLabelText("What should change?").fill("No card");
  await page.getByRole("button", { name: "Start" }).click();
  await expect.element(page.getByText(/^Someone else is changing this/)).toBeVisible();
  await page.getByLabelText("Topic").fill("SSO");
  await expect.element(page.getByRole("button", { name: "Start" })).toBeDisabled();
  const about = page.getByRole("combobox", { name: "About" });
  await expect.element(about).not.toBeInTheDocument();
  await page.getByRole("combobox", { name: "Project" }).selectOptions("Vault");
  expect(about.element().querySelectorAll("option")).toHaveLength(2);
  await about.selectOptions("b1");
  const earlier = page.getByRole("link", { name: "Earlier" });
  await expect.element(earlier).toHaveAttribute("href", "https://wiki.example/2");
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByRole("button", { name: "Open To do" }).click();
  const first = { run: "r1", step: "draft", title: "Write", openedAt: task.openedAt };
  expect(openStep).toHaveBeenCalledExactlyOnceWith(first);

  await expect.element(page.getByText(/^Someone else must approve this/)).toBeVisible();
  await expect.element(page.getByText("About: Access")).toBeVisible();
  const mine = page.getByRole("article", { name: "Check" });
  await expect.element(mine.getByRole("button", { name: "Approve" })).not.toBeInTheDocument();
  await page.getByText("View “official” · Wiki").first().click();
  await expect.element(page.getByText("The public part")).toBeVisible();
  await page.getByText("Pay · Wiki").click();
  await expect.element(page.getByText("The task")).toBeVisible();

  // It opens by itself: this person has something to do.
  await expect.element(page.getByText(/^Someone changed it there/)).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  const link = page.getByRole("link", { name: "SSO" });
  await expect.element(link).toHaveAttribute("href", "https://wiki.example/1");
  await expect.element(page.getByText("(SSO.md)")).toBeVisible();
  await expect.element(page.getByText("· Created · Jira")).toBeVisible();
  await page.getByRole("button", { name: "Write it with the agent" }).click();
  expect(openStep).toHaveBeenCalledTimes(2);

  await page.getByRole("button", { name: "Open the draft here" }).click();
  await page.getByRole("textbox", { name: "Draft" }).fill("Too short");
  await page.getByRole("button", { name: "Hand in" }).click();
  await expect
    .element(page.getByText("Not complete yet. Still to write: title, Goal."))
    .toBeVisible();
  await expect.element(page.getByRole("textbox", { name: "Draft" })).toHaveValue("Too short");
  await page.getByRole("textbox", { name: "Draft" }).fill("The text");
  await page.getByRole("button", { name: "Hand in" }).click();
  await expect.element(page.getByText("Nothing is waiting.")).toBeVisible();
  const role = "po";
  // How often it saves meanwhile depends on the clock.
  expect(calls.filter(({ call }) => call !== "draft")).toEqual([
    { role, call: "revise", workflow: "prd", version: 3, revises: "old", request: "No card" },
    {
      role,
      call: "start",
      workflow: "prd",
      version: 3,
      input: { topic: "SSO" },
      project: "p2",
      about: "b1",
    },
    { role, call: "publish", run: "r1" },
    { role, call: "answer", run: "r1", position: 0, outcome: "done", result: "Too short" },
    { role, call: "answer", run: "r1", position: 0, outcome: "done", result: "The text" },
  ]);
});

it("writes a task from a button and creates it with one confirmation", async () => {
  const openStep = vi.fn(async () => false);
  const root = createRootRoute({ component: Outlet });
  const org = createRoute({
    getParentRoute: () => root,
    path: "/org",
    component: () => <RoleHome onOpenStep={openStep} />,
  });
  const router = createRouter({
    routeTree: root.addChildren([org]),
    history: createMemoryHistory({ initialEntries: ["/org"] }),
  });
  const openedAt = "2026-12-28T08:00:00Z";
  const preview = { place: "Jira · Shop", title: "Charged twice", markdown: "The public part" };
  const creation = { created: null as object | null, uncertain: false, preview };
  const step = { ...EMPTY_STEP, missing: ["title"] as ReadonlyArray<string>, creation };
  let answers = ["access_denied", "unreachable"];
  const calls: Array<WorkflowCall> = [];
  desktop.callWorkflows.mockImplementation(async (call) => {
    if (call.call === "conversation") return { status: 200, body: structuredClone(step) };
    if (call.call === "task-templates") {
      const projects = [
        { id: "p1", name: "Shop" },
        { id: "p2", name: "Vault" },
      ];
      const templates = [{ id: "defect", name: "Defect" }];
      const old = { step: "task", project: "Shop", title: null, openedAt };
      const drafts = [
        { ...old, id: "d1", template: "defect", title: "Charged twice" },
        { ...old, id: "d2", template: "issue" },
      ];
      return { status: 200, body: { templates, projects, drafts } };
    }
    if (call.call === "draft") {
      Object.assign(step, { draft: call.content, draftVersion: step.draftVersion + 1 });
      step.missing = call.content.startsWith("# ") ? [] : ["title"];
      return { status: 200, body: { version: step.draftVersion, missing: step.missing } };
    }
    if (call.call !== "new-task" && call.call !== "create-task") {
      return { status: 200, body: { tasks: [], more: false } };
    }
    calls.push(call);
    if (call.call === "new-task") {
      return { status: 201, body: { id: "d1", step: "task", openedAt } };
    }
    const [problem, ...others] = answers;
    answers = others;
    if (problem) {
      creation.uncertain = problem === "unreachable";
      return { status: 422, body: { error: "not_created", problem } };
    }
    const url = "https://jira.example/SHOP-1";
    creation.created = { id: "SHOP-1", title: "Charged twice", url, place: preview.place };
    return { status: 201, body: creation.created };
  });
  const run = { type: "task", template: "defect" };
  const buttons = [{ id: "report", label: "Report a defect", fields: [], run }];
  const blocks = [{ type: "buttons", buttons }];
  const home = { id: "home", label: "Home", icon: "home", type: "blocks", title: "Home", blocks };
  const role = assigned("po");
  desktop.change({
    ...signedIn("po"),
    user: {
      name: "Ada",
      email: null,
      roles: [{ ...role, config: { ...role.config, screens: [home] } }],
    },
  } as AccountState);
  await using _screen = await render(<AppRoot router={router as unknown as AppRouter} />);

  await page.getByRole("button", { name: "Report a defect" }).click();
  await expect.element(page.getByRole("button", { name: "Write it here" })).toBeDisabled();
  await page.getByRole("combobox", { name: "Project" }).selectOptions("Vault");
  await page.getByRole("button", { name: "Write it with the agent" }).click();
  await expect.element(page.getByText("The chat did not open. Try again.")).toBeVisible();
  expect(openStep).toHaveBeenCalledWith({
    run: "d1",
    step: "task",
    title: "New: Defect",
    openedAt,
  });
  await page.getByRole("button", { name: "Write it here" }).click();
  // Whoever goes back finds it again.
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Report a defect" }).click();
  await expect.element(page.getByText("Untitled")).not.toBeInTheDocument();
  await page.getByRole("button", { name: /^Charged twice/ }).click();

  const create = page.getByRole("button", { name: "Create the task" });
  await expect.element(create).toBeDisabled();
  await page.getByRole("textbox", { name: "Draft" }).fill("# Charged twice");
  await page.getByText(/^What others will see/).click();
  await expect.element(page.getByText("The public part")).toBeVisible();
  await create.click();
  await expect.element(page.getByText(/^The connection's key was refused/)).toBeVisible();
  await create.click();
  await expect.element(page.getByText(/^The place did not answer/)).toBeVisible();
  await expect.element(page.getByRole("textbox", { name: "Draft" })).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Try again" }).click();
  const link = page.getByRole("link", { name: "Charged twice" });
  await expect.element(link).toHaveAttribute("href", "https://jira.example/SHOP-1");
  const confirm = { role: "po", call: "create-task", run: "d1", version: 1 };
  // One draft, even after the chat did not open.
  expect(calls).toEqual([
    { role: "po", call: "new-task", template: "defect", project: "p2" },
    confirm,
    confirm,
    confirm,
  ]);
});

it("shows the draft next to its conversation, and loses nobody's changes", async () => {
  const thread = "rolarium-0f8fad5b-d9cb-469f-a165-70867728950e-draft-00000000";
  const root = createRootRoute({ component: Outlet });
  const at = (path: string) =>
    createRoute({ getParentRoute: () => root, path, component: () => <p>chat page</p> });
  const router = createRouter({
    routeTree: root.addChildren([at("/"), at("/draft/$draftId"), at("/$environmentId/$threadId")]),
    history: createMemoryHistory({ initialEntries: ["/env/another"] }),
  });
  const step = { ...EMPTY_STEP, rejection: { title: "Review", comment: "Say who asked" } };
  let offline = false;
  const agentSaves = (draft: string) =>
    Object.assign(step, { draft, draftVersion: step.draftVersion + 1 });
  desktop.callWorkflows.mockImplementation(async (call) => {
    if (call.call !== "draft") return { status: 200, body: { ...step } };
    if (offline) return { status: 0, body: null };
    if (call.basedOn !== step.draftVersion) return { status: 409, body: { error: "outdated" } };
    agentSaves(call.content);
    return { status: 200, body: { version: step.draftVersion, missing: ["Goal"] } };
  });
  desktop.change(signedIn("po"));
  await using _screen = await render(<AppRoot router={router as unknown as AppRouter} />);
  await expect.element(page.getByText("chat page")).toBeVisible();
  const panel = page.getByRole("complementary", { name: "Draft of this step" });
  await expect.element(panel).not.toBeInTheDocument();

  router.history.push(`/draft/${thread}`);
  await expect.element(panel).toBeVisible();
  if (!window.matchMedia("(min-width: 1024px)").matches) {
    await page.getByRole("button", { name: "Show the draft" }).click();
  }
  await expect.element(page.getByText("Say who asked")).toBeVisible();
  const draft = page.getByRole("textbox", { name: "Draft" });
  agentSaves("From the agent");
  await expect.element(draft, { timeout: 5_000 }).toHaveValue("From the agent");

  // The first message moves the draft to its own address: the text stays.
  await draft.fill("From me");
  router.history.push(`/env/${thread}`);
  await expect.element(draft).toHaveValue("From me");
  await expect.element(page.getByText(/^Saved\. Still to write: Goal/)).toBeVisible();
  expect(step.draft).toBe("From me");

  // A save that failed is tried again by itself.
  offline = true;
  await draft.fill("Written offline");
  await expect.element(page.getByText(/^Not saved yet/)).toBeVisible();
  offline = false;
  await vi.waitFor(() => expect(step.draft).toBe("Written offline"), { timeout: 8_000 });

  await draft.fill("Mine again");
  agentSaves("Theirs");
  await page.getByRole("button", { name: "Mine" }).click();
  await vi.waitFor(() => expect(step.draft).toBe("Mine again"), { timeout: 5_000 });
  await draft.fill("Mine once more");
  agentSaves("Theirs again");
  await page.getByRole("button", { name: "The new one" }).click();
  await expect.element(draft).toHaveValue("Theirs again");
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

it("opens a project's repository and links a task to its pull request", async () => {
  const root = createRootRoute({ component: Outlet });
  const org = createRoute({
    getParentRoute: () => root,
    path: "/org",
    component: () => <RoleHome onOpenStep={async () => false} />,
  });
  const opened = createRoute({ getParentRoute: () => root, path: "/new", component: () => null });
  const router = createRouter({
    routeTree: root.addChildren([org, opened]),
    history: createMemoryHistory({ initialEntries: ["/org"] }),
  });
  const linked: Array<string> = [];
  const answers: Array<{ status: number; body: unknown }> = [
    { status: 422, body: { error: "connection_access_denied" } },
    { status: 204, body: null },
  ];
  const calls: Array<WorkflowCall> = [];
  desktop.callWorkflows.mockImplementation(async (call) => {
    const task = { id: "SHOP-1", title: "Guests", url: "https://jira.example/SHOP-1" };
    const pull = {
      id: "7",
      title: "Pay as a guest",
      url: "https://git.example/7",
      author: "grace",
    };
    const repository = { id: "acme/shop", name: "acme/shop", url: "https://github.com/acme/shop" };
    switch (call.call) {
      case "repositories": {
        const project = { id: "p1", name: "Shop", tasks: true, repositories: [repository] };
        return { status: 200, body: { projects: [project] } };
      }
      case "pulls":
        return { status: 200, body: { pulls: [pull], more: false } };
      case "linked-tasks":
        return { status: 200, body: { tasks: [...linked] } };
      case "find-tasks":
        return { status: 200, body: { tasks: call.search === "none" ? [] : [task], more: false } };
      default: {
        calls.push(call);
        const answer = answers.shift()!;
        if (answer.status === 204) linked.push("SHOP-1");
        return answer;
      }
    }
  });
  const code = { id: "code", label: "Code", icon: "table", type: "page", page: "project-code" };
  desktop.change({
    ...signedIn("po"),
    user: {
      name: "Ada",
      email: null,
      roles: [{ ...assigned("po"), config: { ...assigned("po").config, screens: [code] } }],
    },
  } as AccountState);
  await using _screen = await render(<AppRoot router={router as unknown as AppRouter} />);

  await page.getByRole("button", { name: "Pull requests of acme/shop" }).click();
  await page.getByRole("button", { name: "Tasks of Pay as a guest" }).click();
  await expect.element(page.getByText("No linked task.")).toBeVisible();
  await page.getByRole("searchbox").fill("none");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect.element(page.getByText("No tasks found.")).toBeVisible();
  await page.getByRole("searchbox").fill("guest");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: "Link Guests" }).click();
  await expect.element(page.getByText(/^The connection's key was refused/)).toBeVisible();
  await page.getByRole("button", { name: "Link Guests" }).click();
  await expect.element(page.getByText("Linked: SHOP-1")).toBeVisible();
  const sent = {
    role: "po",
    call: "link-task",
    project: "p1",
    repository: "acme/shop",
    pull: "7",
    task: "SHOP-1",
  };
  expect(calls).toEqual([sent, sent]);

  await page.getByRole("button", { name: "Open acme/shop" }).click();
  await expect
    .poll(() => router.state.location.href)
    .toMatch(/^\/new\?prompt=.+&repo=https%3A%2F%2Fgithub\.com%2Facme%2Fshop$/);
});

it("starts a task in the repository the person chose, and takes it off their list", async () => {
  const openStep = vi.fn<OpenStep>(async () => "no-repository");
  const root = createRootRoute({ component: Outlet });
  const org = createRoute({
    getParentRoute: () => root,
    path: "/org",
    component: () => <RoleHome onOpenStep={openStep} />,
  });
  const opened = createRoute({ getParentRoute: () => root, path: "/new", component: () => null });
  const router = createRouter({
    routeTree: root.addChildren([org, opened]),
    history: createMemoryHistory({ initialEntries: ["/org"] }),
  });
  const repositories = ["acme/app", "acme/shop"].map((id) => ({
    id,
    name: id,
    url: `https://github.com/${id}`,
  }));
  const work: Array<object> = [];
  const calls: Array<WorkflowCall> = [];
  const url = "https://jira.example/SHOP-1";
  const startedAt = "2026-12-29T08:00:00Z";
  desktop.callWorkflows.mockImplementation(async (call) => {
    switch (call.call) {
      case "work": {
        const projects = [{ id: "p1", name: "Shop", repositories }];
        return { status: 200, body: { projects, work: [...work] } };
      }
      case "find-tasks": {
        const tasks = [{ id: "SHOP-1", title: "Guests", url, status: "To Do" }];
        return { status: 200, body: { tasks, more: false } };
      }
      case "start-work": {
        const project = { id: "p1", name: "Shop" };
        const about = { task: "SHOP-1", title: "Guests", url, repository: "acme/shop" };
        if (work.length === 0) work.push({ id: "w1", project, ...about });
        calls.push(call);
        return { status: 201, body: { id: "w1", step: "_work", startedAt } };
      }
      default:
        calls.push(call);
        work.length = 0;
        return { status: 204, body: null };
    }
  });
  const tasks = { id: "tasks", label: "Tasks", icon: "home", type: "page", page: "project-tasks" };
  desktop.change({
    ...signedIn("po"),
    user: {
      name: "Ada",
      email: null,
      roles: [{ ...assigned("po"), config: { ...assigned("po").config, screens: [tasks] } }],
    },
  } as AccountState);
  await using _screen = await render(<AppRoot router={router as unknown as AppRouter} />);

  const start = page.getByRole("button", { name: "Start Guests" });
  await expect.element(start).toBeDisabled();
  await page.getByRole("combobox", { name: "Repository to work in" }).selectOptions("acme/shop");
  await start.click();
  await expect.element(page.getByText(/^You do not have acme\/shop/)).toBeVisible();
  openStep.mockResolvedValue(true);
  await page.getByRole("button", { name: "Continue Guests" }).click();
  await expect.poll(() => openStep.mock.calls.length).toBe(2);
  const shop = "https://github.com/acme/shop";
  const step = { run: "w1", step: "_work", title: "SHOP-1", openedAt: startedAt, repository: shop };
  expect(openStep.mock.calls).toEqual([[step], [step]]);
  await page.getByRole("button", { name: "Take Guests off the list" }).click();
  await expect.element(page.getByText("In progress")).not.toBeInTheDocument();
  const sent = { role: "po", call: "start-work", project: "p1", task: "SHOP-1" };
  expect(calls).toEqual([
    { ...sent, repository: "acme/shop" },
    { ...sent, repository: "acme/shop" },
    { role: "po", call: "finish-work", run: "w1" },
  ]);
});
