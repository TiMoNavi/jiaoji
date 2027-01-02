/** 离线走同一批 HTTP 路由。账号、文件签名和时钟在内存中，不监听端口。 */
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const local = createRequire(new URL("../../apps/api/package.json", import.meta.url));
const origin = "https://paper-bridge.invalid";
const load = (name) => import(pathToFileURL(local.resolve(name)));

async function routes(db, clock) {
  const { Hono } = local("hono");
  const { apiError, API_ERROR_STATUS } = await load("@jiaoji/schema");
  const { createFileApi } = await load("@jiaoji/file/public");
  const { createActivityModule } = await import("../../apps/api/test/support/local/activity.ts");
  const { createEventModule } = await import("../../apps/api/test/support/local/events.ts");
  const authenticate = async (request) => request.headers.get("X-Offline-Participant");
  const storage = { signUpload: async () => ({ url: "https://upload.invalid", fields: {} }) };
  const files = createFileApi(db, { storage, clock });
  const app = new Hono();
  const api = new Hono();
  createEventModule(db, authenticate, origin, { clock }).register(api);
  createActivityModule(db, authenticate, origin, { clock, files }).register(api);
  app.route("/api", api);
  // 路径拼错时不能与业务上的 404 混淆。也不记录请求体、路径和响应。
  app.notFound((context) => context.body(null, 501));
  app.onError((error, context) => {
    const code = Object.hasOwn(API_ERROR_STATUS, error.code) ? error.code : "internal";
    const { status, body } = apiError(code, "离线接口未完成");
    return context.json(body, status);
  });
  return app;
}

function actor(app, id) {
  return {
    id,
    async request(path, { method, body }) {
      const response = await app.request(origin + path, {
        method,
        headers: {
          Origin: origin,
          "X-Offline-Participant": id,
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = response.headers.get("content-type")?.includes("json")
        ? await response.json()
        : null;
      return { status: response.status, data };
    },
  };
}

async function workshop(db) {
  const { users } = await load("@jiaoji/identity/db");
  let offset = 0;
  const app = await routes(db, () => new Date(Date.now() + offset));
  const accounts = new Set();
  const register = async (login, displayName) => {
    if (accounts.has(login)) throw new Error("虚构账号重名");
    accounts.add(login);
    const id = randomUUID();
    await db.insert(users).values({ id, displayName });
    return actor(app, id);
  };
  const steps = [];
  return {
    host: await register("alice", "纸桥主办"),
    leader: await register("bob", "纸桥队长"),
    steps,
    register,
    advance: (millis) => {
      offset += millis;
    },
    step: (label) => steps.push(label),
  };
}

export async function offline(work) {
  const { register } = local("tsx/esm/api");
  const unregister = register();
  let memory;
  try {
    const { createTestDb } = await load("@jiaoji/db/testing");
    memory = await createTestDb();
    return await work(await workshop(memory.db));
  } finally {
    await memory?.pg.close();
    await unregister();
  }
}
