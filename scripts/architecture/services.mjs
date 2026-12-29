import { readFileSync } from "node:fs";
import { tsImport } from "tsx/esm/api";
import {
  SERVICE_HOSTS,
  SERVICE_PORTS,
  HOST_TARGETS,
  TOOL_HOSTS,
  moduleHost,
} from "../service-hosts.mjs";
import { sources } from "./scan.mjs";
import { inspect, modules } from "./inspect-services.mjs";
import { cycles, directions, graphStats } from "./service-graph.mjs";
const { SERVICE_CALLS } = await tsImport(
  "../../packages/service-kit/src/callers.ts",
  import.meta.url,
);

const read = (file) => readFileSync(file, "utf8").replaceAll("\r", "");
const names = [...SERVICE_HOSTS, "api"];
const sorted = (items) => [...new Set(items)].sort().join(",");
const group = (name) => (name === "gateway" || name === "api" ? "api" : moduleHost(name));
export function hostEdges(calls) {
  const edges = new Set();
  for (const [host, logical] of Object.entries(calls)) {
    for (const name of logical) {
      const targets = name === "tools" ? TOOL_HOSTS : [modules.includes(name) ? group(name) : name];
      for (const target of targets) edges.add(host + ":" + target);
    }
  }
  return [...edges].map((item) => item.split(":"));
}

function section(yaml, host) {
  const block = yaml.split("\n  " + host + ":\n")[1] ?? "";
  return block.split(/^ {2}[\w-]+:/m)[0];
}
function checkContainers(compose, errors) {
  for (const name of [...names, "worker"]) {
    const config = section(compose, name);
    if (/^ {6}<<:|^ {4}env_file:/m.test(config)) errors.push(name + " 必须逐项声明环境变量");
    if (name === "worker" && /^ {6}DB_PASSWORD_/m.test(config))
      errors.push("任务进程不能继承业务登录凭据");
  }
  for (const host of names) {
    const block = section(compose, host);
    const urls = Array.from(block.matchAll(/^ {6}(\w+)_SERVICE_URL: (.*)$/gm), (m) => [
      m[1].toLowerCase(),
      m[2],
    ]);
    if (!block || sorted(urls.map(([key]) => key)) !== sorted(HOST_TARGETS[host]))
      errors.push(host + " 的容器地址与目标清单不符");
    for (const [key, url] of urls)
      if (url !== "http://" + key + ":" + SERVICE_PORTS[key])
        errors.push(host + " 的目标地址不是 " + key);
    const tools = block.match(/^ {6}TOOL_SERVICE_URLS: (.+)$/m)?.[1] ?? "";
    const expected =
      host === "agent"
        ? TOOL_HOSTS.map((n) => "http://" + n + ":" + SERVICE_PORTS[n]).join(",")
        : "";
    if (tools !== expected) errors.push(host + " 的工具提供方不符");
    if (host === "api" && /DATABASE_URL|DB_PASSWORD/.test(block)) errors.push("入口获得数据库配置");
    if (host !== "contact" && block.includes("CONTACT_ENCRYPTION_KEY"))
      errors.push(host + " 不应获得联系方式密钥");
    if (
      host === "match" &&
      /MATERIAL_REDACTION_KEY|DB_PASSWORD_CONTACT|APP_CONTACT_DATABASE_URL/.test(block)
    )
      errors.push("找人获得联系数据配置");
  }
  for (const m of modules.filter((name) => group(name) !== name))
    if (section(compose, m)) errors.push(m + " 仍单独部署");
}

function collect(records, errors) {
  const calls = Object.fromEntries(names.map((n) => [n, new Set()]));
  const uses = [];
  for (const [file, source] of records) {
    const info = inspect(file, source);
    const host = group(info.name);
    for (const issue of info.errors) errors.push(file + " " + issue);
    for (const dep of info.uses) uses.push([info.name, dep]);
    for (const dep of info.calls) calls[host].add(dep);
    for (const url of info.urls) {
      if (!HOST_TARGETS[host].includes(url)) errors.push(file + " 不允许访问 " + url);
    }
    if (info.tools && host !== "agent") errors.push(file + " 不允许访问工具服务地址");
  }
  for (const cycle of cycles(uses)) errors.push("模块相互依赖 " + cycle.join(" → "));
  return calls;
}

export function checkServices(records, compose, registered = SERVICE_CALLS) {
  const errors = [];
  const calls = collect(records, errors);
  for (const [host, targets] of Object.entries(calls)) {
    if (sorted(targets) !== sorted(registered[host]))
      errors.push(host + " 实际调用 " + sorted(targets) + "，登记 " + sorted(registered[host]));
  }
  const edges = hostEdges(calls);
  errors.push(...directions(names, edges), ...directions(names, hostEdges(registered)));
  if (compose) checkContainers(compose, errors);
  const business = edges.filter(([host]) => host !== "api");
  return { errors: [...new Set(errors)], stats: graphStats(SERVICE_HOSTS, business) };
}

export function serviceReport() {
  const files = [
    "apps/api/src",
    "apps/gateway/src",
    ...modules.map((m) => "services/" + m + "/src"),
  ].flatMap((folder) => [...sources(folder)]);
  return checkServices(
    files.map((file) => [file, read(file)]),
    read("infra/compose.yaml"),
  );
}
