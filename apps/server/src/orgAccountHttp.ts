import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import { startEngineAccount } from "../../../packages/org-account/src/EngineAccount.ts";
import { ACCOUNT_PATH, WORKFLOWS_PATH } from "../../../packages/org-client/src/accountContract.ts";
import { startProjectTools } from "../../../packages/org-policy/src/projectTools.ts";
import { activeRoleLimits } from "../../../packages/org-policy/src/limitsFile.ts";
import * as EnvironmentAuth from "./auth/EnvironmentAuth.ts";

const answer = (value: unknown, status = 200) =>
  HttpServerResponse.jsonUnsafe(value, { status, headers: { "cache-control": "no-store" } });

/** Only for a page that may give work to the agents; T3 Code also checks where it comes from. */
const authorized = Effect.fnUntraced(function* (request: HttpServerRequest.HttpServerRequest) {
  const auth = yield* EnvironmentAuth.EnvironmentAuth;
  const session = yield* auth.authenticateHttpRequest(request);
  return session.scopes.includes(AuthOrchestrationOperateScope);
});

/** The company account for a browser: see `EngineAccount`. */
export const layer = Layer.unwrap(
  Effect.promise(async () => {
    const account = startEngineAccount();
    // Undefined only without a company server: then there are no workflows either.
    if (activeRoleLimits() !== undefined) await startProjectTools();
    const route = (method: "GET" | "POST") =>
      HttpRouter.add(
        method,
        ACCOUNT_PATH,
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest;
          const allowed = yield* authorized(request).pipe(Effect.orElseSucceed(() => false));
          if (!allowed) return answer({ error: "unauthenticated" }, 401);
          if (!account) return answer({ state: { status: "disabled" } });
          if (method === "GET") return answer(account.read());
          const body = yield* request.json.pipe(Effect.orElseSucceed(() => null));
          const result = yield* Effect.promise(() => account.run(body, request.headers.origin));
          return result ? answer(result) : answer({ error: "invalid_request" }, 400);
        }),
      );
    const workflows = HttpRouter.add(
      "POST",
      WORKFLOWS_PATH,
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const allowed = yield* authorized(request).pipe(Effect.orElseSucceed(() => false));
        if (!allowed) return answer({ error: "unauthenticated" }, 401);
        const call = yield* request.json.pipe(Effect.orElseSucceed(() => null));
        const result = yield* Effect.promise(async () => account?.callWorkflows(call) ?? null);
        return result ? answer(result) : answer({ error: "invalid_request" }, 400);
      }),
    );
    return Layer.mergeAll(route("GET"), route("POST"), workflows);
  }),
);
