/** 入口只转发请求和拼装跨模块数据，不连接数据库。 */
import { createGateway, type GatewayOptions } from "@jiaoji/gateway";
import {
  type InternalApi,
  type InternalContract,
  type ServiceModule,
  moduleHost,
  ACTIVITY_INTERNAL,
  AGENT_INTERNAL,
  ASSISTANT_INTERNAL,
  EVENT_INTERNAL,
  MATCH_INTERNAL,
  NOTIFY_INTERNAL,
  NOTIFY_READ,
  CONTACT_INTERNAL,
  CONTACT_SUBMISSION,
  SIGNUP_DIRECTORY,
  SIGNUP_INTERNAL,
  IDENTITY_INTERNAL,
  MATERIAL_INTERNAL,
  PROFILE_INTERNAL,
  ROSTER_INTERNAL,
} from "@jiaoji/schema";
import { internalClient } from "@jiaoji/service-kit";
import { createApp, remoteSession } from "@jiaoji/server";
import { createMemberHome } from "./home";
import { createMeModule } from "./me";
import { createReports } from "./reports";
import { createInterviewAvatar } from "./me/interview-avatar";
import { createDirectory } from "./directory";
import { introductionRoutes } from "./introduction";
import { createNotifications } from "./notifications";

export interface EntryOptions extends Omit<GatewayOptions, "local" | "join"> {
  /** 站点来源，写接口只接受本站页面的请求 */
  origin: string;
  token: string;
}

function avatarReader(materials: InternalApi<typeof MATERIAL_INTERNAL>) {
  return async (userId: string, id: string, purpose?: "avatar") => {
    const image = await materials.avatarImage({ user_id: userId, id, purpose });
    return {
      bytes: Buffer.from(image.base64, "base64"),
      approved_for: image.approved_for,
      contentType: image.content_type,
      face_count: image.face_count,
    };
  };
}

function clients({ urls, token, fetch }: EntryOptions) {
  const client = <C extends InternalContract>(name: ServiceModule, contract: C) =>
    internalClient(name, contract, { url: urls[moduleHost(name)], token, fetch });
  return {
    identity: client("identity", IDENTITY_INTERNAL),
    materials: client("material", MATERIAL_INTERNAL),
    contacts: client("contact", { ...CONTACT_INTERNAL, ...CONTACT_SUBMISSION }),
    profiles: client("profile", PROFILE_INTERNAL),
    signups: client("signup", { ...SIGNUP_INTERNAL, ...SIGNUP_DIRECTORY }),
    activities: client("activity", ACTIVITY_INTERNAL),
    rosters: client("roster", ROSTER_INTERNAL),
    events: client("event", EVENT_INTERNAL),
    assistants: client("assistant", ASSISTANT_INTERNAL),
    match: client("match", MATCH_INTERNAL),
    notifications: client("notify", { ...NOTIFY_INTERNAL, ...NOTIFY_READ }),
    agent: client("agent", AGENT_INTERNAL),
  };
}

export function createEntry(options: EntryOptions) {
  const { origin } = options;
  const readers = clients(options);
  const authenticate = remoteSession(readers.identity);
  const me = createMeModule(authenticate, origin, readers);
  const reports = createReports(authenticate, origin, readers);
  const notifications = createNotifications(authenticate, origin, readers);
  const home = createMemberHome(authenticate, origin, { ...readers, notifications });
  const avatar = createInterviewAvatar(
    authenticate,
    origin,
    avatarReader(readers.materials),
    me.setAvatar,
    {
      async find(user_id, id, module) {
        const { conversation } = await readers.agent.find({ user_id, id, module });
        return conversation ? { id: conversation.id, eventId: conversation.event_id } : null;
      },
    },
  );
  const { app } = createApp([
    me.register,
    avatar.register,
    reports.register,
    home.register,
    createDirectory(authenticate, origin, readers).register,
    introductionRoutes(authenticate, origin, readers),
    notifications.register,
  ]);
  return createGateway({
    urls: options.urls,
    fetch: options.fetch,
    limits: options.limits,
    addressOf: options.addressOf,
    local: app.fetch,
    join: (userId, code) => readers.signups.join({ user_id: userId, code }),
  });
}
