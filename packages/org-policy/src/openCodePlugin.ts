/**
 * Runs inside OpenCode, so it is text: T3 Code's server writes it to a file when OpenCode starts.
 * It decides nothing: it asks `openCodeGuard.ts`, and refuses whenever there is no answer.
 */
export const OPENCODE_PLUGIN = `
const URL_NAME = "ROLEGATE_GUARD_URL", KEY_NAME = "ROLEGATE_GUARD_KEY";
const FAILED = "The company rules could not be checked, so this stays blocked.";
// OpenCode can load this file again. The commands of the agent must not inherit the key.
const guard = (globalThis[Symbol.for("rolegate.guard")] ??= {
  url: process.env[URL_NAME], key: process.env[KEY_NAME], parents: new Map(), messages: new Map(),
});
delete process.env[URL_NAME];
delete process.env[KEY_NAME];

export default {
  id: "rolegate.guard",
  async setup(ctx) {
    // A subagent has a session of its own, under the one of the conversation.
    const lineage = async (sessionID) => {
      const sessions = [];
      for (let id = sessionID; id && sessions.length < 20; id = guard.parents.get(id)) {
        sessions.push(id);
        if (!guard.parents.has(id)) guard.parents.set(id, (await ctx.session.get({ sessionID: id })).parentID);
      }
      return sessions;
    };
    const ask = async (sessionID, question) => {
      try {
        const response = await fetch(guard.url, {
          method: "POST",
          headers: { "x-rolegate-key": guard.key },
          body: JSON.stringify({ ...question, sessions: await lineage(sessionID) }),
          signal: AbortSignal.timeout(20000),
        });
        if (response.ok) return await response.json();
      } catch {}
      return { refusal: FAILED };
    };

    await ctx.session.hook("model.request", async (event) => {
      // T3 Code writes the titles people see. A small model can spend minutes on this one.
      if (event.kind === "title") throw new Error("T3 Code writes the title.");
      const { providerID, id } = event.model;
      const { refusal, relay } = await ask(event.sessionID, { ask: "model", model: providerID + "/" + id });
      if (refusal || !relay) throw new Error(refusal || FAILED);
      event.baseURL = relay.url + "/v1";
      event.headers["x-rolegate-key"] = relay.key;
    });
    await ctx.session.hook("prompt", async (event) => {
      const files = (event.prompt.files || []).map((file) => file.uri || "unknown");
      if (files.length === 0) return;
      const { refusal } = await ask(event.sessionID, { ask: "files", files });
      if (refusal) throw new Error(refusal);
    });
    await ctx.tool.hook("execute.before", async (event) => {
      const { refusal } = await ask(event.sessionID, { ask: "input", ...callOf(event) });
      if (refusal) throw new Error(refusal);
    });
    await ctx.tool.hook("execute.after", async (event) => {
      const output = event.status === "completed" ? event.result : event.error?.message;
      const { refusal } = await ask(event.sessionID, { ask: "output", ...callOf(event), output });
      if (!refusal) return;
      if (event.status === "completed") {
        event.result = { output: refusal, content: [{ type: "text", text: refusal }] };
      } else event.error = { ...event.error, message: refusal };
    });
    // The output of a background command arrives as a message, and no tool hook sees it.
    const screen = async (event) => {
      if (event.tools) delete event.tools.websearch;
      for (const message of event.messages || []) {
        const parts = Array.isArray(message.content) ? message.content : [];
        const texts = parts.filter((part) => part.type === "text" && part.text.includes("<background-result"));
        if (message.role !== "user" || texts.length === 0) continue;
        const known = event.sessionID + " " + message.id;
        let refusal = guard.messages.get(known);
        if (refusal === undefined) {
          const answer = await ask(event.sessionID, { ask: "output", tool: "shell", input: {}, output: texts });
          refusal = answer.refusal || "";
          if (refusal !== FAILED && message.id) guard.messages.set(known, refusal);
        }
        if (refusal) message.content = [{ type: "text", text: refusal }];
      }
    };
    for (const name of ["context", "compaction", "generate"]) await ctx.session.hook(name, screen);
  },
};

function callOf({ tool, info, input }) {
  const server = info?.options?.namespace;
  return { tool, input, ...(server && { server, name: info.name }) };
}
`;
