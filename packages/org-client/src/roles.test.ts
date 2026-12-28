import { describe, expect, it } from "vite-plus/test";

import type { RoleConfig } from "./roleConfig";
import {
  activeScreenId,
  buildPrompt,
  canRun,
  DEMO_ROLES,
  findOwnScreen,
  resolveActiveRole,
  toRole,
} from "./roles";

const productOwner = DEMO_ROLES[0]!;
const engineer = DEMO_ROLES[1]!;

const sales: RoleConfig = {
  schema: 1,
  name: "Vendite",
  shortName: "VE",
  screens: [
    {
      id: "clients",
      label: "Clienti",
      icon: "people",
      type: "blocks",
      title: "Clienti",
      blocks: [],
    },
    { id: "chat", label: "Chat", icon: "chat", type: "page", page: "chat" },
    { id: "offers", label: "Offerte", icon: "new", type: "blocks", title: "Offerte", blocks: [] },
  ],
};
const assigned = (config: unknown) => toRole({ id: "sales", name: "Sales", version: 1, config });

describe("roles", () => {
  it("falls back to an assigned role when the stored one was revoked", () => {
    expect(resolveActiveRole([productOwner], "software-engineer")).toBe(productOwner);
  });

  it("has no active role without assignments", () => {
    expect(resolveActiveRole([], "product-owner")).toBeUndefined();
  });

  it("shows what was published", () => {
    const role = assigned(sales);
    expect([role.label, role.shortLabel]).toEqual(["Vendite", "VE"]);
    expect(role.screens.map((screen) => screen.path)).toEqual([
      "/org?screen=clients",
      "/",
      "/org?screen=offers",
    ]);
  });

  it("leaves out what only a newer app can show", () => {
    const screens = [
      { ...sales.screens[1], id: "x", page: "new-page" },
      { ...sales.screens[1], id: "y", type: "new-type" },
      sales.screens[1],
    ];
    expect(assigned({ ...sales, screens }).screens.map((screen) => screen.id)).toEqual(["chat"]);
    const run = { type: "later" } as never;
    expect(canRun({ id: "a", label: "A", fields: [], run })).toBe(false);
  });

  it.each([[{ ...sales, schema: 2 }], [{ ...sales, screens: [] }], [null]])(
    "asks to update the app for a role it cannot read, and keeps the chat",
    (config) => {
      const { screens } = assigned(config);
      expect(screens.map((screen) => screen.id)).toEqual(["outdated-app", "chat"]);
      expect(screens[0].content).toMatchObject({ title: "Update the app" });
    },
  );

  it("inserts user text literally, even when it looks like a placeholder", () => {
    const run = { type: "prompt", prompt: "{{title}} / {{problem}}" } as const;
    expect(buildPrompt(run, { title: "{{problem}}", problem: "$& costa $1" })).toBe(
      "{{problem}} / $& costa $1",
    );
  });

  it("writes a draft for skills and tools", () => {
    const values = { who: " Acme " };
    expect(buildPrompt({ type: "skill", skill: "offer", input: "per {{who}}" }, values)).toBe(
      "$offer per Acme",
    );
    expect(buildPrompt({ type: "skill", skill: "offer" }, values)).toBe("$offer");
    const run = {
      type: "tool",
      server: "crm",
      tool: "search",
      arguments: { q: "{{who}}" },
    } as const;
    expect(buildPrompt(run, values)).toBe(
      'Use the tool "search" of the MCP server "crm".\nq: Acme',
    );
  });

  it.each([
    [productOwner, "/org", undefined, "home"],
    [assigned(sales), "/org", "offers", "offers"],
    [assigned(sales), "/org", "removed", "clients"],
    [engineer, "/org", undefined, null],
    [productOwner, "/draft/abc", undefined, "chat"],
    [productOwner, "/issues", undefined, null],
    [engineer, "/issues", undefined, "issues"],
    [engineer, "/settings/general", undefined, null],
  ])("highlights the screen that owns a page", (role, pathname, screenId, expected) => {
    expect(activeScreenId(role, pathname, screenId)).toBe(expected);
  });

  it("has nothing to show under /org for a role without blocks", () => {
    expect(findOwnScreen(engineer, undefined)).toBeUndefined();
  });
});
