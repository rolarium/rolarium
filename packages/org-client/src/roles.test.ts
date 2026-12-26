import { describe, expect, it } from "vite-plus/test";

import { activeScreenId, buildPrompt, DEMO_ROLES, resolveActiveRole } from "./roles";

const [productOwner, engineer] = DEMO_ROLES;

describe("roles", () => {
  it("falls back to an assigned role when the stored one was revoked", () => {
    expect(resolveActiveRole([productOwner], "software-engineer")).toBe(productOwner);
  });

  it("inserts user text literally, even when it looks like a placeholder", () => {
    const action = { ...productOwner.actions[0]!, prompt: "{{title}} / {{problem}}" };
    expect(buildPrompt(action, { title: "{{problem}}", problem: "$& costa $1" })).toBe(
      "{{problem}} / $& costa $1",
    );
  });

  it.each([
    [productOwner, "/org", "home"],
    [productOwner, "/draft/abc", "chat"],
    [productOwner, "/issues", null],
    [engineer!, "/issues", "issues"],
    [engineer!, "/settings/general", null],
  ])("highlights the screen that owns a page", (role, pathname, screen) => {
    expect(activeScreenId(role, pathname)).toBe(screen);
  });
});
