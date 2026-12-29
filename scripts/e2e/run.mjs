/**
 * 整套联调：真实的进程、真实的 Postgres 和 Redis，经网关走一遍注册、建活动、
 * 交换联系方式、注销删除。登录用 mock-oidc.mjs。
 *
 *   E2E_DATABASE_URL=postgres://…/jiaoji_e2e E2E_REDIS_URL=redis://…/9 node scripts/e2e/run.mjs
 *
 * 数据库和 Redis 库要是专门为联调建的空库：脚本会跑迁移、建账号、删数据。
 * E2E_SPLIT_DATABASES=1 时每个服务各用一个库（库名加后缀），验证服务之间没有暗中依赖同一个库。
 * E2E_KEEP=1 时跑完不退出，供前端接上来手动看（API_ORIGIN=http://127.0.0.1:14200）。
 */
import { startMockOidc } from "./mock-oidc.mjs";
import { client, gateway, origin, ports } from "./config.mjs";
import { withDatabases } from "./database.mjs";
import { stopAll } from "./processes.mjs";
import { restartable } from "./restart.mjs";
import { verifyExpiry } from "./retention.mjs";
import { startServices, waitForServices } from "./services.mjs";
import { outage, scenario } from "./scenario.mjs";

function interrupt(signal) {
  process.exit(signal === "SIGINT" ? 130 : 143);
}

function keepRunning() {
  process.off("SIGINT", interrupt);
  process.off("SIGTERM", interrupt);
  console.info(`进程保持运行：网关 ${gateway}。Ctrl+C 结束`);
  return new Promise((resolve) => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
}

async function verifyMerge(sqlOf) {
  const { verifyRegistrationRace } = await import("./merge/registration.mjs");
  const { verifyIsolation } = await import("./merge/permissions.mjs");
  await verifyIsolation(sqlOf);
  await verifyRegistrationRace(sqlOf);
}

async function main(sqlOf) {
  const oidc = await startMockOidc({
    port: ports.oidc,
    clientId: client.id,
    redirectUri: `${origin}/api/auth/callback`,
  });
  try {
    const workers = restartable(
      process.env.E2E_MERGE === "1"
        ? (await import("./merge/permissions.mjs")).launchWithIsolation
        : undefined,
    );
    startServices(oidc, workers.launch);
    await waitForServices();
    const expiry =
      process.env.E2E_RETENTION === "1"
        ? (host, id, room) => verifyExpiry(sqlOf, host, id, room, workers.restart)
        : undefined;
    if (process.env.E2E_MERGE === "1") await verifyMerge(sqlOf);
    const people = await scenario(sqlOf, expiry);
    if (process.env.E2E_INVITATIONS === "1") {
      await import("../../apps/app/test/pages/invitation-live.mjs");
      if (process.exitCode) throw new Error("浏览器邀请流程未通过");
    }
    if (process.env.E2E_STOP3 === "1") {
      const { runRevision } = await import("../../apps/app/test/pages/phase3/revision/run.mjs");
      await runRevision();
    }
    // 保持运行时要留着联系方式服务给人看，不做停机检查
    if (process.env.E2E_KEEP !== "1") await outage(workers.current("contact"), people);
    console.info("联调通过");
    if (process.env.E2E_KEEP === "1") await keepRunning();
  } finally {
    stopAll();
    oidc.close();
  }
}

// 在启动阶段被中断时，也只清理本轮创建的子进程。
process.once("SIGINT", interrupt);
process.once("SIGTERM", interrupt);
process.once("exit", stopAll);
await withDatabases(main);
