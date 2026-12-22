import { chromium } from "playwright";
import fs from "node:fs";
const out = "artifacts/e2e/2026-12-20";
fs.mkdirSync(out, { recursive: true });
const incoming = {
  id: "request-demo",
  requesterName: "林晓",
  message: "你好 Berry，看到你做过用户访谈，想请教你平时怎么验证一个想法？",
  status: "pending",
  createdAt: "2026-12-20T00:00:00Z",
  profile: {
    name: "林晓",
    role: "产品经理 / 在校生",
    tags: ["用户访谈", "社区运营"],
    opening: "喜欢把真实需求变成简单好用的产品。",
    story: { title: "周末原型夜", text: "白天跑用户需求，晚上一起做出能用的原型。" },
    offers: ["帮你设计用户访谈提纲", "一小时把使用流程画清楚"],
    seeking: "愿意一起验证想法的人",
    life: "喜欢骑行和打球。",
  },
  avatar_url: null,
  profile_url: "/p/linxiao",
};
const inbox = { incoming: [incoming], outgoing: [], contacts: [] };
const account = {
  id: "demo-user",
  handle: "berry",
  display_name: "Berry",
  age_band: "adult",
  status: "active",
};
async function mock(page) {
  let accepted = false;
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    let body = {};
    let status = 200;
    if (u.pathname.endsWith("/account/me")) body = account;
    else if (u.pathname.endsWith("/events")) body = { organized: [], joined: [] };
    else if (u.pathname.endsWith("/me"))
      body = { avatar_version: null, profile_published_at: null };
    else if (u.pathname.endsWith("/me/profile/draft")) body = { checklist: { done: 0, total: 1 } };
    else if (u.pathname.endsWith("/contacts/requests") && route.request().method() === "POST") {
      status = 201;
      body = { id: "outgoing-demo", target_id: "zhouyan", status: "pending", already_sent: false };
    } else if (u.pathname.includes("/contacts/requests/") && route.request().method() === "PATCH") {
      accepted = true;
      body = { id: incoming.id, status: "accepted" };
    } else if (u.pathname.endsWith("/contacts/inbox"))
      body = accepted
        ? {
            incoming: [{ ...incoming, status: "accepted" }],
            outgoing: [],
            contacts: [
              {
                grant_id: incoming.id,
                user_id: "lin",
                name: "林晓",
                channels: [{ kind: "wechat_id", label: "工作微信", value: "linxiao_demo" }],
              },
            ],
          }
        : inbox;
    else if (u.pathname.includes("/avatars/")) {
      await route.fulfill({ status: 404 });
      return;
    } else body = {};
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
}
for (const width of [390, 1440]) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width, height: 1200 } });
  await mock(page);
  await page.goto("http://localhost:3210/inbox");
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/01-inbox-pending-${width}.png`, fullPage: true });
  await page.getByRole("button", { name: /查看用户画像/ }).click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${out}/02-inbox-profile-${width}.png`, fullPage: true });
  await page.getByRole("button", { name: "返回" }).click();
  await page.getByRole("button", { name: /同意并交换联系方式/ }).click();
  await page.waitForTimeout(500);
  await page.getByText("已连接", { exact: true }).first().waitFor({ state: "visible" });
  await page.screenshot({ path: `${out}/03-inbox-accepted-${width}.png`, fullPage: true });
  await browser.close();
}
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
await mock(page);
await page.goto("http://localhost:3210/dev/people");
await page.getByRole("button", { name: "我想认识第 2 位 周衍" }).click();
await page.waitForTimeout(250);
await page.screenshot({ path: `${out}/04-send-request-review-390.png`, fullPage: true });
await page.getByRole("button", { name: "检查留言并继续" }).click();
await page.waitForTimeout(100);
await page.screenshot({ path: `${out}/05-send-request-confirm-390.png`, fullPage: true });
await page.getByRole("button", { name: "确认发送" }).click();
await page.waitForTimeout(250);
await page.screenshot({ path: `${out}/06-send-request-sent-390.png`, fullPage: true });
await page.getByText("介绍请求已发送。", { exact: false }).waitFor({ state: "visible" });
console.info(
  "send state",
  (await page.getByText("介绍请求已发送。", { exact: false }).count()) > 0,
);
await browser.close();
console.info(out);
