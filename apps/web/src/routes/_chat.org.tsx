import { RoleHome } from "@rolegate/client";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_chat/org")({
  component: RoleHome,
});
