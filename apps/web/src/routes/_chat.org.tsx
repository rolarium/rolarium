import { RoleHome } from "@rolarium/client";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_chat/org")({
  component: RoleHome,
});
