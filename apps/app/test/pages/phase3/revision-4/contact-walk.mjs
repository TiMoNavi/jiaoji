/** 本机 E2E_KEEP 网关和模拟登录。唯一拦截为申请模型，回放核验过的同一对虚构人物。 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { LiveFailure } from "../../invitation-live-api.mjs";
import { outputFolder, viewports } from "../capture.mjs";
import {
  approvedDraft,
  fillNeeds,
  freshPages,
  startRoom,
  withContactPair,
} from "./contact-pair.mjs";
import { account } from "../revision/sandbox.mjs";
import { camera } from "./contact-proof.mjs";
import { beforeNeed, visitorViews } from "./contact-requests.mjs";
import { addExamples, verifyAudiences } from "./contact-settings.mjs";
import { exchange } from "./contact-exchange.mjs";

async function scopeChanges(actor, peer, width, hold) {
  // 主办人也是本场成员。另用从未加入的虚构账号核对同场限制。
  const visitor = await account(actor.page.context().browser(), width, "场外读者");
  try {
    await verifyAudiences(actor, peer, visitor, hold);
  } finally {
    await visitor.context.close();
  }
}

async function walkthrough(host, actor, peer, folder, draft) {
  const { width } = actor.page.viewportSize();
  const record = width === 390;
  const hold = camera(folder, [actor, peer], record);
  const progress = (text) => console.info("联系栏", width, text);
  progress("旧客户端私有保存、新上传默认好友可见");
  await addExamples(actor, false, hold);
  await addExamples(peer, true, hold);
  await freshPages(actor, peer);
  progress("未登录、登录回原主页、不同场");
  await visitorViews(actor, peer, hold);
  await freshPages(actor, peer);
  const event = await startRoom(host, actor, peer);
  progress("还没填需要，先手写、补充、对方跳过、本人撤回");
  await beforeNeed(actor, peer, event, hold);
  await freshPages(actor, peer);
  await fillNeeds(event, actor, peer);
  const scene = { actor, peer, event, hold, folder, draft, record };
  progress("主页从锁到申请、同意、解锁和解除");
  const home = await exchange(scene);
  progress("好友、同场与只有本人可见逐项切换");
  await scopeChanges(actor, peer, width, hold);
  await freshPages(actor, peer);
  progress("活动完整画像申请、同意、由另一方解除");
  // 上一场撤回后已用完唯一重发机会。让同一对人正常参加下一场活动。
  const second = await startRoom(host, actor, peer);
  await fillNeeds(second, actor, peer);
  const eventHold = (page, _delay, name) => hold(page, 0, name ? "event-" + name : undefined);
  const detail = await exchange({
    ...scene,
    event: second,
    surface: second,
    hold: eventHold,
    record: false,
  });
  const data = JSON.stringify({ width, home, detail }, null, 2);
  await writeFile(join(folder, "contact-measurements-" + width + ".json"), data + "\n");
  progress("已核对个人主页、活动完整画像、两端授权与几何位置");
}

try {
  const folder = await outputFolder(process.argv[2]);
  const draft = await approvedDraft(process.argv[3]);
  for (const viewport of viewports)
    await withContactPair(viewport, (host, actor, peer) =>
      walkthrough(host, actor, peer, folder, draft),
    );
} catch (error) {
  // 浏览器错误和响应正文可能含登录回跳或临时凭据，只打印检查名及位置。
  const locations = error.stack?.match(
    /(?:contact-[a-z]+|draft-probe|pair-film|application|sandbox|movie|capture)\.mjs:\d+:\d+/g,
  );
  const safe =
    error instanceof LiveFailure
      ? error.message
      : error.message?.match(/应返回 \d+，收到 (?:\d+|无状态)/u)?.[0];
  const kind =
    error instanceof LiveFailure
      ? "LiveFailure"
      : ["TimeoutError", "TypeError", "AssertionError", "AbortError"].includes(error.name)
        ? error.name
        : "Error";
  console.error("联系栏走查中断", kind, safe ?? "", locations?.slice(0, 4).join(" ") ?? "");
  process.exitCode = 1;
}
