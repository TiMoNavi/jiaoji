import { notify } from "./alerts.mjs";
import { exclusive, integer, repeat, requireThat, writeState } from "./local.mjs";
import { activeRouter, address, probe, routes, serve, validRelease } from "./proxy.mjs";

function ready(router, candidate) {
  return probe(address(candidate.port) + router.path);
}

function routed(router, candidate) {
  return probe(address(router.port) + router.path, candidate.version);
}

async function change(home, command, router, before, candidate) {
  requireThat(candidate, "没有可退回的版本，请先核对发布记录。");
  requireThat(
    candidate.port !== router.port &&
      candidate.port !== before.current?.port &&
      candidate.version !== before.current?.version,
    "新旧版本名和三个本机端口必须不同。",
  );
  requireThat(await ready(router, candidate), "候选版本未通过健康检查，已保留原入口。");
  const after = { current: candidate, previous: command === "publish" ? before.current : null };
  await writeState(home, "routes.json", after);
  if (!(await routed(router, candidate))) {
    await writeState(home, "routes.json", before);
    requireThat(
      !before.current || (await routed(router, before.current)),
      "新旧版本均未通过健康检查，已恢复原入口配置，请检查本机进程。",
    );
    requireThat(false, "入口复查失败，已恢复原配置，请检查候选版本。");
  }
  console.info(JSON.stringify({ command, ...after, verified: true }));
}

export async function switchRelease(home, command, version, port) {
  return exclusive(home, "switch", async () => {
    const router = await activeRouter(home);
    const before = await routes(home);
    const candidate =
      command === "publish"
        ? validRelease({ version, port: integer(port, 65535) })
        : before.previous;
    await change(home, command, router, before, candidate);
  });
}

export async function status(home) {
  const router = await activeRouter(home);
  const state = await routes(home);
  const healthy = !!state.current && (await routed(router, state.current));
  console.info(JSON.stringify({ port: router.port, ...state, healthy, ...router.readings }));
  if (!healthy) process.exitCode = 1;
}

// 只切换后续请求。不能重放已经发出的报名、签到、上传等操作。
export async function runRouter(home, port) {
  await serve(home, port);
  let failing;
  let consecutive = 0;
  return repeat(5, async () => {
    const router = await activeRouter(home);
    const { current, previous } = await routes(home);
    if (!current || !previous || (await ready(router, current))) {
      consecutive = 0;
      return;
    }
    if (failing !== current.version) consecutive = 0;
    failing = current.version;
    consecutive++;
    if (consecutive !== 3) return;
    consecutive = 0;
    await notify(home, "service", { probe: 0 }).catch(() =>
      console.error("提醒写入失败，请检查磁盘。继续尝试退回上一版。"),
    );
    await exclusive(home, "switch", async () => {
      const before = await routes(home);
      if (before.current?.version !== failing || (await ready(router, before.current))) return;
      await change(home, "fallback", router, before, before.previous);
    });
  });
}
