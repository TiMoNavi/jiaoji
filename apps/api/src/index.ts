import { enabledServices, type ServiceName } from "./services";
import {
  internalClient,
  internalHandler,
  requireInternalToken,
  runLoop,
  onShutdown,
  redisRateLimiter,
} from "@jiaoji/service-kit";
import { DRAFT_RULE } from "@jiaoji/event";
import { Redis } from "ioredis";
import { createErasureConsumers } from "./erasure";
import { createDb } from "@jiaoji/db";
import {
  AGENT_INTERNAL,
  AgeBand,
  ASSISTANT_INTERNAL,
  TOOL_INTERNAL,
  CONTACT_INTERNAL,
  MATERIAL_INTERNAL,
  EVENT_INTERNAL,
  ACTIVITY_INTERNAL,
  IDENTITY_INTERNAL,
  MATCH_INTERNAL,
  PROFILE_INTERNAL,
} from "@jiaoji/schema";
import { cardReader, identityDirectory, remoteSession } from "@jiaoji/server";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { createEventApi, createEventService } from "./local/events";
import { createActivityApi, createActivityModule } from "./local/activity";
import { createApp, serveService } from "@jiaoji/server";
import { createInterviewAvatar } from "./me/interview-avatar";
import { createAgentRuntime } from "@jiaoji/agent";
import { createAssistantModule, createAssistantService } from "@jiaoji/assistant";
import { remoteConversations } from "@jiaoji/server";
import { createAgentApi, createConversations } from "@jiaoji/agent/public";
import { createToolApi, remoteTools } from "@jiaoji/server";
import { createIdentityModuleFromEnv } from "@jiaoji/identity/auth";
import { createEventModule } from "./local/events";
import { createDrafterFromEnv } from "@jiaoji/event";
import { createObjectStoreFromEnv } from "@jiaoji/server";
import { createMeModule } from "./me";
import { createProfileModule } from "./local/profile";
import { createContactModule } from "./local/contacts";
import { createDbMatchData } from "./local/match-data";
import { createMatchRuntime } from "@jiaoji/match/runtime";
import { remoteMatchTools } from "@jiaoji/match/tools";
import { createProfileApi } from "./local/profile";
import {
  createMaterialAgentTools,
  createMaterialModule,
  createMaterialRuntime,
} from "@jiaoji/material";
import { createMaterialApi } from "@jiaoji/material/public";
import { type AgentTool } from "@jiaoji/server";

const port = Number(process.env.API_PORT ?? 4000);
const db = process.env.DATABASE_URL ? createDb().db : undefined;
// 有服务单独部署时，本进程经内部接口用它
const internalToken = process.env.INTERNAL_SERVICE_TOKEN
  ? requireInternalToken(process.env.INTERNAL_SERVICE_TOKEN)
  : undefined;
// 账号单独部署时（identity-service.ts），本进程不持有会话，也不需要 Logto 配置
const remoteIdentity = process.env.IDENTITY_SERVICE_URL
  ? internalClient("identity", IDENTITY_INTERNAL, {
      url: process.env.IDENTITY_SERVICE_URL,
      token: requireInternalToken(internalToken),
    })
  : undefined;
const localIdentity = remoteIdentity ? undefined : createIdentityModuleFromEnv();
const identity = remoteIdentity
  ? { authenticate: remoteSession(remoteIdentity), register: () => {}, onInvite: () => {} }
  : localIdentity;
const identityApi =
  remoteIdentity ?? (db ? createIdentityApi(db, localIdentity?.authenticate) : undefined);
const cards = identityApi && cardReader(identityApi);
const remoteMaterials = process.env.MATERIAL_SERVICE_URL
  ? internalClient("material", MATERIAL_INTERNAL, {
      url: process.env.MATERIAL_SERVICE_URL,
      token: requireInternalToken(internalToken),
    })
  : undefined;
const remoteAgent = process.env.AGENT_SERVICE_URL
  ? internalClient("agent", AGENT_INTERNAL, {
      url: process.env.AGENT_SERVICE_URL,
      token: requireInternalToken(internalToken),
    })
  : undefined;
// 对话归 agent；它单独部署时别的模块经内部接口读写
const conversations = remoteAgent
  ? remoteConversations(remoteAgent)
  : db
    ? createConversations(db)
    : undefined;
const materials =
  db && !remoteMaterials && process.env.MATERIAL_PARSER_URL
    ? createMaterialRuntime(db, process.env, undefined, identityApi!)
    : undefined;
