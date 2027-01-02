import { randomUUID } from "node:crypto";
import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { readState, repeat, requireThat, writeState } from "./local.mjs";

const advice = {
  service: "服务不可用，请按探针序号检查服务和入口。",
  errors: "近一分钟错误率过高，请查服务日志，必要时退回上一版。",
  disk: "可用空间不足或无法读取，请核对磁盘和目录。",
  backup: "备份失败、超时或缺失，请检查备份进程、私有桶和数据库。",
};

export async function notify(home, type, numbers = {}) {
  const inbox = join(home, "inbox");
  const id = randomUUID();
  const at = new Date().toISOString();
  try {
    await mkdir(inbox, { recursive: true, mode: 0o700 });
    await writeState(inbox, id + ".json", { type, at, numbers });
  } catch (error) {
    console.error(JSON.stringify({ id, type, sent: false, message: advice[type], numbers }));
    throw error;
  }
  console.warn(JSON.stringify({ id, type, sent: true, message: advice[type], numbers }));
}

function safeAlert(record) {
  const { type, at, numbers } = record;
  const allowed = ["probe", "failed", "requests", "percent", "disk", "freeMB", "minimumMB"];
  requireThat(
    Object.hasOwn(advice, type) &&
      new Date(at).toISOString() === at &&
      Object.entries(numbers).every(
        ([key, value]) => allowed.includes(key) && Number.isFinite(value),
      ),
    "无法核对提醒记录，请检查本机收件目录。",
  );
  return { type, message: advice[type], at, numbers };
}

// 提醒与签收分开写，监控命令退出后也能由另一个终端核查收到的编号。
export async function alerts(home, interval) {
  const inbox = join(home, "inbox");
  const receipts = join(home, "receipts");
  for (const folder of [inbox, receipts]) await mkdir(folder, { recursive: true, mode: 0o700 });
  return repeat(interval, async () => {
    const received = new Set(await readdir(receipts));
    for (const file of await readdir(inbox)) {
      if (!/^[a-f0-9-]{36}\.json$/.test(file)) continue;
      if (received.has(file) && interval) continue;
      const alert = safeAlert(await readState(inbox, file));
      if (!received.has(file))
        await writeState(receipts, file, { receivedAt: new Date().toISOString() });
      const { receivedAt } = await readState(receipts, file);
      requireThat(
        new Date(receivedAt).toISOString() === receivedAt,
        "签收时间异常，请检查签收目录。",
      );
      console.info(JSON.stringify({ id: file.slice(0, -5), received: true, receivedAt, ...alert }));
    }
  });
}
