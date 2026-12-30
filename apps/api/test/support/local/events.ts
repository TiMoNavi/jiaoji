/**
 * 单进程部署时的活动与报名装配：对话、画像发布状态、账号名片没传的就用同一个库里的实现。
 * 业务模块使用与活动进程相同的同事务入口。
 */
import { createHash, randomUUID } from "node:crypto";
import { createEventServiceApp } from "@jiaoji/event/main";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { IDENTITY_INTERNAL } from "@jiaoji/schema";
import { internalHandler } from "@jiaoji/service-kit";
import { createConversations } from "@jiaoji/agent/public";
import { eventChatRoutes } from "@jiaoji/agent/event-chat";
import { AppError, redactContacts, type AgentTool } from "@jiaoji/server";
import { createDirectory } from "../../../src/directory";
import type { Db } from "@jiaoji/db";
import { createEventModule as createModule } from "@jiaoji/event";
import { createPlazaService as createPlaza } from "@jiaoji/event/plaza";
import { createEventApi as createApi, eventAccess, createEventChatApi } from "@jiaoji/event/public";
import { createEventService as createService } from "@jiaoji/event/service";
import { createEventTools as createTools } from "@jiaoji/event/tools";
import { createPublicationReader } from "@jiaoji/profile/public";
import { createRosterApi, eligibleUsers } from "@jiaoji/roster/public";
import { createShareModule } from "@jiaoji/share";
import { createSignupModule } from "@jiaoji/signup";
import {
  createSignupApi as createSignupHandlers,
  createSignupService,
} from "@jiaoji/signup/public";
import { createActivityApi } from "./activity";
import { localCards } from "./identity";

export type { EventAuthentication } from "@jiaoji/event";

const publicationsOf = (db: Db) => ({
  async publishedUserIds({ ids }: { ids: string[] }) {
    return createPublicationReader(db).publicationList(ids);
  },
});

type ServiceArgs = Parameters<typeof createService>;
type SignupDeps = Parameters<typeof createSignupService>[1];

function signupDeps(
  db: Db,
  clock?: () => Date,
  cards: SignupDeps["cards"] = localCards(db),
): SignupDeps {
  return { clock, events: eventAccess(db, cards), cards, rosters: { eligibleUsers } };
}

export function createSignupApi(db: Db, clock?: () => Date) {
  return createSignupHandlers(createSignupService(db, signupDeps(db, clock)));
}

/** 给别的模块用的报名接口 */
export const localSignups = createSignupApi;

function localRosters(db: Db, clock?: ServiceArgs[1]) {
  return createRosterApi(db, {
    events: eventAccess(db, localCards(db)),
    signups: { membership: (input) => localSignups(db, clock).membership(input) },
  });
}

function eventActivities(db: Db, clock?: ServiceArgs[1]): NonNullable<ServiceArgs[6]> {
  const boards = () => createActivityApi(db, localSignups(db, clock), clock);
  return {
    recapFacts: (tx, event) => boards().recapFacts(tx, event),
    presetStatus: (input) => boards().presetStatus(input),
    applyPreset: (input) => boards().applyPreset(input),
    copyConfiguration: (input) => boards().copyConfiguration(input),
  };
}

export function createEventService(
  db: Db,
  clock?: ServiceArgs[1],
  objects?: ServiceArgs[2],
  signups?: ServiceArgs[3],
  cards: ServiceArgs[4] = localCards(db),
): ReturnType<typeof createService> {
  return createService(
    db,
    clock,
    objects,
    signups ?? localSignups(db, clock),
    cards,
    localRosters(db, clock),
    eventActivities(db, clock),
  );
}

// 老的单库测试直接调用工具，模拟对话进程已完成本人核验，不提供产品运行入口。
function localChatTools(
  db: Db,
  service: ReturnType<typeof createService>,
  tools: AgentTool[],
): AgentTool[] {
  const chats = createConversations(db);
  const events = createEventChatApi(service);
  return tools.map((tool) => ({
    ...tool,
    async run(owner, input, ctx) {
      const { userId, conversationId } = owner;
      const found = await chats.find(userId, conversationId, "event");
      if (!found) throw new AppError("forbidden", "这不是办活动的对话");
      const eventId =
        found.eventId ??
        (await chats.bindEvent(
          found.id,
          (await events.createChatDraft({ user_id: userId })).event_id,
        ));
      const texts =
        tool.auditName === "event.propose" ? await chats.userTexts(conversationId, 100) : [];
      const conversation = {
        module: "event" as const,
        eventId,
        admissionId: null,
        latestUserAt: null,
        userTexts: texts.map((text) => redactContacts(text).text),
        userTextCount: texts.length,
      };
      return tool.run({ ...owner, conversation }, input, ctx);
    },
  }));
}

