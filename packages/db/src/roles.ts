/**
 * 数据库账号的权限隔离（13 第 6 节）。推荐和对话进程用这个角色连库时，
 * 在数据库这一层就读不到联系方式，不依赖代码自觉。
 *
 * 角色本身不能登录；部署时建一个登录用户并 GRANT 给它。每次迁移后重跑一遍（幂等）。
 */
export const NO_CONTACTS_ROLE = "jiaoji_no_contacts";

/** 联系方式，以及材料里遮蔽下来的联系方式原文 */
export const CONTACT_TABLES = [
  "contact_channels",
  "contact_qr_codes",
  "contact_grants",
  "contact_access_log",
  "material_redactions",
] as const;

/** 联系方式服务进程的角色：只碰自己的表和事件去重表 */
export const CONTACT_ROLE = "jiaoji_contact";

export const CONTACT_SERVICE_TABLES = [
  "contact_channels",
  "contact_qr_codes",
  "contact_grants",
  "contact_access_log",
  "processed_events",
] as const;

/** 材料服务进程的角色：自己的表、事件去重表，发件箱只能写入 */
export const MATERIAL_ROLE = "jiaoji_material";

export const MATERIAL_SERVICE_TABLES = [
  "materials",
  "material_chunks",
  "material_redactions",
  "link_snapshots",
  "media",
  "processed_events",
] as const;

/** 对话服务进程的角色：对话、消息和用量记录 */
export const AGENT_ROLE = "jiaoji_agent";

export const AGENT_SERVICE_TABLES = [
  "conversations",
  "messages",
  "agent_runs",
  "tool_calls",
  "processed_events",
] as const;

/** 画像服务进程的角色：画像事实、版式、发布和进场资料；发件箱只能写入 */
export const PROFILE_ROLE = "jiaoji_profile";

export const PROFILE_SERVICE_TABLES = [
  "builder_sessions",
  "facts",
  "fact_revisions",
  "layouts",
  "publications",
  "profile_heads",
  "onboarding_profiles",
  "profile_snapshots",
  "processed_events",
] as const;

/** 账号服务进程的角色：账号、会话、授权记录和头像；发件箱只能写入 */
export const IDENTITY_ROLE = "jiaoji_identity";

export const IDENTITY_SERVICE_TABLES = [
  "users",
  "identities",
  "identity_sessions",
  "identity_flows",
  "identity_rate_limits",
  "handle_redirects",
  "consents",
  "user_avatars",
  "processed_events",
] as const;

/** 活动服务进程的角色：活动、成员和广场的表、事件去重表，发件箱只能写入 */
export const EVENT_ROLE = "jiaoji_event";

export const EVENT_SERVICE_TABLES = [
  "events",
  "event_profiles",
  "event_members",
  "event_posts",
  "event_post_images",
  "event_post_comments",
  "event_post_likes",
  "event_chat_edits",
  "processed_events",
] as const;

const createRole = (role: string) => `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN
       CREATE ROLE ${role} NOLOGIN;
     END IF;
   END $$`;

export const roleStatements: string[] = [
  createRole(NO_CONTACTS_ROLE),
  `GRANT USAGE ON SCHEMA public TO ${NO_CONTACTS_ROLE}`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${NO_CONTACTS_ROLE}`,
  `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${NO_CONTACTS_ROLE}`,
  `REVOKE ALL ON ${CONTACT_TABLES.join(", ")} FROM ${NO_CONTACTS_ROLE}`,
  createRole(CONTACT_ROLE),
  `GRANT USAGE ON SCHEMA public TO ${CONTACT_ROLE}`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ${CONTACT_SERVICE_TABLES.join(", ")} TO ${CONTACT_ROLE}`,
  `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${CONTACT_ROLE}`,
  createRole(MATERIAL_ROLE),
  `GRANT USAGE ON SCHEMA public TO ${MATERIAL_ROLE}`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ${MATERIAL_SERVICE_TABLES.join(", ")} TO ${MATERIAL_ROLE}`,
  `GRANT INSERT ON outbox TO ${MATERIAL_ROLE}`,
  `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${MATERIAL_ROLE}`,
  createRole(AGENT_ROLE),
  `GRANT USAGE ON SCHEMA public TO ${AGENT_ROLE}`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ${AGENT_SERVICE_TABLES.join(", ")} TO ${AGENT_ROLE}`,
  `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${AGENT_ROLE}`,
  createRole(PROFILE_ROLE),
  `GRANT USAGE ON SCHEMA public TO ${PROFILE_ROLE}`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ${PROFILE_SERVICE_TABLES.join(", ")} TO ${PROFILE_ROLE}`,
  `GRANT INSERT ON outbox TO ${PROFILE_ROLE}`,
  `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${PROFILE_ROLE}`,
  createRole(IDENTITY_ROLE),
  `GRANT USAGE ON SCHEMA public TO ${IDENTITY_ROLE}`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ${IDENTITY_SERVICE_TABLES.join(", ")} TO ${IDENTITY_ROLE}`,
  `GRANT INSERT ON outbox TO ${IDENTITY_ROLE}`,
  `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${IDENTITY_ROLE}`,
  createRole(EVENT_ROLE),
  `GRANT USAGE ON SCHEMA public TO ${EVENT_ROLE}`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ${EVENT_SERVICE_TABLES.join(", ")} TO ${EVENT_ROLE}`,
  `GRANT INSERT ON outbox TO ${EVENT_ROLE}`,
  `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${EVENT_ROLE}`,
];
