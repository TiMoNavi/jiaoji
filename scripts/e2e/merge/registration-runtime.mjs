import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { register } from "tsx/esm/api";
import { localTargets } from "../enrollment-upgrade-targets.mjs";

const eventPackage = createRequire(
  new URL("../../../services/event/package.json", import.meta.url),
);
const databasePackage = createRequire(
  new URL("../../../packages/db/package.json", import.meta.url),
);
const load = (name) => import(pathToFileURL(eventPackage.resolve(name)));

export const participants = 50;
export class RegistrationFailure extends Error {}

export function verify(condition, reason) {
  if (!condition) throw new RegistrationFailure(reason);
}

// 数据库异常可能包含完整地址或语句参数，只允许本地检查给出原因和数量。
export async function stage(name, run) {
  try {
    return await run();
  } catch (error) {
    const status = /应返回 \d{3}，收到 (?:\d{3}|无状态)$/.exec(error?.message)?.[0];
    const reason =
      error instanceof RegistrationFailure
        ? error.message
        : (status ?? "请检查本机测试服务和数据库");
    throw new RegistrationFailure(name + "未通过，" + reason);
  }
}

export async function withModules(run) {
  const unregister = register();
  try {
    const { createSignupService, createSignupApi, invalidateActivityAdmissions } =
      await load("@jiaoji/signup/public");
    const { eventAccess } = await load("@jiaoji/event/public");
    const { eligibleUsers, createRosterService } = await load("@jiaoji/roster/public");
    const { outbox } = await load("@jiaoji/db");
    return await run(
      {
        createSignupService,
        createSignupApi,
        invalidateActivityAdmissions,
        eventAccess,
        eligibleUsers,
        createRosterService,
        outbox,
      },
      load,
    );
  } finally {
    unregister();
  }
}

// 与活动进程相同的公开函数。独立连接池让所有申请都到达事务锁，避免默认十条连接分批排队。
export function services(runtime, overrides = {}) {
  const { db, modules, cards, eligibleUsers, attempts, identity, clock } = {
    ...runtime,
    ...overrides,
  };
  const events = modules.eventAccess(db, cards);
  const signup = modules.createSignupService(db, {
    cards,
    events,
    rosters: { eligibleUsers },
    clock,
  });
  const signups = modules.createSignupApi(signup);
  const roster = modules.createRosterService(db, { events, signups, attempts, identity });
  return { signup, roster };
}

async function clients(config) {
  const { internalClient, memoryRateLimiter } = await load("@jiaoji/service-kit");
  const { cardReader } = await load("@jiaoji/server");
  const { IDENTITY_INTERNAL } = await load("@jiaoji/schema");
  const identity = internalClient("identity", IDENTITY_INTERNAL, {
    url: "http://127.0.0.1:" + config.ports.identity,
    token: "event." + config.tokens.event,
  });
  return {
    identity,
    cards: cardReader(identity),
    attempts: memoryRateLimiter({ limit: 10, windowMs: 3_600_000 }),
  };
}

function connection(url, tag) {
  const postgres = databasePackage("postgres");
  return postgres(url, {
    max: participants,
    connect_timeout: 10,
    onnotice: () => {},
    connection: {
      application_name: tag,
      lock_timeout: "35s",
      statement_timeout: "45s",
      idle_in_transaction_session_timeout: "60s",
    },
  });
}

async function checkTarget(admin, pool, name, login) {
  const [source] = await admin`select current_database() as name`;
  const [actor] = await pool`select current_database() as name, current_user as login,
    pg_has_role(current_user, ${login.role}::name, 'MEMBER') as member,
    not rolsuper and not rolcreaterole and not rolcreatedb as restricted
    from pg_catalog.pg_roles where rolname = current_user`;
  verify(source?.name === name && actor?.name === name, "未连接到本轮活动测试库");
  verify(
    actor.login === login.username && actor.member && actor.restricted,
    "报名没有使用受限的活动进程账号",
  );
}

export async function withLocalDatabase(sqlOf, run) {
  verify(process.env.E2E_MERGE === "1", "请使用服务合并联调入口");
  const config = await import("../config.mjs");
  const login = config.logins.event;
  const [target] = localTargets([login.url]);
  const admin = sqlOf("event");
  verify(admin && admin === sqlOf("signup") && admin === sqlOf("roster"), "报名模块未共用测试库");
  const { drizzle } = databasePackage("drizzle-orm/postgres-js");
  const tag = "registration-" + randomUUID();
  const pool = connection(login.url, tag);
  try {
    await checkTarget(admin, pool, target.name, login);
    return await withModules(async (modules) => {
      const db = drizzle(pool);
      const channels = await clients(config);
      return run({
        ...channels,
        modules,
        db,
        admin,
        tag,
        login: login.username,
        source: config.split ? "event" : "core",
        eligibleUsers: modules.eligibleUsers,
      });
    });
  } finally {
    await pool.end({ timeout: 5 });
  }
}
