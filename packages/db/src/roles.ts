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

export const roleStatements: string[] = [
  `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${NO_CONTACTS_ROLE}') THEN
       CREATE ROLE ${NO_CONTACTS_ROLE} NOLOGIN;
     END IF;
   END $$`,
  `GRANT USAGE ON SCHEMA public TO ${NO_CONTACTS_ROLE}`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${NO_CONTACTS_ROLE}`,
  `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${NO_CONTACTS_ROLE}`,
  `REVOKE ALL ON ${CONTACT_TABLES.join(", ")} FROM ${NO_CONTACTS_ROLE}`,
];
