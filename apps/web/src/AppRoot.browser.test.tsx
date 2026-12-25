import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from "@tanstack/react-router";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../test/render";
import { AppRoot } from "./AppRoot";
import type { AppRouter } from "./router";

// Guards the AppRoot hook listed in UPSTREAM_PATCHES.md.
it("switches role and moves to its first screen", async () => {
  const root = createRootRoute({ component: Outlet });
  const at = (path: string, text: string) =>
    createRoute({ getParentRoute: () => root, path, component: () => <p>{text}</p> });
  const router = createRouter({
    routeTree: root.addChildren([at("/", "chat page"), at("/org", "role page")]),
    history: createMemoryHistory({ initialEntries: ["/org"] }),
  });
  await using _screen = await render(<AppRoot router={router as unknown as AppRouter} />);

  await expect.element(page.getByText("role page")).toBeVisible();
  await page.getByRole("button", { name: /Product Owner/ }).click();
  await page.getByRole("menuitemradio", { name: "Software Engineer" }).click();

  await expect.element(page.getByText("chat page")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Pull request" })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Attività", exact: true }))
    .not.toBeInTheDocument();
});
