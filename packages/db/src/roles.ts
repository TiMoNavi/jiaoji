/**
 * 数据库账号的权限隔离（13 第 6 节）。每个模块一个 schema、一个角色，进程只继承所负责的角色，
 * 外加 `shared` 里的两张事件表。跨服务读数据在数据库这一层就会被拒绝，不依赖代码自觉。
 *
 * 角色本身不能登录；部署时建一个登录用户并 GRANT 给它（roles 脚本可按环境变量代建）。
 * 每次迁移后重跑一遍（幂等）。
 */
import { SERVICE_GROUPS, SERVICE_HOSTS, type ServiceHost } from "@jiaoji/schema/service-groups";

export const CONTACT_ROLE = "jiaoji_contact";
export const MATERIAL_ROLE = "jiaoji_material";
export const AGENT_ROLE = "jiaoji_agent";
export const PROFILE_ROLE = "jiaoji_profile";
export const IDENTITY_ROLE = "jiaoji_identity";
export const EVENT_ROLE = "jiaoji_event";
export const ASSISTANT_ROLE = "jiaoji_assistant";
export const ACTIVITY_ROLE = "jiaoji_activity";
export const SIGNUP_ROLE = "jiaoji_signup";
/** 除了联系方式什么都能读写：测试用它核对推荐链路读不到联系方式 */
export const NO_CONTACTS_ROLE = "jiaoji_no_contacts";

/** 联系方式，以及材料里遮蔽下来的联系方式原文 */
export const CONTACT_TABLES = [
  "contact.contact_channels",
  "contact.contact_qr_codes",
  "contact.contact_grants",
  "contact.contact_access_log",
  "material.material_redactions",
] as const;

/** 服务角色 → 自己的 schema；emits 表示它要往发件箱写事件 */
export const SERVICE_ROLES = [
  { role: "jiaoji_file", schema: "file", emits: false },
  { role: "jiaoji_onboarding", schema: "onboarding", emits: false },
  { role: "jiaoji_roster", schema: "roster", emits: false },
  { role: "jiaoji_notify", schema: "notify", emits: false },
  { role: "jiaoji_match", schema: "match", emits: false },
  { role: SIGNUP_ROLE, schema: "signup", emits: true },
  { role: CONTACT_ROLE, schema: "contact", emits: true },
  { role: MATERIAL_ROLE, schema: "material", emits: true },
  { role: AGENT_ROLE, schema: "agent", emits: false },
  { role: PROFILE_ROLE, schema: "profile", emits: true },
  { role: IDENTITY_ROLE, schema: "identity", emits: true },
  { role: EVENT_ROLE, schema: "event", emits: true },
  { role: ASSISTANT_ROLE, schema: "assistant", emits: false },
  { role: ACTIVITY_ROLE, schema: "activity", emits: true },
] as const;

const createRole = (role: string) => `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN
       CREATE ROLE ${role} NOLOGIN;
     END IF;
   END $$`;

const ownSchema = (role: string, schema: string) => [
  `GRANT USAGE ON SCHEMA ${schema} TO ${role}`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${schema} TO ${role}`,
  `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${schema} TO ${role}`,
];

const serviceStatements = ({ role, schema, emits }: (typeof SERVICE_ROLES)[number]) => [
  createRole(role),
  ...ownSchema(role, schema),
  `GRANT USAGE ON SCHEMA shared TO ${role}`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON shared.processed_events TO ${role}`,
  ...(emits
    ? [
        `GRANT INSERT ON shared.outbox TO ${role}`,
        `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA shared TO ${role}`,
      ]
    : []),
];

/** 原模块角色和旧表保持隔离。组合进程另用组角色，单模块沿用原角色。 */
export function hostRole(host: ServiceHost) {
  return "jiaoji_" + host + (SERVICE_GROUPS[host].length > 1 ? "_host" : "");
}
function groupStatements(host: ServiceHost) {
  const modules: readonly string[] = SERVICE_GROUPS[host];
  if (modules.length === 1) return [];
  const group = hostRole(host);
  const roles = SERVICE_ROLES.filter((entry) => modules.includes(entry.schema)).map(
    (entry) => entry.role,
  );
  return [createRole(group), "GRANT " + roles.join(", ") + " TO " + group];
}

export const roleStatements: string[] = [
  createRole(NO_CONTACTS_ROLE),
  ...[
    "identity",
    "event",
    "activity",
    "material",
    "profile",
    "agent",
    "assistant",
    "onboarding",
    "signup",
    "shared",
  ].flatMap((schema) => ownSchema(NO_CONTACTS_ROLE, schema)),
  `REVOKE ALL ON material.material_redactions FROM ${NO_CONTACTS_ROLE}`,
  ...SERVICE_ROLES.flatMap(serviceStatements),
  // 阶段 3B 的账号样板曾直接授予模块角色。升级该中间版本时把权限收回到进程。
  "REVOKE jiaoji_onboarding FROM jiaoji_identity",
  ...SERVICE_HOSTS.flatMap(groupStatements),
];

/**
 * 按环境变量建登录账号：`DB_PASSWORD_CONTACT=…` 建出 `jiaoji_contact_app` 并授予 `jiaoji_contact`。
 * 密码拼进 SQL，所以只收字母、数字、下划线和连字符。
 */
export function loginStatements(env: Record<string, string | undefined>): string[] {
  return SERVICE_HOSTS.flatMap((host) => {
    const role = "jiaoji_" + host;
    const variable = `DB_PASSWORD_${role.replace("jiaoji_", "").toUpperCase()}`;
    const password = env[variable];
    if (!password) return [];
    if (!/^[A-Za-z0-9_-]{16,}$/.test(password)) {
      throw new Error(`${variable} 要至少 16 位，只用字母、数字、下划线和连字符`);
    }
    const login = `${role}_app`;
    return [
      createRole(login),
      `ALTER ROLE ${login} LOGIN PASSWORD '${password}'`,
      `GRANT ${hostRole(host)} TO ${login}`,
    ];
  });
}
