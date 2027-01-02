import { serviceAuth } from "@jiaoji/service-kit";
import { requiredEnv, serveService } from "@jiaoji/server";
import { createCoreApp } from "./app";

const env = process.env;
const required = requiredEnv(env);

serveService({
  app: createCoreApp({
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    identityUrl: required("IDENTITY_SERVICE_URL"),
    contactUrl: required("CONTACT_SERVICE_URL"),
    profileUrl: required("PROFILE_SERVICE_URL"),
    signupUrl: required("SIGNUP_SERVICE_URL"),
    materialUrl: required("MATERIAL_SERVICE_URL"),
    agentUrl: required("AGENT_SERVICE_URL"),
    activityUrl: required("ACTIVITY_SERVICE_URL"),
    rosterUrl: required("ROSTER_SERVICE_URL"),
    eventUrl: required("EVENT_SERVICE_URL"),
    assistantUrl: required("ASSISTANT_SERVICE_URL"),
    matchUrl: required("MATCH_SERVICE_URL"),
    notifyUrl: required("NOTIFY_SERVICE_URL"),
    ...serviceAuth(env, "api"),
  }),
  name: "api",
  port: Number(env.API_PORT ?? 4000),
  host: env.API_HOST,
});
