import {
  client,
  contactKey,
  databaseOf,
  databaseUrl,
  logins,
  mcpKey,
  ports,
  secret,
  serviceNames,
  shared,
  split,
  tokens,
} from "./config.mjs";
import { startProcess } from "./processes.mjs";
import { until, requestUrl } from "./http.mjs";

function startAccounts(start, oidc) {
  start("core", "apps/api", "src/index.ts", { API_PORT: String(ports.core) });
  start("identity", "services/identity", "src/main.ts", {
    DATABASE_URL: logins.identity.url,
    IDENTITY_PORT: String(ports.identity),
    LOGTO_ISSUER: oidc.issuer,
    LOGTO_CLIENT_ID: client.id,
    LOGTO_CLIENT_SECRET: client.secret,
    IDENTITY_HASH_KEY: secret(),
    TERMS_POLICY_VERSION: "e2e",
    PRIVACY_POLICY_VERSION: "e2e",
    MATCH_POLICY_VERSION: "e2e",
    AUTH_REGISTER_PAGE: "/register",
  });
  const contact = start("contact", "services/contact", "src/main.ts", {
    DATABASE_URL: logins.contact.url,
    CONTACT_PORT: String(ports.contact),
    CONTACT_ENCRYPTION_KEY: contactKey,
  });
  return contact;
}

function startActivities(start) {
  // 对象存储没配：文字帖不受影响，这里不传图
  start("event", "services/event", "src/main.ts", {
    DATABASE_URL: logins.event.url,
    EVENT_PORT: String(ports.event),
  });
  start("activity", "services/activity", "src/main.ts", {
    DATABASE_URL: logins.activity.url,
    ACTIVITY_PORT: String(ports.activity),
  });
  // 签上传地址不用连对象存储；这里不真的传文件，也不需要扫描
  start("file", "services/file", "src/main.ts", {
    DATABASE_URL: logins.file.url,
    FILE_PORT: String(ports.file),
    CLAMAV_HOST: "127.0.0.1",
    S3_ENDPOINT: "http://127.0.0.1:9",
    S3_BUCKET: "e2e",
    S3_ACCESS_KEY_ID: "e2e",
    S3_SECRET_ACCESS_KEY: secret(),
  });
  start("roster", "services/roster", "src/main.ts", {
    DATABASE_URL: logins.roster.url,
    ROSTER_PORT: String(ports.roster),
  });
  start("onboarding", "services/onboarding", "src/main.ts", {
    DATABASE_URL: logins.onboarding.url,
    ONBOARDING_PORT: String(ports.onboarding),
  });
  start("notify", "services/notify", "src/main.ts", {
    DATABASE_URL: logins.notify.url,
    NOTIFY_PORT: String(ports.notify),
  });
  start("signup", "services/signup", "src/main.ts", {
    DATABASE_URL: logins.signup.url,
    SIGNUP_PORT: String(ports.signup),
  });
  // 对象存储没配：邀请页照常，这里不传海报
  start("share", "services/share", "src/main.ts", { SHARE_PORT: String(ports.share) });
}

