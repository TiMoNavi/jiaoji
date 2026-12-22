import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
const out = "artifacts/e2e/2026-12-20-v2";
const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:3000";
fs.mkdirSync(out, { recursive: true });
const id = "00000000-0000-4000-8000-0000000000a2";
const fact1 = "00000000-0000-4000-8000-000000000101",
  fact2 = "00000000-0000-4000-8000-000000000102",
  fact3 = "00000000-0000-4000-8000-000000000103";
const pageData = {
  schemaVersion: 2,
  owner: { handle: "zhouyan", displayName: "周衍" },
  scope: "global",
  lens: "anyone",
  layout: {
    template: "manual",
    theme: { name: "default", accent: "#6847e8", cover: "gradient" },
    blocks: [
      {
        id: "00000000-0000-4000-8000-000000000201",
        type: "cover",
        factIds: [fact1],
        props: { style: "gradient" },
      },
      {
        id: "00000000-0000-4000-8000-000000000202",
        type: "offers",
        title: "我可以帮上忙",
        factIds: [fact2],
        props: {},
      },
      {
        id: "00000000-0000-4000-8000-000000000203",
        type: "about",
        title: "关于我",
        factIds: [fact3],
        props: {},
      },
    ],
  },
  facts: [
    {
      id: fact1,
      role: "identity",
      block: "cover",
      text: "把算法落地到真实场景的计算机视觉工程师",
      data: {
        greeting: "你好，我是周衍",
        headline: "把算法落地到真实场景的计算机视觉工程师",
        intro: "关注视觉算法与产品体验，喜欢把抽象问题做成真正可用的工具。",
      },
      audience: "public",
      aiUse: ["build", "match_rank", "match_cite"],
      eventId: null,
      source: { kind: "user_edit" },
      status: "confirmed",
      rev: 1,
    },
    {
      id: fact2,
      role: "offer",
      block: "offers",
      text: "一起梳理视觉算法的技术方案",
      data: {
        title: "一起梳理视觉算法的技术方案",
        description: "从数据、模型到部署，一起找到能验证的第一步。",
        backedBy: [],
      },
      audience: "public",
      aiUse: ["build", "match_rank", "match_cite"],
      eventId: null,
      source: { kind: "user_edit" },
      status: "confirmed",
      rev: 1,
    },
    {
      id: fact3,
      role: "interest",
      block: "about",
      text: "关注视觉算法与产品体验，喜欢把抽象问题做成真正可用的工具。",
      data: {
        kind: "bio",
        text: "关注视觉算法与产品体验，喜欢把抽象问题做成真正可用的工具。",
      },
      audience: "public",
      aiUse: ["build", "match_rank", "match_cite"],
      eventId: null,
      source: { kind: "user_edit" },
      status: "confirmed",
      rev: 1,
    },
  ],
  meta: { publishedNo: 1, updatedAt: "2026-12-20T12:00:00.000Z", view: "anyone" },
};
const myPageData = {
  ...pageData,
  owner: { handle: "berry", displayName: "Berry" },
  facts: pageData.facts.map((f) =>
    f.id === fact1
      ? {
          ...f,
          text: "把用户洞察变成清晰产品的产品经理",
          data: {
            ...f.data,
            greeting: "你好，我是 Berry",
            intro: "把用户洞察变成清晰产品的产品经理，喜欢用访谈找到真正的问题。",
            headline: "把用户洞察变成清晰产品的产品经理",
          },
        }
      : f.id === fact3
        ? {
            ...f,
            text: "把用户洞察变成清晰产品的产品经理，喜欢用访谈找到真正的问题。",
            data: {
              kind: "bio",
              text: "把用户洞察变成清晰产品的产品经理，喜欢用访谈找到真正的问题。",
            },
          }
        : f,
  ),
};
const incoming = {
  id: "request-demo",
  requesterName: "林晓",
  requesterHandle: "linxiao",
  message: "你好 Berry，看到你做过用户访谈，想请教你平时怎么验证一个想法？",
  status: "pending",
  createdAt: "2026-12-20T09:30:00Z",
  avatar_url: null,
  profile_url: "/p/linxiao",
};
const introSent = { id: "outgoing-demo", target_id: id, status: "pending", already_sent: false };
async function setup(page) {
  let accepted = false,
    sent = false;
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url()),
      path = u.pathname;
    let body = {};
    let status = 200;
    if (path.endsWith("/account/me"))
      body = {
        id: "demo-user",
        handle: "berry",
        display_name: "Berry",
        age_band: "adult",
        status: "active",
      };
    else if (path.endsWith("/account/consents"))
      body = {
        consents: [{ purpose: "match", revokedAt: null }],
        policy_versions: { match: "v1" },
      };
    else if (path.endsWith("/events"))
      body = {
        organized: [],
        joined: [
          {
            id,
            code: "DEMO26",
            title: "周末创客松",
            state: "active",
            status: "published",
            role: "member",
            starts_at: "2030-08-15T10:00:00Z",
          },
        ],
      };
    else if (path.endsWith("/invites/DEMO26/people"))
      body = {
        visible: true,
        total: 4,
        items: ["林夏", "周衍", "何晴", "Berry"].map((display_name) => ({
          display_name,
          has_profile: true,
          role: "member",
        })),
      };
    else if (path.endsWith("/match/people/" + id))
      body = { brief: people[1], page: pageData, facts: [] };
    else if (path.endsWith("/me"))
      body = {
        id: "demo-user",
        handle: "berry",
        display_name: "Berry",
        age_band: "adult",
        has_avatar: false,
        avatar_version: null,
        profile_published_at: "2026-12-20T12:00:00.000Z",
        share_path: "/p/berry",
        providers: [],
      };
    else if (path.endsWith("/me/profile/draft"))
      body = {
        profile: myPageData,
        stage: "done",
        stages: [
          { id: "begin", label: "认识你" },
          { id: "done", label: "整理画像" },
        ],
        pending: [],
        event: null,
        checklist: { done: 5, total: 5, entries: [] },
        published_no: 1,
      };
    else if (
      path.endsWith("/profiles/zhouyan/page") ||
      path.endsWith("/profiles/linxiao/page") ||
      path.endsWith("/profiles/berry/page")
    )
      body = {
        profile: {
          ...(path.includes("berry") ? myPageData : pageData),
          ...(path.includes("linxiao")
            ? {
                facts: pageData.facts.map((f) =>
                  f.id === fact1 ? { ...f, data: { ...f.data, greeting: "你好，我是林晓" } } : f,
                ),
              }
            : {}),
          owner: {
            ...(path.includes("berry") ? myPageData.owner : pageData.owner),
            handle: path.includes("linxiao")
              ? "linxiao"
              : path.includes("berry")
                ? "berry"
                : "zhouyan",
            displayName: path.includes("linxiao")
              ? "林晓"
              : path.includes("berry")
                ? "Berry"
                : "周衍",
          },
        },
      };
    else if (
      path.endsWith("/profiles/zhouyan") ||
      path.endsWith("/profiles/linxiao") ||
      path.endsWith("/profiles/berry")
    )
      body = {
        handle: "zhouyan",
        display_name: "周衍",
        is_owner: false,
        profile: null,
        contacts: [],
        avatar_version: null,
      };
    else if (path.endsWith("/contacts/requests") && route.request().method() === "POST") {
      sent = true;
      body = introSent;
      status = 201;
    } else if (path.includes("/contacts/requests/") && route.request().method() === "PATCH") {
      accepted = true;
      body = { id: incoming.id, status: "accepted" };
    } else if (path.endsWith("/contacts/inbox"))
      body = sent
        ? {
            incoming: [],
            outgoing: [
              {
                ...introSent,
                targetName: "周衍",
                targetHandle: "zhouyan",
                message: "你好，我在做 MR 项目，想请教视觉算法。",
                createdAt: incoming.createdAt,
              },
            ],
            contacts: [],
          }
        : accepted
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
          : { incoming: [incoming], outgoing: [], contacts: [] };
    else if (path.endsWith("/me/profile") && route.request().method() === "DELETE") {
      body = { ok: true };
    } else if (path.includes("/avatars/")) {
      await route.fulfill({ status: 404 });
      return;
    } else body = {};
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
}
// 按每个字符在页面里的实际位置还原行尾，以编辑页侧栏为基准。
async function documentLines(paper) {
  await paper.waitFor();
  return paper.evaluate(async (root) => {
    await document.fonts.ready;
    const doc = root.querySelector(".amber");
    const range = document.createRange();
    const walker = document.createTreeWalker(
      doc.querySelector(".amber-main"),
      NodeFilter.SHOW_TEXT,
    );
    const lines = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent.trim()) continue;
      let last;
      for (let i = 0; i < node.length; i++) {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const rect = range.getBoundingClientRect();
        if (!rect.height) continue;
        if (last === undefined || Math.abs(rect.top - last) > 1) lines.push("");
        lines[lines.length - 1] += node.textContent[i];
        last = rect.top;
      }
    }
    return {
      lines,
      width: root.getBoundingClientRect().width,
      canvas: parseFloat(getComputedStyle(doc).width),
    };
  });
}
async function settled(drawer) {
  await drawer.waitFor();
  await drawer.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));
    await document.fonts.ready;
  });
}
async function checkPaper(paper, baseline) {
  const doc = await documentLines(paper);
  assert.ok(Math.abs(doc.canvas - 868) < 0.1);
  assert.ok(doc.width <= 380.1 && doc.width >= 279);
  assert.ok(
    await paper.evaluate((el) => {
      const viewport = el.getBoundingClientRect();
      const doc = el.querySelector(".profile-document").getBoundingClientRect();
      return Math.abs(viewport.width - doc.width) < 1 && Math.abs(viewport.height - doc.height) < 2;
    }),
  );
  assert.deepEqual(doc.lines, baseline.lines);
}
async function checkDrawer(page, width, baseline) {
  const drawer = page.locator(".paper-drawer");
  await settled(drawer);
  const { height } = page.viewportSize();
  const mobile = width <= 900;
  const rect = await drawer.boundingBox();
  assert.ok(Math.abs(rect.height - height * (mobile ? 0.9 : 1)) < 1, JSON.stringify(rect));
  assert.ok(Math.abs(rect.y + rect.height - height) < 1);
  assert.equal(rect.x + rect.width, width);
  assert.equal(rect.width, mobile ? width : 420);
  const style = await drawer.evaluate((el) => ({
    name: getComputedStyle(el).animationName,
    shade: getComputedStyle(el, "::backdrop").backgroundColor,
    fits: el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1,
    reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
  }));
  assert.ok(style.fits);
  assert.equal(style.name, style.reduced ? "none" : mobile ? "paper-up" : "paper-right");
  assert.ok(style.shade.includes("0.46"));
  if (baseline) await checkPaper(drawer.locator(".profile-paper"), baseline);
  console.info("PASS viewer", width, rect, style.name, "backdrop", style.shade);
}
const reference = {};
if (!process.env.FIND_ONLY) {
  const browser = await chromium.launch();
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width < 600 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.stack));
    await setup(page);
    await page.addInitScript((id) => {
      localStorage.setItem(
        "jiaoji-agent:profile:demo-user",
        JSON.stringify({
          conversationId: id,
          round: 1,
          entries: [{ id: 1, kind: "me", text: "这是我聊出来的画像。" }],
        }),
      );
      localStorage.setItem("jiaoji-onboarding-handoff:demo-user:" + id, "local");
    }, id);
    await page.goto(baseUrl + "/chat");
    await page.locator(".pp-panel").waitFor({ state: "attached" });
    if (width === 390) await page.locator(".ui-as-panel-open").click();
    const sidebar = page.locator(".ui-as-panel");
    await settled(sidebar);
    await page.waitForTimeout(650);
    const box = await sidebar.boundingBox();
    if (width === 390)
      assert.ok(Math.abs(box.y - 90) < 1 && Math.abs(box.height - 810) < 1, JSON.stringify(box));
    const paper = sidebar.locator(".profile-paper");
    if (width === 1440) {
      reference.mine = await documentLines(paper);
      assert.ok(reference.mine.lines.length > 10);
      assert.equal(reference.mine.width, 380);
    }
    await checkPaper(paper, reference.mine);
    await page.screenshot({ path: out + "/editor-" + width + ".png" });
    console.info("PASS editor", width, box, reference.mine.lines);
    assert.deepEqual(errors, []);
    await page.close();
  }
  await browser.close();
}
if (!process.env.FIND_ONLY)
  for (const width of [1440, 390]) {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    await setup(page);
    await page.goto(`${baseUrl}/inbox`);
    await page.getByRole("heading", { name: "收件箱" }).waitFor();
    await page.getByRole("heading", { name: "林晓" }).waitFor();
    await page.screenshot({ path: `${out}/01-inbox-pending-${width}.png` });
    await page.getByRole("button", { name: /查看画像/ }).click();
    await page.locator(".paper-drawer #about").waitFor();
    await checkDrawer(page, width);
    await page.screenshot({ path: `${out}/02-inbox-profile-${width}.png` });
    await page.getByRole("button", { name: "关闭画像" }).click();
    await page.getByRole("button", { name: /同意并交换联系方式/ }).click();
    await page.getByText("工作微信").waitFor();
    await page.screenshot({ path: `${out}/03-inbox-accepted-${width}.png` });
    {
      await page.goto(`${baseUrl}/p/zhouyan`);
      await page.getByText(/算法落地到真实场景/).waitFor();
      if (width === 1440) reference.theirs = await documentLines(page.locator(".profile-paper"));
      await checkPaper(page.locator(".profile-paper"), reference.theirs);
      await page.screenshot({ path: `${out}/04-public-profile-${width}.png` });
      await page.goto(`${baseUrl}/me`);
      await page
        .getByRole("region", { name: "我的画像" })
        .getByRole("heading", { name: /用户洞察变成清晰产品/ })
        .waitFor();
      await checkPaper(page.locator(".paper-home .profile-paper"), reference.mine);
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${out}/05-my-profile-${width}.png` });
      await page.locator(".paper-home").scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${out}/home-profile-${width}.png` });
    }
    await browser.close();
  }