const materialApi =
  remoteMaterials ??
  (db && materials
    ? createMaterialApi(db, { service: materials.service, identity: identityApi! })
    : undefined);
const materialOwner = async (userId: string) => {
  const card = (await cards?.([userId]))?.get(userId);
  const ageBand = AgeBand.safeParse(card?.ageBand);
  return { userId, ageBand: ageBand.success ? ageBand.data : undefined };
};

// 画像单独部署时，别的模块经内部接口读发布状态和进场资料
const remoteProfile = process.env.PROFILE_SERVICE_URL
  ? internalClient("profile", PROFILE_INTERNAL, {
      url: process.env.PROFILE_SERVICE_URL,
      token: requireInternalToken(internalToken),
    })
  : undefined;

// 每个模块自己提供工具清单，这里只做汇总。
const tools: AgentTool[] = [];
// 活动单独部署时（event-service.ts），别的模块经内部接口问它
const remoteEvents = process.env.EVENT_SERVICE_URL
  ? internalClient("event", EVENT_INTERNAL, {
      url: process.env.EVENT_SERVICE_URL,
      token: requireInternalToken(internalToken),
    })
  : undefined;
if (materialApi) tools.push(...createMaterialAgentTools(materialApi));
const objects = createObjectStoreFromEnv();
const events =
  db && identity && !remoteEvents && process.env.AUTH_PUBLIC_ORIGIN
    ? createEventModule(db, identity.authenticate, new URL(process.env.AUTH_PUBLIC_ORIGIN).origin, {
        drafter: createDrafterFromEnv(),
        // 广场图片放对象存储（和材料模块共用 S3_* 配置）；没配就没有图片功能，文字帖不受影响
        objects,
        conversations,
        publications: remoteProfile,
        cards,
        ...(process.env.REDIS_URL
          ? {
              drafts: redisRateLimiter(new Redis(process.env.REDIS_URL), "event-draft", DRAFT_RULE),
            }
          : {}),
      })
    : undefined;
if (events) tools.push(...events.tools);
const eventApi =
  remoteEvents ??
  (db
    ? createEventApi(
        db,
        events?.service ??
          createEventService(db, undefined, objects, conversations, undefined, cards),
      )
    : undefined);
if (eventApi && (events || remoteEvents)) {
  identity?.onInvite((userId, code) => eventApi.join({ user_id: userId, code }));
}
// 活动板块单独部署时，本进程不开它的接口，它的工具和读接口经内部接口取
const remoteActivity = process.env.ACTIVITY_SERVICE_URL
  ? internalClient("activity", ACTIVITY_INTERNAL, {
      url: process.env.ACTIVITY_SERVICE_URL,
      token: requireInternalToken(internalToken),
    })
  : undefined;
const activity =
  db && identity && eventApi && !remoteActivity && process.env.AUTH_PUBLIC_ORIGIN
    ? createActivityModule(
        db,
        identity.authenticate,
        new URL(process.env.AUTH_PUBLIC_ORIGIN).origin,
        { events: eventApi, cards },
      )
    : undefined;
if (activity) tools.push(...activity.tools);
const activityApi =
  remoteActivity ?? (db && eventApi ? createActivityApi(db, eventApi) : undefined);
// 联系方式单独部署时（contact-service.ts），本进程经内部接口用它，不需要解密密钥。
const remoteContacts = process.env.CONTACT_SERVICE_URL
  ? internalClient("contact", CONTACT_INTERNAL, {
      url: process.env.CONTACT_SERVICE_URL,
      token: requireInternalToken(internalToken),
    })
  : undefined;
const me =
  db &&
  identity &&
  process.env.AUTH_PUBLIC_ORIGIN &&
  (remoteContacts || process.env.CONTACT_ENCRYPTION_KEY)
    ? createMeModule(db, identity.authenticate, new URL(process.env.AUTH_PUBLIC_ORIGIN).origin, {
        contactKey: process.env.CONTACT_ENCRYPTION_KEY,
        contacts: remoteContacts,
        profiles: remoteProfile,
        identity: identityApi,
        events: remoteEvents,
      })
    : undefined;
if (db && identity && !me) console.warn("没有配置 CONTACT_ENCRYPTION_KEY，个人主页接口未开启");
const avatar =
  db && materialApi && me && identity && process.env.AUTH_PUBLIC_ORIGIN
    ? createInterviewAvatar(
        db,
        identity.authenticate,
        new URL(process.env.AUTH_PUBLIC_ORIGIN).origin,
        async (userId, id) => {
          const image = await materialApi.avatarImage({ user_id: userId, id });
          return {
            bytes: Buffer.from(image.base64, "base64"),
            contentType: image.content_type,
            filename: image.filename ?? null,
            description: image.description,
            face_count: image.face_count,
          };
        },
        me.setAvatar,
        conversations,
      )
    : undefined;
