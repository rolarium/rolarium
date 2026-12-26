import { describe, expect, it } from "vite-plus/test";

import { activeScreenId, buildPrompt, resolveActiveRole, ROLE_EXPERIENCES, toRole } from "./roles";

const productOwner = ROLE_EXPERIENCES[0]!;
const engineer = ROLE_EXPERIENCES[1]!;

describe("roles", () => {
  it("falls back to an assigned role when the stored one was revoked", () => {
    expect(resolveActiveRole([productOwner], "software-engineer")).toBe(productOwner);
  });

  it("has no active role without assignments", () => {
    expect(resolveActiveRole([], "product-owner")).toBeUndefined();
  });

  it("shows the name the server gives, and the chat for a role it does not know", () => {
    expect(toRole({ id: "product-owner", name: "Prodotto" })).toEqual({
      ...productOwner,
      label: "Prodotto",
    });
    const sales = toRole({ id: "sales", name: "Sales" });
    expect(sales.screens.map((screen) => screen.path)).toEqual(["/"]);
    expect(sales.shortLabel).toBe("SAL");
    expect(toRole({ id: "x", name: "Quality Assurance Lead" }).shortLabel).toBe("QAL");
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
    [engineer, "/issues", "issues"],
    [engineer, "/settings/general", null],
  ])("highlights the screen that owns a page", (role, pathname, screen) => {
    expect(activeScreenId(role, pathname)).toBe(screen);
  });
});
