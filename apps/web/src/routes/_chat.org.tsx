import { RoleHome } from "@rolarium/client";
import { createFileRoute } from "@tanstack/react-router";

import { useOpenStep } from "../useOpenStep";

function OrgRoute() {
  return <RoleHome onOpenStep={useOpenStep()} />;
}

export const Route = createFileRoute("/_chat/org")({
  component: OrgRoute,
});