if (avatar) tools.push(avatar.tool);
// 画像：事实、草稿、确认、发布，以及画像访谈用的 profile.* / ui.* 工具
const profile =
  db && identity && !remoteProfile && process.env.AUTH_PUBLIC_ORIGIN
    ? createProfileModule(
        db,
        identity.authenticate,
        new URL(process.env.AUTH_PUBLIC_ORIGIN).origin,
        {
          defaultEvent: async (userId) =>
            (await eventApi!.currentEvent({ user_id: userId })).event_id,
          eventContext: async (eventId) => (await eventApi!.context({ event_id: eventId })).context,
          events: remoteEvents,
          contacts: remoteContacts,
          materials: remoteMaterials,
          conversations,
          identity: identityDirectory(identityApi!),
        },
      )
    : undefined;
if (profile) tools.push(...profile.tools);
const contacts =
  db &&
  identity &&
  !remoteContacts &&
  process.env.AUTH_PUBLIC_ORIGIN &&
  process.env.CONTACT_ENCRYPTION_KEY
    ? createContactModule(
        db,
        identity.authenticate,
        new URL(process.env.AUTH_PUBLIC_ORIGIN).origin,
        process.env.CONTACT_ENCRYPTION_KEY,
        { identity: identityApi, events: remoteEvents },
      )
    : undefined;
// 推荐：需要 DEEPSEEK_API_KEY；成员数据读库里已发布的画像（createDbMatchData，经 policy 裁剪）。
// 本地联调可以设 MATCH_SEED_FILE 改用虚构成员的 JSON（生产环境不允许）。
const remoteMatch = process.env.MATCH_SERVICE_URL
  ? internalClient("match", MATCH_INTERNAL, {
      url: process.env.MATCH_SERVICE_URL,
      token: requireInternalToken(internalToken),
    })
  : undefined;
const match = remoteMatch
  ? undefined
  : await createMatchRuntime(process.env, identity?.authenticate, {
      ...(db && !process.env.MATCH_SEED_FILE
        ? { data: createDbMatchData(db, remoteProfile, identityApi, remoteEvents, activityApi) }
        : {}),
      resolveEvent: async (owner) =>
        (await eventApi?.matchEvent({ user_id: owner.userId }))?.event_id ?? undefined,
      eventContext: async (eventId) =>
        (await eventApi?.context({ event_id: eventId }))?.context ?? null,
    });
if (match) tools.push(...match.tools);
if (remoteMatch) tools.push(...remoteMatchTools(remoteMatch));
// 画像、活动单独部署而对话还在本进程时，它们的工具经内部接口取
const toolUrls = [
  remoteProfile && process.env.PROFILE_SERVICE_URL,
  remoteEvents && process.env.EVENT_SERVICE_URL,
  remoteActivity && process.env.ACTIVITY_SERVICE_URL,
].filter((url): url is string => Boolean(url));
const remoteOwnTools = toolUrls.length
  ? remoteTools(
      toolUrls.map((url) =>
        internalClient("tools", TOOL_INTERNAL, {
          url,
          token: requireInternalToken(internalToken),
        }),
      ),
    )
  : undefined;
const allTools = remoteOwnTools ? async () => [...tools, ...(await remoteOwnTools())] : tools;
// 助手的配置和能力授权（17）。找人对话的工具都要先过它
const remoteAssistant = process.env.ASSISTANT_SERVICE_URL
  ? internalClient("assistant", ASSISTANT_INTERNAL, {
      url: process.env.ASSISTANT_SERVICE_URL,
      token: requireInternalToken(internalToken),
    })
  : undefined;
const assistants =
  db && eventApi && !remoteAssistant
    ? createAssistantService(db, { events: eventApi, tools: allTools })
    : undefined;
const agent =
  db && !remoteAgent
    ? await createAgentRuntime(
        db,
        identity?.authenticate,
        process.env,
        allTools,
        remoteAssistant ?? assistants?.api,
      )
    : undefined;
