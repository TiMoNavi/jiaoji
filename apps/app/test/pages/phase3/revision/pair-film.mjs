/** 仅录本机独立测试库里两个虚构账号的刷卡与交换，不录联系方式页。 */
import { join } from "node:path";
import { check } from "../../invitation-live-api.mjs";
import { outputFolder } from "../capture.mjs";
import { recordFlow } from "../movie.mjs";
import { swipe } from "./dual.mjs";
import { anotherCandidate } from "./pair-stage.mjs";
import { pairRoom, send } from "./event.mjs";
import { button, click, exclude, findUrl, fits, until, visit } from "./sandbox.mjs";

const cards = (page) => page.locator(".jd-summary:visible");
const start = async (page) => {
  await page.locator(".jd-yes:enabled").waitFor();
  const guide = button(page, "开始看");
  if (await guide.isVisible()) await guide.click();
};

export async function checkFrame(page, peers) {
  await fits(page);
  const content = await page.locator("body").innerText();
  exclude(content, ...peers.map((person) => person.contact));
  check(
    !/127\.0\.0\.1|localhost|https?:|@|\d{8}|[a-z]:\\/iu.test(content),
    "页面上有不宜公开的内容",
  );
  check(!(await page.locator("canvas, img[alt*=二维码]").count()), "请避开可能有二维码的区域");
}

async function pause(page, delay, peers) {
  await checkFrame(page, peers);
  await page.waitForTimeout(delay);
}

async function recordSender(page, hold, folder) {
  const card = cards(page).first();
  const name = await card.getAttribute("aria-label");
  check(name === "看乔岚的完整画像", "本场没有推荐已上传头像的成员");
  await hold(page, 1800);
  await page.screenshot({ path: join(folder, "390-custom.png") });
  await card.click();
  const detail = page.getByRole("dialog", { name: "乔岚的画像" });
  await detail.waitFor();
  await hold(page, 2300);
  await click(detail, "回到刷卡片");
  await hold(page, 1100);
  await swipe(page, 1);
  const pending = page.locator(".jr-pending");
  await pending.waitFor();
  await button(page, "看许遥的完整画像").waitFor({ timeout: 3200 });
  await hold(page, 1350);
  await page.screenshot({ path: join(folder, "390-delay.png") });
  await click(pending, "撤回");
  await button(page, "看乔岚的完整画像").waitFor();
  await hold(page, 1750);
  await swipe(page, 1);
  await pending.waitFor();
  await pending.waitFor({ state: "hidden" });
  check(!(await page.getByText("已撤回，乔岚不会收到").count()), "重发时仍显示上次撤回");
  await page.getByText("已告诉乔岚，TA 同意后会通知你", { exact: false }).first().waitFor();
}

async function recordReceiver(page, hold, folder) {
  await hold(page, 2200);
  await page.screenshot({ path: join(folder, "390-incoming.png") });
  await swipe(page, 1);
  const confirm = page.getByRole("dialog", { name: "你和林禾都想认识对方" });
  await confirm.waitFor();
  await hold(page, 2600);
  await page.screenshot({ path: join(folder, "390-confirm.png") });
  await click(confirm, "同意，交换联系方式");
  await page.getByText("你和林禾认识了", { exact: false }).first().waitFor();
  await hold(page, 2400);
}

async function verify(you, peer) {
  await until(
    () => send(you, "/api/contacts/inbox?peer_id=" + peer.id),
    (result) =>
      result.contacts.some(
        (item) =>
          item.user_id === peer.id &&
          item.channels.some((channel) => channel.value === peer.contact),
      ),
    "双向交换核验失败",
  );
}

export async function film(host, actor, other, directory) {
  const room = await pairRoom(host, actor, other);
  const extra = await anotherCandidate(room, host);
  const folder = await outputFolder(directory);
  const hold = (page, delay) => pause(page, delay, [actor, other, extra]);
  await actor.page.bringToFront();
  await visit(actor.page, findUrl(room.id));
  await actor.page.locator('.jd-photo img[src^="/api/avatars/"]').evaluate((img) => img.decode());
  await button(actor.page, "开始看").waitFor();
  const result = await recordFlow(actor.page, folder, "swipe", async ({ focus }) => {
    await hold(actor.page, 2800);
    await start(actor.page);
    await recordSender(actor.page, hold, folder);
    await visit(other.page, findUrl(room.id));
    await other.page.locator(".jd-inbound").waitFor();
    await start(other.page);
    await hold(other.page, 1150);
    await start(other.page);
    await focus(other.page);
    await recordReceiver(other.page, hold, folder);
  });
  await verify(actor, other);
  await verify(other, actor);
  console.info("手机录屏核对通过", result.file, result.seconds, result.frames);
}
