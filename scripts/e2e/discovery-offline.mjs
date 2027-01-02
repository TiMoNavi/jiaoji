/** 进程内路由与独立内存库。只模拟登录和 Redis 的配额存储，不监听网络。 */
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { payload, responseData } from "./http-data.mjs";

const local = createRequire(new URL("../../apps/api/package.json", import.meta.url));
const origin = "https://hall-guide.invalid";
const load = (name) => import(pathToFileURL(local.resolve(name)));
const authenticate = async (request) => request.headers.get("X-Offline-Participant");

async function participants(api, db) {
  const { createEventApi, createEventModule, localSignups } =
    await import("../../apps/api/test/support/local/events.ts");
  const { createActivityApi, createActivityModule } =
    await import("../../apps/api/test/support/local/activity.ts");
  const { createProfileApi, createProfileModule } =
    await import("../../apps/api/test/support/local/profile.ts");
  const { createIdentityApi } = await import("../../apps/api/test/support/local/identity.ts");
  const { createContactApi } = await load("@jiaoji/contact/public");
  const { createMeModule } = await import("../../apps/api/src/me/index.ts");
  const { registerAccount } = await load("@jiaoji/identity/auth/account");
  const { createAccountService } = await load("@jiaoji/identity/account/service");
  createEventModule(db, authenticate, origin).register(api);
  createActivityModule(db, authenticate, origin).register(api);
  createProfileModule(db, authenticate, origin).register(api);
  const signups = localSignups(db);
  const identity = createIdentityApi(db);
  const events = createEventApi(db);
  const secret = randomUUID();
  const sources = {
    events,
    signups,
    identity,
    profiles: createProfileApi(db),
    contacts: createContactApi(db, secret, { events, signups, identity }),
    activities: createActivityApi(db, signups),
  };
  registerAccount(api, {
    origin,
    accounts: createAccountService(db, { match: "test-match" }),
    requireAccount: async (c) => ({ id: await authenticate(c.req.raw) }),
  });
  createMeModule(authenticate, origin, sources).register(api);
  return { sources, secret };
}

// 这场最多只有一个符合条件的候选人，无需模拟 Redis 的多人轮换排序。
async function exposure(api, contacts) {
  const { createExposureModule } = await load("@jiaoji/match/exposure/routes");
  const { pendingCounts } = await load("@jiaoji/match/exposure/pending");
  const { InMemoryExposure, decideExposure, reachedPendingCap } =
    await load("@jiaoji/match/exposure");
  const counts = new InMemoryExposure(0);
  const limits = {
    preferences: async (id) => counts.limit(id) ?? {},
    async setPreferences(id, limit) {
      counts.setLimit(id, limit);
      return limit;
    },
  };
  createExposureModule(limits, authenticate, origin)(api);
  const personal = new Map();
  const eligible = async (users, surface, review = false) => {
    const pending = await pendingCounts(contacts, users);
    const ledger = {
      windowCount: (id) => (surface === "discover" ? 0 : counts.windowCount(id)),
      dayCount: (id) => (surface === "discover" ? 0 : counts.dayCount(id)),
      limit: (id) => counts.limit(id),
      pendingBlocked(id, config) {
        const groups = pending.get(id);
        return !groups || reachedPendingCap(groups, config);
      },
      personalCount: (id) => (review ? 0 : (personal.get(id) ?? 0)),
    };
    return users.filter((id) => !decideExposure(id, ledger));
  };
  const claim = async ({ candidates, limit, surface, at }) => {
    const users = candidates.map((item) => item.userId);
    const ids = (await eligible(users, surface)).slice(0, limit);
    if (surface !== "discover") counts.recordExposure(ids, at);
    for (const id of ids) personal.set(id, (personal.get(id) ?? 0) + 1);
    return { ids, unavailable: false };
  };
  return { claim, reviewExposure: async (ids) => new Set(await eligible(ids, "discover", true)) };
}

async function details(api, db, policy, chat) {
  const { createDbMatchData } = await import("../../apps/api/test/support/local/match-data.ts");
  const { createScopedMatch } = await load("@jiaoji/match/dialogue/index");
  const { createMatchModule } = await load("@jiaoji/match/routes");
  const { MemorySessions } = await load("@jiaoji/match/service");
  const data = createDbMatchData(db);
  const { service } = createScopedMatch(
    { data, chat, sessions: new MemorySessions(), resolveEvent: async () => null },
    policy,
  );
  createMatchModule(service, authenticate)(api);
}

