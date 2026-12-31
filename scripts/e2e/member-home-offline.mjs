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
  const { createActivityApi, createActivityModule } =
    await import("../../apps/api/test/support/local/activity.ts");
  const { createProfileApi, createProfileModule } =
    await import("../../apps/api/test/support/local/profile.ts");
  const { createIdentityApi } = await import("../../apps/api/test/support/local/identity.ts");
  const { createContactModule } = await import("../../apps/api/test/support/local/contacts.ts");
  const { createContactApi } = await load("@jiaoji/contact/public");
  createEventModule(db, authenticate, origin).register(api);
  const activity = createActivityModule(db, authenticate, origin);
  activity.register(api);
  createProfileModule(db, authenticate, origin).register(api);
  const events = createEventApi(db);
  const signups = localSignups(db);
  const identity = createIdentityApi(db, authenticate, randomUUID());
  const directory = { events, signups, identity };
  const secret = randomUUID();
  createContactModule(db, authenticate, origin, secret, directory)(api);
  const profiles = createProfileApi(db);
  return {
    ...directory,
    profiles,
    contacts: createContactApi(db, secret, directory),
    activities: createActivityApi(db, signups),
    tools: activity.tools,
  };
}

async function organizer(api, db, { signups, identity, events, activities, profiles, tools }) {
  const { createRosterService } = await load("@jiaoji/roster/public");
  const { createRosterModule } = await load("@jiaoji/roster");
  const { memoryRateLimiter } = await load("@jiaoji/service-kit");
  const { createOnboarding } = await load("@jiaoji/onboarding/public");
  const { createAssistantModule, createAssistantService } = await load("@jiaoji/assistant");
  const { createOnboardingModule } = await load("@jiaoji/onboarding");
  createOnboardingModule(db, authenticate, origin).register(api);
  const profile = createOnboarding(db);
  const roster = createRosterService(db, {
    events,
    signups,
    identity,
    attempts: memoryRateLimiter({ limit: 10, windowMs: 3600_000 }),
    onboarding: {
      onboarding: ({ user_id }) => profile.get(user_id),
      saveOnboarding: ({ user_id, data }) => profile.save(user_id, data, new Date()),
    },
  });
  createRosterModule(roster, authenticate, origin).register(api);
  const assistant = createAssistantService(db, { signups, profiles, activities, tools });
  createAssistantModule(assistant, authenticate, origin)(api);
  return assistant.api;
}

async function mount(api, db, replies) {
  const { createMemberHome } = await import("../../apps/api/src/home/index.ts");
  const { createReports } = await import("../../apps/api/src/reports/index.ts");
  const { createRosterApi } = await load("@jiaoji/roster/public");
  const { createFeedbackModule } = await load("@jiaoji/match/feedback/routes");
  const { createFeedbackService } = await load("@jiaoji/match/feedback/service");
  const sources = await participants(api, db);
  const feedback = createFeedbackService(replies, { ...sources, contact: sources.contacts });
  createFeedbackModule(feedback, authenticate, origin)(api);
  const { relayOutbox } = await load("@jiaoji/service-kit");
  const { wait, notifications } = await replay(api, db, authenticate, origin, sources, relayOutbox);
  const assistants = await organizer(api, db, sources);
  createMemberHome(authenticate, origin, { ...sources, notifications, assistants }).register(api);
  createReports(authenticate, origin, {
    ...sources,
    rosters: createRosterApi(db, { events: sources.events, signups: sources.signups }),
    match: { feedbackSummary: ({ user_id, event_id }) => feedback.summary(user_id, event_id) },
  }).register(api);
  return { wait, queryAssistant: (method, input) => assistants[method](input) };
}

async function routes(db, replies) {
  const { Hono } = local("hono");
  const { apiError, API_ERROR_STATUS } = await load("@jiaoji/schema");
  const app = new Hono();
  const api = new Hono();
  const services = await mount(api, db, replies);
  app.route("/api", api);
  app.notFound((context) => context.body(null, 501));
  app.onError((error, context) => {
    const code = Object.hasOwn(API_ERROR_STATUS, error.code) ? error.code : "internal";
    const details = code === "version_conflict" ? error.details : undefined;
    const { status, body } = apiError(code, "离线接口未完成", details);
    return context.json(body, status);
  });
  return { app, ...services };
}

function actor(app, id) {
  return {
    id,
    async request(path, { method, body, inviteCode }) {
      const response = await app.request(origin + path, {
        method,
        headers: {
          Origin: origin,
          ...(inviteCode ? { "X-Invite-Code": inviteCode } : {}),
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
  const { app, wait, queryAssistant } = await routes(db, replies);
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
    queryAssistant,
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