function startProfilesAndAgents(start) {
  // 解析器和对象存储给的是空地址：这里只验证接线和账号权限，不传文件
  start("material", "services/material", "src/main.ts", {
    DATABASE_URL: logins.material.url,
    MATERIAL_PORT: String(ports.material),
    MATERIAL_REDACTION_KEY: secret(),
    MATERIAL_PARSER_URL: "http://127.0.0.1:9",
    MATERIAL_PARSER_TOKEN: secret(),
    S3_ENDPOINT: "http://127.0.0.1:9",
    S3_BUCKET: "e2e",
    S3_ACCESS_KEY_ID: "e2e",
    S3_SECRET_ACCESS_KEY: secret(),
  });
  // 模型地址是空的：这里只验证接线和取数，不做找人
  start("profile", "services/profile", "src/main.ts", {
    DATABASE_URL: logins.profile.url,
    PROFILE_PORT: String(ports.profile),
  });
  start("match", "services/match", "src/main.ts", {
    DATABASE_URL: logins.match.url,
    MATCH_PORT: String(ports.match),
    DEEPSEEK_API_KEY: "e2e",
    DEEPSEEK_BASE_URL: "http://127.0.0.1:9",
  });
  // LibreChat 给的是空地址：这里只验证接线、账号权限和工具清单，不跑对话
  start("agent", "services/agent", "src/main.ts", {
    DATABASE_URL: logins.agent.url,
    AGENT_PORT: String(ports.agent),
    LIBRECHAT_URL: "http://127.0.0.1:9",
    LIBRECHAT_API_KEY: "e2e",
    LIBRECHAT_ECHO_AGENT_ID: "e2e",
    MCP_SERVICE_KEY: mcpKey,
  });
  start("assistant", "services/assistant", "src/main.ts", {
    DATABASE_URL: logins.assistant.url,
    ASSISTANT_PORT: String(ports.assistant),
  });
}

function startGatewayAndWorker(start) {
  start("gateway", "apps/gateway", "src/index.ts", {
    GATEWAY_PORT: String(ports.gateway),
    UPSTREAM_CORE: `http://127.0.0.1:${ports.core}`,
    UPSTREAM_CONTACT: `http://127.0.0.1:${ports.contact}`,
    UPSTREAM_MATERIAL: `http://127.0.0.1:${ports.material}`,
    UPSTREAM_MATCH: `http://127.0.0.1:${ports.match}`,
    UPSTREAM_AGENT: `http://127.0.0.1:${ports.agent}`,
    UPSTREAM_ASSISTANT: `http://127.0.0.1:${ports.assistant}`,
    UPSTREAM_ROSTER: `http://127.0.0.1:${ports.roster}`,
    UPSTREAM_ONBOARDING: `http://127.0.0.1:${ports.onboarding}`,
    UPSTREAM_NOTIFY: `http://127.0.0.1:${ports.notify}`,
    UPSTREAM_SIGNUP: `http://127.0.0.1:${ports.signup}`,
    UPSTREAM_SHARE: `http://127.0.0.1:${ports.share}`,
    UPSTREAM_PROFILE: `http://127.0.0.1:${ports.profile}`,
    UPSTREAM_IDENTITY: `http://127.0.0.1:${ports.identity}`,
    UPSTREAM_EVENT: `http://127.0.0.1:${ports.event}`,
    UPSTREAM_ACTIVITY: `http://127.0.0.1:${ports.activity}`,
  });
  start("worker", "apps/worker", "src/index.ts", {
    DATABASE_URL: databaseUrl,
    ...(split
      ? {
          OUTBOX_DATABASES: ["core", ...serviceNames]
            .map((name) => `${name}=${databaseOf(name)}`)
            .join(","),
        }
      : {}),
    EVENT_RELAY_ENABLED: "1",
  });
}

export function startServices(oidc, launch = startProcess) {
  const start = (name, directory, script, env) =>
    launch(name, directory, script, {
      ...shared,
      SERVICE_TOKEN: tokens[name === "core" ? "api" : name],
      ...env,
    });
  const contact = startAccounts(start, oidc);
  startActivities(start);
  startProfilesAndAgents(start);
  startGatewayAndWorker(start);
  return contact;
}

// 先直接问 core，免得启动期间网关刷一屏“上游不可用”
export async function waitForServices() {
  const order = [
    "core",
    "material",
    "match",
    "agent",
    "assistant",
    "profile",
    "onboarding",
    "signup",
    "notify",
    "share",
    "identity",
    "event",
    "activity",
    "file",
    "roster",
    "gateway",
    "contact",
  ];
  for (const name of order) {
    const label = name === "gateway" ? "网关就绪" : `${name} 就绪`;
    await until(label, async () => {
      const response = await requestUrl(`http://127.0.0.1:${ports[name]}/api/health`);
      return response.ok;
    });
  }
}
