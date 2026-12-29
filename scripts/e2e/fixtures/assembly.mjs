// 只核对装配。用记录函数替代真正的子进程启动，不读本机配置，不连接数据库。
import { ok, equal } from "node:assert/strict";
import { databaseOf, ports, serviceNames, split, tokens, logins } from "../config.mjs";
import { startServices } from "../services.mjs";

const launches = new Map();
function record(name, directory, script, env) {
  ok(!launches.has(name));
  launches.set(name, { directory, script, env });
  return name;
}

equal(startServices({ issuer: "test" }, record), "contact");
equal(launches.size, 9);
ok(serviceNames.includes("match"), "本场需要和推荐记录必须使用推荐自己的数据库");
const match = launches.get("match").env;
equal(match.AUTH_PUBLIC_ORIGIN, launches.get("api").env.AUTH_PUBLIC_ORIGIN);
ok(match.CONTACT_SERVICE_URL === "http://127.0.0.1:" + ports.contact);
equal(ports.event, 24116);
equal(ports.identity, 24113);
if (process.argv.includes("move")) {
  equal(ports.agent, 19406);
  equal(ports.file, 19411);
  equal(ports.gateway, 19600);
  equal(ports.oidc, 19800);
}
equal(split, process.argv[2] === "split");

for (const [name, { directory, script, env }] of launches) {
  const app = ["api", "worker"].includes(name);
  equal(directory, app ? "apps/" + name : "services/" + name);
  equal(script, app ? "src/index.ts" : "src/main.ts");
  const portName = name === "api" ? "gateway" : name;
  if (name !== "worker") equal(env[portName.toUpperCase() + "_PORT"], String(ports[portName]));
  ok(env.SERVICE_TOKEN === tokens[name]);
  ok(!env.ONBOARDING_SERVICE_URL && !env.NOTIFY_SERVICE_URL);
  equal(env.EVENT_CONSUMERS_ENABLED, "1");
  if (name !== "contact") ok(!env.CONTACT_ENCRYPTION_KEY);
  if (name !== "file") ok(!env.MATERIAL_REDACTION_KEY);
  if (name !== "agent") ok(!env.TOOL_SERVICE_URLS);
  if (name === "agent") equal(env.TOOL_SERVICE_URLS.split(",").length, 4);
  if (name === "api") ok(!env.DATABASE_URL);
  if (serviceNames.includes(name)) {
    const db = new URL(env.DATABASE_URL);
    equal(
      logins[name].role,
      "jiaoji_" + name + (["agent", "file", "identity", "event"].includes(name) ? "_host" : ""),
    );
    equal(db.pathname, split ? "/test_e2e_" + name : "/test_e2e");
    equal(db.username, "jiaoji_" + name + "_e2e");
    ok(db.password.length > 0);
  }
}
const gateway = launches.get("api").env;
equal(gateway.IDENTITY_SERVICE_URL, "http://127.0.0.1:24113");
equal(gateway.EVENT_SERVICE_URL, "http://127.0.0.1:24116");
const worker = launches.get("worker").env;
const relayUrls = ["core", ...serviceNames].map((name) => name + "=" + databaseOf(name)).join(",");
ok(split ? worker.OUTBOX_DATABASES === relayUrls : !worker.OUTBOX_DATABASES);

equal(databaseOf("activity"), databaseOf("event"));
equal(databaseOf("notify"), databaseOf("event"));
equal(databaseOf("onboarding"), databaseOf("identity"));
equal(databaseOf("assistant"), databaseOf("agent"));
equal(databaseOf("material"), databaseOf("file"));
