import { DEMO_ROLES, draftHref, MAX_PROMPT_LENGTH, repositoryHref } from "@rolarium/client";
import { parseNewThreadLink } from "@t3tools/client-runtime/prompt-links";
import { createMemoryHistory } from "@tanstack/react-router";
import { describe, expect, it } from "vite-plus/test";

import { getRouter } from "./router";

// Guards what our package relies on in T3 Code. A failure after an upstream merge means a hook
// listed in UPSTREAM_PATCHES.md needs attention.
describe("org seams", () => {
  it("keeps a page for every role screen", () => {
    const router = getRouter(createMemoryHistory({ initialEntries: ["/"] }));
    const missing = DEMO_ROLES.flatMap((role) => role.screens)
      .map((screen) => screen.path.split("?")[0]!)
      .filter((path) => router.getMatchedRoutes(path).foundRoute === undefined);
    expect(missing).toEqual([]);
  });

  it("opens role prompts through T3 Code's draft links, up to the shared limit", () => {
    const parse = (prompt: string) =>
      parseNewThreadLink(new URL(draftHref(prompt), "http://localhost").search);
    const prompt = `Perché 100% & #1?\n${"x".repeat(MAX_PROMPT_LENGTH)}`.slice(
      0,
      MAX_PROMPT_LENGTH,
    );
    expect(parse(prompt)).toMatchObject({ ok: true, value: { prompt: { text: prompt } } });
    expect(parse(`${prompt}x`).ok).toBe(false);
  });

  it("opens a project's repository through T3 Code's links", () => {
    const { search } = new URL(repositoryHref("https://github.com/acme/shop"), "http://localhost");
    expect(parseNewThreadLink(search)).toMatchObject({
      ok: true,
      value: { repository: { url: "https://github.com/acme/shop" } },
    });
  });
});