export function createEventTools(
  db: Db,
  service: Parameters<typeof createTools>[0],
  clock?: Parameters<typeof createTools>[1],
) {
  return localChatTools(db, service, createTools(service, clock));
}

type ModuleOptions = Parameters<typeof createModule>[3];
type Optional = "signups" | "cards" | "rosters";

type LocalOptions = Omit<ModuleOptions, Optional> &
  Partial<Pick<ModuleOptions, Optional>> & {
    publications?: ReturnType<typeof publicationsOf>;
  };

/** 在测试进程注册入口的名单和对话路由，业务服务仍各管自己的数据。 */
export function createEventModule(
  db: Db,
  authenticate: Parameters<typeof createModule>[1],
  origin: string,
  options: LocalOptions = {},
) {
  const { publications, ...rest } = options;
  const cards = options.cards ?? localCards(db);
  const signup = createSignupModule(db, authenticate, origin, signupDeps(db, options.clock, cards));
  const signups = createSignupHandlers(signup.service);
  const event = createModule(db, authenticate, origin, {
    ...rest,
    rosters: options.rosters ?? localRosters(db, options.clock),
    activities: options.activities ?? eventActivities(db, options.clock),
    signups: options.signups ?? signups,
    cards,
  });
  const share = createShareModule(authenticate, origin, {
    events: createApi(event.service, event.plaza),
    signups,
    objects: options.objects,
  });
  const profiles = publications ?? publicationsOf(db);
  const directory = createDirectory(authenticate, origin, { signups, profiles });
  const chat = createEventChatApi(event.service);
  const conversations = eventChatRoutes(createConversations(db), chat, authenticate, origin);
  const register: typeof event.register = (api) => {
    share.register(api);
    signup.register(api);
    directory.register(api);
    conversations(api);
    event.register(api);
  };
  const tools = localChatTools(db, event.service, event.tools);
  return { ...event, register, tools, service: combinedService(event, signup, share, directory) };
}

function combinedService(
  event: ReturnType<typeof createModule>,
  signup: ReturnType<typeof createSignupModule>,
  share: ReturnType<typeof createShareModule>,
  directory: ReturnType<typeof createDirectory>,
) {
  const { join, leave, setMember, setDuties, admit } = signup.service;
  const { currentEventId, matchEventId } = signup.service;
  const { publicByCode, replacePoster, poster } = share.service;
  const { members, people } = directory;
  return Object.assign({}, event.service, {
    publicByCode,
    replacePoster,
    poster,
    join,
    leave,
    members,
    setMember,
    setDuties,
    people,
    admit,
    currentEventId,
    matchEventId,
  });
}

type PlazaOptions = Parameters<typeof createPlaza>[1];
type PlazaOptional = "cards" | "signups";

export function createPlazaService(
  db: Db,
  options: Omit<PlazaOptions, PlazaOptional> & Partial<Pick<PlazaOptions, PlazaOptional>> = {},
) {
  return createPlaza(db, {
    ...options,
    cards: options.cards ?? localCards(db),
    signups: options.signups ?? localSignups(db, options.clock),
  });
}

export function createEventApi(
  db: Db,
  service: Parameters<typeof createApi>[0] = createEventService(db),
) {
  return createApi(service, {
    notificationTarget: (input) =>
      createEventModule(db, async () => null, "http://localhost").plaza.notificationTarget(input),
  });
}

// 账号独立，六个活动模块均须本地调用。任何发往同组的内部请求都不转发。
export function isolatedEventApp(db: Db, accounts: Db, origin: string) {
  const key = randomUUID();
  const hash = createHash("sha256").update(key).digest("hex");
  const token = "event." + key;
  const callers = { api: hash, agent: hash, profile: hash, match: hash };
  const identify = createIdentityApi(accounts, async (request) => request.headers.get("Cookie"));
  const identity = internalHandler(IDENTITY_INTERNAL, identify, token);
  const network: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.hostname !== "identity" || !url.pathname.startsWith("/internal/identity/")) {
      throw new Error("不应访问同组模块或未授权目标");
    }
    return identity(url.pathname.split("/").at(-1)!, request);
  };
  const app = createEventServiceApp({
    db,
    origin,
    token,
    callers,
    identityUrl: "http://identity",
    fileUrl: "http://file",
    fetch: network,
  });
  const at = (name: keyof typeof callers) => ({
    url: "http://event",
    token: name + "." + key,
    fetch: ((input, init) => app.request(String(input), init)) as typeof fetch,
  });
  return { app, at };
}
