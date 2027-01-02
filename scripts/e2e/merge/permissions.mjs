import * as config from "../config.mjs";
import { step } from "../http.mjs";
import { startProcess } from "../processes.mjs";
import { verifyDatabase } from "./permissions-database.mjs";
import { isolatedLaunch, verifyMethods } from "./permissions-process.mjs";

// 只记本轮已通过校验且仍在运行的服务名，不保留进程参数或环境值。
const running = new Set();

export function launchWithIsolation(name, directory, script, env) {
  let valid = false;
  try {
    valid = isolatedLaunch(name, env, config);
  } catch {
    throw new Error("联调进程配置无法核验");
  }
  if (!valid) throw new Error("联调进程收到与职责不符的配置");
  const child = startProcess(name, directory, script, env);
  running.add(name);
  child.once("exit", () => running.delete(name));
  child.once("error", () => running.delete(name));
  return child;
}

async function verify(title, check) {
  try {
    if (await check()) return;
  } catch {
    // 库驱动、网络和响应解析的原始错误可能包含凭据、请求体或查询参数。
  }
  throw new Error(title);
}

export async function verifyIsolation(sqlOf) {
  const hosts = [...config.serviceNames, "api", "worker"];
  await verify("未核实本轮全部进程的配置", () => hosts.every((name) => running.has(name)));
  await verify("找人登录或联系方式与材料的数据库权限不符合预期", () =>
    verifyDatabase(sqlOf, config.logins.match),
  );
  await verify("找人读取申请计数或拒绝敏感内容的接口未通过", () => verifyMethods(fetch, config));
  step("找人进程与账号隔离，联系渠道、二维码、申请内容和材料原文均受保护");
}
