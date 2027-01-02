import { serviceAddresses } from "../service-hosts.mjs";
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
    JIAOJI_WINDOW_ALLOWLIST: process.env.E2E_WINDOW_ALLOWLIST ?? "",
  });
  // 签上传地址不用连对象存储；这里不真的传文件，也不需要扫描
  start("file", "services/file", "src/main.ts", {
    DATABASE_URL: logins.file.url,
    FILE_PORT: String(ports.file),
    CLAMAV_HOST: "127.0.0.1",
    MATERIAL_REDACTION_KEY: secret(),
    MATERIAL_PARSER_URL: "http://127.0.0.1:9",
    MATERIAL_PARSER_TOKEN: secret(),
    S3_ENDPOINT: "http://127.0.0.1:9",
    S3_BUCKET: "e2e",
    S3_ACCESS_KEY_ID: "e2e",
    S3_SECRET_ACCESS_KEY: secret(),
  });
}

function startProfilesAndAgents(start) {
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
}

function startGatewayAndWorker(start) {
  start("api", "apps/api", "src/index.ts", { GATEWAY_PORT: String(ports.gateway) });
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
      ...serviceAddresses(name, ports),
      SERVICE_TOKEN: tokens[name],
      ...env,
    });
  const contact = startAccounts(start, oidc);
  startActivities(start);
  startProfilesAndAgents(start);
  startGatewayAndWorker(start);
  return contact;
}

export async function waitForServices() {
  const order = [...serviceNames, "gateway"];
  for (const name of order) {
    const label = name === "gateway" ? "网关就绪" : `${name} 就绪`;
    await until(label, async () => {
      const response = await requestUrl(`http://127.0.0.1:${ports[name]}/api/health`);
      return response.ok;
    });
  }
}