async function draftModule(api, policy, unexpected) {
  const { draftRoutes } = await load("@jiaoji/agent/drafts/index");
  const { applicationFacts } = await load("@jiaoji/match/discovery/application");
  draftRoutes({
    authenticate,
    env: { AUTH_PUBLIC_ORIGIN: origin },
    matches: { applicationFacts: (query) => applicationFacts(policy, query) },
    redis: { eval: unexpected },
    fetch: unexpected,
  })(api);
}

async function mount(api, db, matches, chat) {
  const { createContactModule } = await load("@jiaoji/contact");
  const { createNeedsService } = await load("@jiaoji/match/needs/service");
  const { createNeedsModule } = await load("@jiaoji/match/needs/routes");
  const { createDiscovery } = await load("@jiaoji/match/discovery/index");
  const { createDiscoveryModule } = await load("@jiaoji/match/discovery/routes");
  const { createJournal } = await load("@jiaoji/match/journal/index");
  const { sources, secret } = await participants(api, db);
  const needs = createNeedsService(matches, sources);
  const journal = createJournal(matches);
  const policy = {
    sources: { ...sources, contact: sources.contacts },
    needs,
    journal,
    ...(await exposure(api, sources.contacts)),
    chat,
    clock: () => new Date(),
  };
  const discovery = createDiscovery(policy);
  createNeedsModule(needs, authenticate, origin)(api);
  createDiscoveryModule(discovery, authenticate, origin)(api);
  const match = {
    recommendationSource: async ({ user_id, event_id, target_id, recommendation_id }) => ({
      available: await discovery.source(user_id, event_id, target_id, recommendation_id),
    }),
  };
  createContactModule(db, authenticate, origin, secret, { ...sources, match })(api);
  await draftModule(api, policy, chat);
  await details(api, db, policy, chat);
}

async function routes(db, matches, chat) {
  const { Hono } = local("hono");
  const { apiError, API_ERROR_STATUS } = await load("@jiaoji/schema");
  const api = new Hono();
  await mount(api, db, matches, chat);
  const app = new Hono();
  app.route("/api", api);
  app.notFound((c) => c.body(null, 501));
  app.onError((error, c) => {
    const code = Object.hasOwn(API_ERROR_STATUS, error.code) ? error.code : "internal";
    const { status, body } = apiError(
      code,
      code === "internal" ? "离线请求未完成" : error.message,
      error.details,
    );
    return c.json(body, status);
  });
  return app;
}

function actor(app, id) {
  return {
    id,
    async request(path, { method, body, from = origin } = {}) {
      const content = payload(body);
      const response = await app.request(origin + path, {
        method,
        headers: {
          Origin: from,
          ...(id ? { "X-Offline-Participant": id } : {}),
          "Content-Type": content.type,
        },
        body: content.data,
      });
      const { status, headers } = response;
      return { status, headers, data: await responseData(response) };
    },
  };
}

async function fixture(db, matches, work) {
  const { users } = await load("@jiaoji/identity/db");
  let calls = 0;
  const app = await routes(db, matches, async () => {
    calls++;
    throw new Error("找人卡片不应请求模型");
  });
  const names = new Set();
  const register = async (name, displayName) => {
    if (names.has(name) || !/^[a-z][a-z0-9-]{0,30}$/.test(name))
      throw new Error("虚构账号重复或不符");
    names.add(name);
    const id = randomUUID();
    await db.insert(users).values({ id, displayName, handle: "offline-" + names.size });
    return actor(app, id);
  };
  const steps = [];
  await work({
    alice: await register("alice", "导览路人甲"),
    bob: await register("bob", "导览路人乙"),
    register,
    guest: actor(app),
    steps,
    step: (label) => steps.push(label),
  });
  if (calls) throw new Error("离线检查产生模型调用");
}

export async function offline(work, beforeLoad) {
  const { register } = local("tsx/esm/api");
  const unregister = register();
  let memory, matches;
  try {
    await beforeLoad?.();
    const { createTestDb } = await load("@jiaoji/db/testing");
    memory = await createTestDb();
    matches = await createTestDb();
    await fixture(memory.db, matches.db, work);
  } finally {
    await matches?.pg.close();
    await memory?.pg.close();
    await unregister();
  }
}
