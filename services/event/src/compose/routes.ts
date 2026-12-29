import {
  ACTIVITY_INTERNAL,
  EVENT_INTERNAL,
  SIGNUP_INTERNAL,
  ROSTER_INTERNAL,
  NOTIFY_INTERNAL,
  TOOL_INTERNAL,
  type InternalApi,
  type InternalContract,
} from "@jiaoji/schema";
import { createApp, createToolApi } from "@jiaoji/server";
import {
  internalGuard,
  internalHandler,
  type ServiceAuth,
  type ServiceName,
} from "@jiaoji/service-kit";
import type { Modules } from "./modules";

export function routes(modules: Modules, auth: ServiceAuth) {
  const { app } = createApp(modules.routes);
  const mount = <C extends InternalContract>(
    name: ServiceName,
    contract: C,
    api: InternalApi<C>,
  ) => {
    const handle = internalHandler(contract, api, internalGuard(name, "api", auth));
    app.post("/internal/" + name + "/:method", (c) => handle(c.req.param("method")!, c.req.raw));
  };
  mount("event", EVENT_INTERNAL, modules.events);
  mount("activity", ACTIVITY_INTERNAL, modules.activities);
  mount("signup", SIGNUP_INTERNAL, modules.signups);
  mount("roster", ROSTER_INTERNAL, modules.rosters);
  mount("notify", NOTIFY_INTERNAL, {
    summary: ({ user_id, event_id }) => modules.notifications.summary(user_id, event_id),
  });
  const tools = internalHandler(
    TOOL_INTERNAL,
    createToolApi(modules.tools),
    internalGuard("event", "tools", auth),
  );
  app.post("/internal/tools/:method", (c) => tools(c.req.param("method"), c.req.raw));
  return app;
}
