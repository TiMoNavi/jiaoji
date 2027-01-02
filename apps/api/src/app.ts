/**
 * core 只做页面拼装（13 第 3 节）：活动首页、个人主页和主办方统计由各服务提供数据，
 * 外加访谈里确认头像。它不连数据库，全部经内部接口取。
 */
import {
  type InternalApi,
  ACTIVITY_INTERNAL,
  AGENT_INTERNAL,
  ASSISTANT_INTERNAL,
  EVENT_INTERNAL,
  MATCH_INTERNAL,
  NOTIFY_INTERNAL,
  CONTACT_INTERNAL,
  SIGNUP_INTERNAL,
  IDENTITY_INTERNAL,
  MATERIAL_INTERNAL,
  PROFILE_INTERNAL,
  ROSTER_INTERNAL,
  TOOL_INTERNAL,
} from "@jiaoji/schema";
import {
  internalClient,
  internalHandler,
  internalGuard,
  type CallerHashes,
} from "@jiaoji/service-kit";
import { createApp, createToolApi, remoteConversations, remoteSession } from "@jiaoji/server";
import { createMemberHome } from "./home";
import { createMeModule } from "./me";
import { createReports } from "./reports";
import { createInterviewAvatar } from "./me/interview-avatar";

export interface CoreOptions {
  /** 站点来源，写接口只接受本站页面的请求 */
  origin: string;
  identityUrl: string;
  contactUrl: string;
  profileUrl: string;
  signupUrl: string;
  materialUrl: string;
  agentUrl: string;
  activityUrl: string;
  rosterUrl: string;
  eventUrl: string;
  assistantUrl: string;
  matchUrl: string;
  notifyUrl: string;
  token: string;
  callers?: CallerHashes;
  fetch?: typeof fetch;
}

function avatarReader(materials: InternalApi<typeof MATERIAL_INTERNAL>) {
  return async (userId: string, id: string, purpose?: "avatar") => {
    const image = await materials.avatarImage({ user_id: userId, id, purpose });
    return {
      bytes: Buffer.from(image.base64, "base64"),
      approved_for: image.approved_for,
      contentType: image.content_type,
      filename: image.filename ?? null,
      description: image.description,
      face_count: image.face_count,
    };
  };
}

function clients(options: CoreOptions) {
  const at = (url: string) => ({ url, token: options.token, fetch: options.fetch });
  return {
    identity: internalClient("identity", IDENTITY_INTERNAL, at(options.identityUrl)),
    materials: internalClient("material", MATERIAL_INTERNAL, at(options.materialUrl)),
    contacts: internalClient("contact", CONTACT_INTERNAL, at(options.contactUrl)),
    profiles: internalClient("profile", PROFILE_INTERNAL, at(options.profileUrl)),
    signups: internalClient("signup", SIGNUP_INTERNAL, at(options.signupUrl)),
    activities: internalClient("activity", ACTIVITY_INTERNAL, at(options.activityUrl)),
    rosters: internalClient("roster", ROSTER_INTERNAL, at(options.rosterUrl)),
    events: internalClient("event", EVENT_INTERNAL, at(options.eventUrl)),
    assistants: internalClient("assistant", ASSISTANT_INTERNAL, at(options.assistantUrl)),
    match: internalClient("match", MATCH_INTERNAL, at(options.matchUrl)),
    notifications: internalClient("notify", NOTIFY_INTERNAL, at(options.notifyUrl)),
    agent: internalClient("agent", AGENT_INTERNAL, at(options.agentUrl)),
  };
}

export function createCoreApp(options: CoreOptions) {
  const { origin } = options;
  const readers = clients(options);
  const authenticate = remoteSession(readers.identity);
  const me = createMeModule(authenticate, origin, readers);
  const reports = createReports(authenticate, origin, readers);
  const home = createMemberHome(authenticate, origin, readers);
  const avatar = createInterviewAvatar(
    authenticate,
    origin,
    avatarReader(readers.materials),
    me.setAvatar,
    remoteConversations(readers.agent),
  );
  const { app } = createApp([me.register, avatar.register, reports.register, home.register]);
  // 访谈里确认头像的 AI 工具在这里：它要读材料、写账号头像
  const tools = internalHandler(
    TOOL_INTERNAL,
    createToolApi([avatar.tool]),
    internalGuard("api", "tools", options),
  );
  app.post("/internal/tools/:method", (c) => tools(c.req.param("method"), c.req.raw));
  return app;
}
