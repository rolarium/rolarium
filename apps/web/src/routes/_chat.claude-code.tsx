import { createFileRoute } from "@tanstack/react-router";

import { OrgClaudeTerminal } from "../components/OrgClaudeTerminal";

export const Route = createFileRoute("/_chat/claude-code")({
  component: OrgClaudeTerminal,
});
