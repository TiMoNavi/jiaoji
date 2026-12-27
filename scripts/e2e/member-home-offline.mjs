/** 不监听端口。账号与登录在本进程中创建，活动、入场、画像、介绍和反馈走内存库的 HTTP 路由。 */
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { replay } from "./member-home-replay.mjs";

const local = createRequire(new URL("../../apps/api/package.json", import.meta.url));
const origin = "https://paper-house.invalid";
const load = (name) => import(pathToFileURL(local.resolve(name)));
const authenticate = async (req) => req.headers.get("X-Offline-Participant");

async function participants(api, db) {
  const { createEventApi, createEventModule, localSignups } =
    await import("../../apps/api/test/support/local/events.ts");
  const { createActivityModule } = await import("../../apps/api/test/support/local/activity.ts");
  const { createProfileApi, createProfileModule } =
    await import("../../apps/api/test/support/local/profile.ts");
  const { createIdentityApi } = await import("../../apps/api/test/support/local/identity.ts");
  const { createContactModule } = await load("@jiaoji/contact");
  const { createContactApi } = await load("@jiaoji/contact/public");
  const { createActivityCards } = await load("@jiaoji/activity/cards/index");
  createEventModule(db, authenticate, origin).register(api);
  createActivityModule(db, authenticate, origin).register(api);
  createProfileModule(db, authenticate, origin).register(api);
  const events = createEventApi(db);
  const signups = localSignups(db);
  const identity = createIdentityApi(db);
  const directory = { events, signups, identity };
  const secret = randomUUID();
  createContactModule(db, authenticate, origin, secret, directory)(api);
  const profiles = createProfileApi(db);
  return {
    ...directory,
    profiles,
    contacts: createContactApi(db, secret, directory),
    activities: createActivityCards(db, signups, events, profiles),
  };
}

async function mount(api, db, replies) {
  const { createMemberHome } = await import("../../apps/api/src/home/index.ts");
  const { httpGuards } = await load("@jiaoji/server");
  const { registerFeedback, feedbackSections } = await load("@jiaoji/activity/feedback/index");
  const { createAttendance } = await load("@jiaoji/activity/attendance/index");
  const { createFeedbackModule } = await load("@jiaoji/match/feedback/routes");
  const { createFeedbackService } = await load("@jiaoji/match/feedback/service");
  const sources = await participants(api, db);
  const runtime = { db, ...sources, clock: () => new Date() };
  // 独立进程的路由与汇总分开装配。这里沿用同一份上下文，便于检查单次入场。
  registerFeedback(api, httpGuards(authenticate, origin), runtime);
  const feedback = createFeedbackService(replies, {
    ...sources,
    contact: sources.contacts,
    activities: createAttendance(db, sources.signups, sources.events),
  });
  createFeedbackModule(feedback, authenticate, origin)(api);
  const { relayOutbox } = await load("@jiaoji/service-kit");
  const { wait, notifications } = await replay(api, db, authenticate, origin, sources, relayOutbox);
  const assistants = { matchEnabled: async () => ({ enabled: false }) };
  createMemberHome(authenticate, origin, { ...sources, notifications, assistants }).register(api);
  await reports(api, runtime, feedback, feedbackSections);
  return wait;
}

async function reports(api, runtime, feedback, feedbackSections) {
  const { db, events, signups } = runtime;
  const { createReports } = await import("../../apps/api/src/reports/index.ts");
  const { createRosterApi } = await load("@jiaoji/roster/public");
  const { createActivityApi } = await import("../../apps/api/test/support/local/activity.ts");
  const activities = createActivityApi(db, signups);
  const report = async (input) => {
    const result = await activities.report(input);
    const extra = await feedbackSections(runtime, input.user_id, input.event_id);
    result.sections.push(...extra);
    return result;
  };
  createReports(authenticate, origin, {
    ...runtime,
    activities: { ...activities, report },
    rosters: createRosterApi(db, { events, signups }),
    match: { feedbackSummary: ({ user_id, event_id }) => feedback.summary(user_id, event_id) },
  }).register(api);
}

async function routes(db, replies) {
  const { Hono } = local("hono");
  const { apiError, API_ERROR_STATUS } = await load("@jiaoji/schema");
  const app = new Hono();
  const api = new Hono();
  const wait = await mount(api, db, replies);
  app.route("/api", api);
  app.notFound((context) => context.body(null, 501));
  app.onError((error, context) => {
    const code = Object.hasOwn(API_ERROR_STATUS, error.code) ? error.code : "internal";
    const { status, body } = apiError(code, "离线接口未完成");
    return context.json(body, status);
  });
  return { app, wait };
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
      const { status, headers } = response;
      const data = headers.get("content-type")?.includes("json")
        ? await response.json()
        : await response.text();
      return { status, headers, data };
    },
  };
}

async function fixture(db, replies) {
  const { users } = await load("@jiaoji/identity/db");
  const { app, wait } = await routes(db, replies);
  const names = new Set();
  const register = async (name, displayName) => {
    if (names.has(name) || !/^[a-z][a-z0-9-]{0,30}$/.test(name))
      throw new Error("虚构账号标识重复或不符");
    names.add(name);
    const id = randomUUID();
    await db.insert(users).values({ id, displayName });
    return actor(app, id);
  };
  const steps = [];
  return {
    alice: await register("alice", "折页路人甲"),
    bob: await register("bob", "折页路人乙"),
    steps,
    register,
    wait,
    step: (label) => steps.push(label),
  };
}

export async function offline(work) {
  const { register } = local("tsx/esm/api");
  const unregister = register();
  let memory, replies;
  try {
    const { createTestDb } = await load("@jiaoji/db/testing");
    memory = await createTestDb();
    // 反馈写事务内会二次查询入场与介绍。使用第二个连接，避免 PGlite 等待自己的事务。
    replies = await createTestDb();
    return await work(await fixture(memory.db, replies.db));
  } finally {
    await replies?.pg.close();
    await memory?.pg.close();
    await unregister();
  }
}
