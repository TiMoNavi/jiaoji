/**
 * 分享服务的进程入口（13 第 3 节）：邀请页和活动海报。它没有数据库；
 * 活动内容问 event，报名情况问 signup，认人问 identity。
 */
import { EVENT_INTERNAL, IDENTITY_INTERNAL, SIGNUP_INTERNAL } from "@jiaoji/schema";
import {
  createApp,
  createObjectStoreFromEnv,
  remoteSession,
  requiredEnv,
  serveService,
  type ObjectStore,
} from "@jiaoji/server";
import { internalClient, serviceAuth } from "@jiaoji/service-kit";
import { createShareModule } from "./index";

export interface ShareServiceOptions {
  origin: string;
  identityUrl: string;
  eventUrl: string;
  signupUrl: string;
  token: string;
  objects?: ObjectStore;
  fetch?: typeof fetch;
}

export function createShareServiceApp(options: ShareServiceOptions) {
  const { origin, token, objects, fetch } = options;
  const at = (url: string) => ({ url, token, fetch });
  const identity = internalClient("identity", IDENTITY_INTERNAL, at(options.identityUrl));
  const share = createShareModule(remoteSession(identity), origin, {
    events: internalClient("event", EVENT_INTERNAL, at(options.eventUrl)),
    signups: internalClient("signup", SIGNUP_INTERNAL, at(options.signupUrl)),
    objects,
  });
  return createApp([share.register]).app;
}

function main(env = process.env) {
  const required = requiredEnv(env);
  const app = createShareServiceApp({
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    identityUrl: required("IDENTITY_SERVICE_URL"),
    eventUrl: required("EVENT_SERVICE_URL"),
    signupUrl: required("SIGNUP_SERVICE_URL"),
    token: serviceAuth(env, "share").token,
    objects: createObjectStoreFromEnv(env),
  });
  serveService({ app, name: "share", port: Number(env.SHARE_PORT ?? 4015), host: env.API_HOST });
}

if (process.argv[1]?.endsWith("share/src/main.ts")) main();