// SERVICES 决定这个进程对外开放哪些模块的接口；没设就是全部。
const selected = enabledServices(process.env.SERVICES);
// 配了远程联系方式服务，它的接口和消费者就都不归本进程
const remote: Partial<Record<ServiceName, unknown>> = {
  identity: remoteIdentity,
  contact: remoteContacts,
  material: remoteMaterials,
  match: remoteMatch,
  agent: remoteAgent,
  assistant: remoteAssistant,
  profile: remoteProfile,
  event: remoteEvents,
  activity: remoteActivity,
};
const enabled = (name: ServiceName) => selected(name) && !remote[name];
const when = <T>(service: ServiceName, value: T): T[] => (enabled(service) ? [value] : []);

const { app } = createApp([
  ...(identity ? when("identity", identity.register) : []),
  ...(events ? when("event", events.register) : []),
  ...(activity ? when("activity", activity.register) : []),
  ...(me ? when("me", me.register) : []),
  ...(avatar ? when("me", avatar.register) : []),
  ...(profile ? when("profile", profile.register) : []),
  ...(contacts ? when("contact", contacts) : []),
  ...(agent ? when("agent", agent.register) : []),
  ...(match ? when("match", match.register) : []),
  ...(assistants && identity && process.env.AUTH_PUBLIC_ORIGIN
    ? when(
        "assistant",
        createAssistantModule(
          assistants,
          identity.authenticate,
          new URL(process.env.AUTH_PUBLIC_ORIGIN).origin,
        ),
      )
    : []),
  ...(materials && identity && enabled("material")
    ? [
        createMaterialModule(materials.service, async (request) => {
          const userId = await identity.authenticate(request);
          return userId ? materialOwner(userId) : null;
        }),
      ]
    : []),
]);
if (agent && enabled("agent")) app.route("/mcp", agent.gateway);
// 给拆出去的服务用。路径不在 /api 下，网关和前端都转不到。
if (db && internalToken) {
  if (!remoteIdentity) {
    const handler = internalHandler(IDENTITY_INTERNAL, identityApi!, internalToken);
    app.post("/internal/identity/:method", (c) => handler(c.req.param("method"), c.req.raw));
  }
  if (!remoteEvents) {
    const handler = internalHandler(EVENT_INTERNAL, eventApi!, internalToken);
    app.post("/internal/event/:method", (c) => handler(c.req.param("method"), c.req.raw));
  }
  if (!remoteActivity && activityApi) {
    const handler = internalHandler(ACTIVITY_INTERNAL, activityApi, internalToken);
    app.post("/internal/activity/:method", (c) => handler(c.req.param("method"), c.req.raw));
  }
  if (!remoteProfile) {
    const profileApi = internalHandler(
      PROFILE_INTERNAL,
      createProfileApi(db, { page: profile && ((id) => profile.service.published(id)) }),
      internalToken,
    );
    app.post("/internal/profile/:method", (c) => profileApi(c.req.param("method"), c.req.raw));
  }
  // 本进程的 AI 工具，给单独部署的 agent 调用
  const toolApi = internalHandler(TOOL_INTERNAL, createToolApi(tools), internalToken);
  app.post("/internal/tools/:method", (c) => toolApi(c.req.param("method"), c.req.raw));
  if (assistants) {
    const handler = internalHandler(ASSISTANT_INTERNAL, assistants.api, internalToken);
    app.post("/internal/assistant/:method", (c) => handler(c.req.param("method"), c.req.raw));
  }
  if (!remoteAgent) {
    const agentApi = internalHandler(AGENT_INTERNAL, createAgentApi(db), internalToken);
    app.post("/internal/agent/:method", (c) => agentApi(c.req.param("method"), c.req.raw));
  }
}

serveService({
  app,
  name: "api",
  port,
  host: process.env.API_HOST,
  databaseUrl: process.env.DATABASE_URL,
  redisUrl: process.env.REDIS_URL,
});

// 注销删除。删了就找不回来，所以要显式打开；worker 那边同时要开事件投递。
if (process.env.EVENT_CONSUMERS_ENABLED === "1") {
  if (!db || !process.env.REDIS_URL) throw new Error("事件消费需要 DATABASE_URL 和 REDIS_URL");
  const redis = new Redis(process.env.REDIS_URL);
  const consumers = createErasureConsumers({
    db,
    redis,
    materials: materials?.storage ?? null,
    objects: objects ?? null,
    enabled,
    deleting:
      remoteIdentity &&
      (async (userId) => (await remoteIdentity.isDeleting({ user_id: userId })).deleting),
  });
  for (const consumer of consumers) {
    await consumer.ensureGroup();
    onShutdown(runLoop("注销删除", () => consumer.poll(), 2_000));
  }
}
