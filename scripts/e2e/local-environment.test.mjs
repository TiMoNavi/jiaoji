import { test } from "node:test";
import { equal, ok, throws } from "node:assert/strict";
import { SERVICE_HOSTS } from "../service-hosts.mjs";
import { createLocalEnvironment } from "../local-environment.mjs";

const env = {
  DATABASE_URL: "postgres://admin:example@localhost/e2e",
  ...Object.fromEntries(
    SERVICE_HOSTS.map((name) => ["DB_PASSWORD_" + name.toUpperCase(), name + "-fixture"]),
  ),
  CONTACT_ENCRYPTION_KEY: "fictional-contact",
  MATERIAL_REDACTION_KEY: "fictional-material",
  SERVICE_TOKEN_CONTACT: "test-contact",
  LIBRECHAT_API_KEY: "test-chat",
  POSTGRES_PASSWORD: "test-admin",
  JIAOJI_WINDOW_ALLOWLIST: "sample@1:" + "a".repeat(64),
  CREATION_DRAFT_DAILY_LIMIT: "0",
};
test("七个业务进程各自只获得本组数据库登录，敏感配置不分给找人和入口", () => {
  const local = createLocalEnvironment(env);
  for (const name of [...SERVICE_HOSTS, "api", "worker", "web"]) {
    const child = local(name);
    equal(
      child.JIAOJI_WINDOW_ALLOWLIST,
      name === "event" ? env.JIAOJI_WINDOW_ALLOWLIST : undefined,
    );
    equal(child.CREATION_DRAFT_DAILY_LIMIT, name === "agent" ? "0" : undefined);
    equal(
      child.CONTACT_ENCRYPTION_KEY,
      name === "contact" ? env.CONTACT_ENCRYPTION_KEY : undefined,
    );
    equal(child.LIBRECHAT_API_KEY, name === "agent" ? env.LIBRECHAT_API_KEY : undefined);
    if (!["file", "worker"].includes(name)) equal(child.MATERIAL_REDACTION_KEY, undefined);
    ok(
      !Object.keys(child).some((key) =>
        /^(SERVICE_TOKEN_|DB_PASSWORD_|POSTGRES_PASSWORD)/.test(key),
      ),
    );
    if (SERVICE_HOSTS.includes(name)) {
      const db = new URL(child.DATABASE_URL);
      equal(db.username, "jiaoji_" + name + "_app");
      equal(db.password, name + "-fixture");
    } else if (name !== "worker") equal(child.DATABASE_URL, undefined);
  }
});
test("找人未配置专用账号时不回退为数据库管理员", () => {
  throws(
    () => createLocalEnvironment({ ...env, DB_PASSWORD_MATCH: "" })("match"),
    /DB_PASSWORD_MATCH/,
  );
  throws(
    () => createLocalEnvironment({ ...env, APP_MATCH_DATABASE_URL: env.DATABASE_URL })("match"),
    /独立数据库账号/,
  );
});
