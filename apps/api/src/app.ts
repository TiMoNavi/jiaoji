/**
 * core 只做页面拼装（13 第 3 节）：个人主页和主办方统计由几个服务的数据拼成，
 * 外加访谈里确认头像。它不连数据库，全部经内部接口取。
 */
import {
  type InternalApi,
  ACTIVITY_INTERNAL,
  AGENT_INTERNAL,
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

export function createCoreApp(options: CoreOptions) {
  const { origin, token, fetch } = options;
  const at = (url: string) => ({ url, token, fetch });
  const identity = internalClient("identity", IDENTITY_INTERNAL, at(options.identityUrl));
  const materials = internalClient("material", MATERIAL_INTERNAL, at(options.materialUrl));
  const authenticate = remoteSession(identity);
  const contacts = internalClient("contact", CONTACT_INTERNAL, at(options.contactUrl));
  const profiles = internalClient("profile", PROFILE_INTERNAL, at(options.profileUrl));
  const signups = internalClient("signup", SIGNUP_INTERNAL, at(options.signupUrl));
  const readers = { identity, contacts, profiles, signups };
  const me = createMeModule(authenticate, origin, { ...readers, materials });
  const reports = createReports(authenticate, origin, {
    ...readers,
    activities: internalClient("activity", ACTIVITY_INTERNAL, at(options.activityUrl)),
    rosters: internalClient("roster", ROSTER_INTERNAL, at(options.rosterUrl)),
  });
  const avatar = createInterviewAvatar(
    authenticate,
    origin,
    avatarReader(materials),
    me.setAvatar,
    remoteConversations(internalClient("agent", AGENT_INTERNAL, at(options.agentUrl))),
  );
  const { app } = createApp([me.register, avatar.register, reports.register]);
  // 访谈里确认头像的 AI 工具在这里：它要读材料、写账号头像
  const tools = internalHandler(
    TOOL_INTERNAL,
    createToolApi([avatar.tool]),
    internalGuard("api", "tools", options),
  );
  app.post("/internal/tools/:method", (c) => tools(c.req.param("method"), c.req.raw));
  return app;
}
