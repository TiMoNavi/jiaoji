/** 需要脚本刚创建的本机一次性测试库。由 scripts/e2e/run.mjs 在服务关闭前调用。 */
import { chromium } from "playwright";
import { checkOrigins } from "../../invitation-live-api.mjs";
import { account, portrait } from "./sandbox.mjs";
import { journey } from "./journey.mjs";
import { acceptInDrawer, dual } from "./dual.mjs";

function failureLabel(error) {
  if (error?.name === "LiveFailure") return error.message;
  // 只截取已知的状态格式。浏览器原始错误中可能有登录链接和刚输入的内容。
  const status = error?.message?.match(/应返回 \d{3}，收到 (?:\d{3}|无状态)|请求未完成/u)?.[0];
  return status ?? error?.name;
}

async function walkthrough(browser, width) {
  let step = "注册并恢复本人的草稿";
  const progress = (message) => {
    step = message;
    console.info("走查", width, step);
  };
  const errors = [];
  try {
    progress(step);
    const host = await account(browser, width, "巷口主办");
    const person = await account(browser, width, "林禾", true);
    const helper = await account(browser, width, "乔岚");
    await portrait(browser, helper);
    for (const actor of [person, helper]) actor.page.on("pageerror", () => errors.push("页面异常"));
    const marker = await journey(person, host, progress);
    await dual(host, person, helper, marker, progress);
    progress("另一对账号右滑发送，在消息查看原申请，点一次同意，双方各自查看并复制");
    const guest = await account(browser, width, "黎川");
    guest.page.on("pageerror", () => errors.push("页面异常"));
    await acceptInDrawer(host, person, guest);
    if (errors.length) throw new Error("页面异常");
    console.info(
      "通过",
      width,
      "注册、两场填报、画像复用、申请取消、手写、补充、暂放、撤回、刷卡与消息同意、双方复制",
    );
  } catch (error) {
    const safe = failureLabel(error);
    const trace = error.stack?.split("\n").filter((row) => /revision[\\/].+\.mjs:\d+/.test(row));
    const file = trace?.find((row) => !row.includes("sandbox.mjs")) ?? trace?.[0];
    const where = file?.match(/([a-z-]+\.mjs:\d+:\d+)/)?.[1] ?? "";
    throw new Error(["修订走查未通过", width, step, safe, where].join(" "));
  } finally {
    await Promise.all(browser.contexts().map((c) => c.close()));
  }
}

export async function runRevision(widths = [390, 1440]) {
  checkOrigins();
  const browser = await chromium.launch({
    headless: true,
    channel: "chrome",
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"],
  });
  try {
    for (const width of widths) await walkthrough(browser, width);
  } finally {
    await browser.close();
  }
}
