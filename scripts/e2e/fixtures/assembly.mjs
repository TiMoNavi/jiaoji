// 只核对装配。用记录函数替代真正的子进程启动，不读本机配置，不连接数据库。
import { ok, equal } from "node:assert/strict";
import { databaseOf, ports, serviceNames, split, tokens } from "../config.mjs";
import { startServices } from "../services.mjs";

const launches = new Map();
function record(name, directory, script, env) {
  ok(!launches.has(name));
  launches.set(name, { directory, script, env });
  return name;
}

equal(startServices({ issuer: "test" }, record), "contact");
equal(launches.size, 18);
ok(serviceNames.includes("match"), "本场需要和推荐记录必须使用推荐自己的数据库");
const match = launches.get("match").env;
equal(match.AUTH_PUBLIC_ORIGIN, launches.get("core").env.AUTH_PUBLIC_ORIGIN);
ok(match.CONTACT_SERVICE_URL === "http://127.0.0.1:" + ports.contact);
equal(ports.notify, 24116);
equal(ports.onboarding, 24113);
if (process.argv.includes("move")) {
  equal(ports.core, 19400);
  equal(ports.activity, 19410);
  equal(ports.gateway, 19600);
  equal(ports.oidc, 19800);
}
equal(split, process.argv[2] === "split");

for (const [name, { directory, script, env }] of launches) {
  const app = ["core", "gateway", "worker"].includes(name);
  equal(directory, app ? "apps/" + (name === "core" ? "api" : name) : "services/" + name);
  equal(script, app ? "src/index.ts" : "src/main.ts");
  const portKey = name === "core" ? "API_PORT" : name.toUpperCase() + "_PORT";
  if (name !== "worker") equal(env[portKey], String(ports[name]));
  ok(env.SERVICE_TOKEN === tokens[name === "core" ? "api" : name]);
  equal(env.ONBOARDING_SERVICE_URL, "http://127.0.0.1:24113");
  equal(env.EVENT_CONSUMERS_ENABLED, "1");
  equal(env.NOTIFY_SERVICE_URL, "http://127.0.0.1:24116");
  if (serviceNames.includes(name)) {
    const db = new URL(env.DATABASE_URL);
    equal(db.pathname, split ? "/test_e2e_" + name : "/test_e2e");
    equal(db.username, "jiaoji_" + name + "_e2e");
    ok(db.password.length > 0);
  }
}
const gateway = launches.get("gateway").env;
equal(gateway.UPSTREAM_ONBOARDING, "http://127.0.0.1:24113");
equal(gateway.UPSTREAM_NOTIFY, "http://127.0.0.1:24116");
const worker = launches.get("worker").env;
const relayUrls = ["core", ...serviceNames].map((name) => name + "=" + databaseOf(name)).join(",");
ok(split ? worker.OUTBOX_DATABASES === relayUrls : !worker.OUTBOX_DATABASES);
