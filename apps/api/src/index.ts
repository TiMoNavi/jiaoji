import type { IncomingMessage } from "node:http";
import { limitsFromEnv } from "@jiaoji/gateway";
import { SERVICE_HOSTS, type ServiceHost } from "@jiaoji/schema";
import { serviceAuth } from "@jiaoji/service-kit";
import { requiredEnv, serveService } from "@jiaoji/server";
import { createEntry } from "./app";

const env = process.env;
const required = requiredEnv(env);
const urls = Object.fromEntries(
  SERVICE_HOSTS.map((host) => [
    host,
    new URL(required(`${host.toUpperCase()}_SERVICE_URL`)).origin,
  ]),
) as Record<ServiceHost, string>;
const behindProxy = env.GATEWAY_TRUST_PROXY === "1";

serveService({
  app: createEntry({
    origin: new URL(required("AUTH_PUBLIC_ORIGIN")).origin,
    urls,
    token: serviceAuth(env, "api").token,
    limits: limitsFromEnv(env),
    addressOf: (request, context) =>
      (behindProxy && request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim()) ||
      (context as { incoming?: IncomingMessage }).incoming?.socket.remoteAddress,
  }),
  name: "api",
  port: Number(env.GATEWAY_PORT ?? 4200),
  host: env.GATEWAY_HOST ?? env.API_HOST,
});