const people = [
  ["林夏", "空间计算", "我用 Unity 做空间交互，最近在试着把房间里的桌椅变成游戏里的道具。"],
  ["周衍", "视觉算法", pageData.facts[2].text],
  ["何晴", "交互设计", "喜欢把模糊的想法做成交互原型，正在研究手势和声音怎么配合更自然。"],
].map(([name, angle, text], i) => ({
  id: id.slice(0, -1) + (i + 1),
  name,
  angle,
  tags: [angle],
  tagline: "不应代替关于我的文字",
  reason: "能一起验证空间交互原型。",
  opener: "你好，想跟你聊聊视觉算法在 MR 里的应用，一起做个小原型吗？",
  page: {
    ...pageData,
    owner: { displayName: name },
    facts: [pageData.facts[0], { ...pageData.facts[2], text, data: { kind: "bio", text } }],
  },
}));
const browser = await chromium.launch();
for (const width of [1440, 390, 320, 375, 768, 1024, 1920]) {
  const page = await browser.newPage({
    viewport: { width, height: width < 600 ? 844 : 900 },
    hasTouch: width < 600,
    ...(width === 390
      ? { recordVideo: { dir: out + "/recordings", size: { width: 390, height: 844 } } }
      : {}),
    reducedMotion: width === 375 ? "reduce" : "no-preference",
  });
  page.setDefaultTimeout(8000);
  await setup(page);
  const errors = [],
    sent = [];
  page.on("pageerror", (e) => errors.push(e.stack));
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/contacts/requests"))
      sent.push(r.postDataJSON());
  });
  await page.addInitScript(
    ({ people, id }) =>
      localStorage.setItem(
        "jiaoji-agent:people:demo-user",
        JSON.stringify({
          conversationId: id,
          round: 1,
          entries: [
            { id: 1, kind: "me", text: "我想做一款 MR 游戏，帮我找几个能一起做原型的队友。" },
            {
              id: 2,
              kind: "ai",
              messageId: id,
              text: "这三位分别擅长空间交互、视觉算法和设计。看看谁的方向和你最合拍？",
            },
            {
              id: 3,
              kind: "ui",
              directive: { tool: "ui.show_people", directive_id: id, args: { people } },
            },
          ],
        }),
      ),
    { people, id },
  );
  await page.goto(baseUrl + "/find");
  await page
    .locator(".pp-track")
    .waitFor()
    .catch(async (e) => {
      console.info(
        errors,
        await page.locator("body").innerText(),
        await page.evaluate(() => Object.keys(localStorage)),
      );
      throw e;
    });
  await page.waitForTimeout(1800);
  const snap = async (name) => page.screenshot({ path: out + "/" + name + "-" + width + ".png" });
  await snap("find");
  const stats = await page.locator(".pp-profile-tile").evaluateAll((cards) =>
    cards.map((c) => {
      const { x, y, width: w, height: h } = c.getBoundingClientRect();
      const p = c.querySelector("p"),
        a = c.querySelector("img");
      return {
        x,
        y,
        w,
        h,
        text: p.innerText,
        lines: p.clientHeight / parseFloat(getComputedStyle(p).lineHeight),
        fits:
          p.getBoundingClientRect().bottom <= c.lastElementChild.getBoundingClientRect().top &&
          c.scrollHeight <= c.clientHeight + 1,
        avatar: a.naturalWidth > 0 && getComputedStyle(a).borderRadius === "50%",
      };
    }),
  );
  console.info(
    width,
    stats.map(({ x, y, w, h, lines, fits, avatar }) => [x, y, w, h, lines, fits, avatar]),
  );
  for (const [i, s] of stats.entries()) {
    assert.ok(
      Math.abs(s.w / s.h - 16 / 9) < 0.01 &&
        s.fits &&
        s.avatar &&
        s.lines >= 0.95 &&
        s.y === stats[0].y,
    );
    assert.equal(s.text, people[i].page.facts[1].text);
    assert.equal(
      await page.locator(".pp-profile-tile").nth(i).locator("img").getAttribute("src"),
      "/avatars/default-circle.png",
    );
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (width < 600) {
    assert.ok(stats[1].x < width && stats[1].x > width * 0.7);
    const cdp = await page.context().newCDPSession(page);
    const touch = async (type, x) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: x ? [{ x, y: stats[0].y + 65 }] : [],
      });
    await touch("touchStart", width - 52);
    for (let i = 1; i <= 12; i++) {
      await touch("touchMove", width - 52 - (i * (width - 82)) / 12);
      await page.waitForTimeout(24);
    }
    await touch("touchEnd");
    await page.waitForTimeout(750);
    await snap("swipe");
    assert.ok(
      Math.abs((await page.locator(".pp-profile-tile").nth(1).boundingBox()).x - stats[0].x) < 2,
    );
  } else if (width === 768 || width === 1024) {
    await page.getByRole("button", { name: "下一位" }).click();
    await page.waitForTimeout(500);
    assert.ok(await page.locator(".pp-track").evaluate((el) => el.scrollLeft > 0));
    await page.locator(".pp-track").press("ArrowLeft");
    await page.waitForTimeout(500);
    assert.ok(await page.locator(".pp-track").evaluate((el) => el.scrollLeft < 2));
  }
  {
    const background = () => page.locator(".pp-profile-tile").nth(1).boundingBox();
    const before = await background();
    await page.getByRole("button", { name: "看第 2 位 周衍的详情" }).click();
    await page
      .locator(".paper-drawer .profile-paper #about")
      .getByText(/关注视觉算法与产品体验/)
      .first()
      .waitFor();
    assert.equal(
      await page.locator(".paper-drawer .profile-paper .default-avatar img").getAttribute("src"),
      "/avatars/default-rect.png",
    );
    assert.equal(
      await page.locator(".paper-drawer .profile-paper [aria-label='快捷入口']").count(),
      0,
    );
    await checkDrawer(page, width, reference.theirs);
    if (width === 390) await page.waitForTimeout(1550);
    assert.deepEqual(await background(), before);
    await snap("detail");
    if (width === 320) {
      const scroller = page.locator(".paper-drawer .paper-scroll");
      for (const [w, h] of [
        [390, 500],
        [320, 500],
        [320, 844],
      ]) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(200);
        await checkDrawer(page, w, reference.theirs);
        if (h === 500) {
          await scroller.evaluate((el) => (el.scrollTop = el.scrollHeight));
          assert.ok(
            await scroller.evaluate((el) => el.scrollTop > 0 && el.scrollWidth <= el.clientWidth),
          );
          await scroller.evaluate((el) => (el.scrollTop = 0));
        }
      }
    }
    if (width !== 1440) {
      if (width === 375) await page.keyboard.press("Escape");
      else await page.mouse.click(12, 12);
      await page.locator(".paper-drawer").waitFor({ state: "detached" });
      assert.deepEqual(await background(), before);
    }
  }
  if ([1440, 390].includes(width)) {
    if (width === 390) {
      await page.getByRole("button", { name: "我想认识第 2 位 周衍" }).click();
    } else await page.getByRole("dialog").getByText("想认识 TA").click();
    await page.locator(".pp-preview").getByText(myPageData.facts[2].text).waitFor();
    await page.locator(".pp-preview").getByText(pageData.facts[2].text).waitFor();
    await snap("intro");
    for (const who of ["我的画像", "对方的画像"]) {
      await page.getByRole("button", { name: "查看" + who }).click();
      await page.locator(".paper-drawer .profile-paper").waitFor();
      await checkDrawer(page, width, who === "我的画像" ? reference.mine : reference.theirs);
      if (who === "我的画像") await snap("mine");
      await page.getByRole("button", { name: "关闭画像" }).click();
    }
    const message = "你好，我正在做一个 MR 原型，想聊聊视觉算法。";
    await page.locator(".pp-draft").fill(message);
    await page.getByText("检查留言并继续").click();
    assert.deepEqual(sent, []);
    await snap("confirm");
    await page.getByText("确认发送", { exact: true }).click();
    await page.getByText(/介绍请求已发送/).waitFor();
    assert.deepEqual(sent, [{ target_id: id, message }]);
    await snap("sent");
  }
  assert.deepEqual(errors, []);
  await page.close();
  if (width === 390) {
    await page.video().saveAs(out + "/mobile-flow.webm");
    await page.video().delete();
  }
}
await browser.close();
console.info(
  "PASS inbox, public and own pages, /find, touch swipe, desktop navigation, detail, both profiles, review and send",
);
