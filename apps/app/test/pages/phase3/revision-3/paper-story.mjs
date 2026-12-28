// node --import tsx apps/app/test/pages/phase3/revision-3/paper-story.mjs <虚构材料目录>
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import {
  DiscoveryFeed,
  PersonDetail,
  ProfileData,
  matchPersonCard,
  newBlockId,
  newFactId,
} from "@jiaoji/schema";
import { eventId } from "../../fixtures.mjs";
import { openFixtures } from "../backend.mjs";
import { ready, viewports } from "../capture.mjs";
import { button, film } from "../scenes/browser.mjs";
import { site } from "../scenes/stage.mjs";
import { swipe } from "../revision/dual.mjs";
import { findEvidence } from "../revision/find-materials.mjs";
import { searchState } from "../revision/search-state.mjs";

const title = "步行地图";
const approved = "标出沿河岔路并重新绘制步行地图";
const original =
  "我在转角处调试定位连续性并排查过两层楼相邻通道的蓝牙信号互相干扰和路口指示延迟问题";
const long = "试走路口".repeat(124) + "尚未通过";
const samples = [
  {
    name: "林禾",
    text: "沿河试走后，我标出岔路并重画了步行地图",
    cardSummary: approved,
    expected: approved,
  },
  { name: "沈桥", text: original + "，复测由同伴完成", expected: original },
  { name: "方晓", description: long, expected: long },
];

function profile({ name, text, cardSummary, description }) {
  const fact = {
    id: newFactId(),
    block: "projects",
    role: "evidence",
    data: { title, contribution: "member", ...(description && { description }) },
    text: text ? title + "：" + text : title,
    cardSummary,
    status: "confirmed",
    source: { kind: "withheld" },
    audience: "members",
  };
  return ProfileData.parse({
    schemaVersion: 2,
    owner: { displayName: name },
    layout: {
      template: "manual",
      blocks: [{ id: newBlockId(), type: "projects", factIds: [fact.id] }],
    },
    facts: [fact],
    meta: { view: "event", publishedNo: 1 },
  });
}

export function useStorySamples(state) {
  const details = new Map();
  const cards = samples.map((sample, index) => {
    const { id, recommendation_id } = state.data.cards[index];
    const page = profile(sample);
    const card = matchPersonCard(page, []);
    assert.equal(card.timeline?.[0].detail, sample.expected);
    const reason = "你们都在做步行地图。";
    const brief = { id, recommendation_id, name: sample.name, reason };
    details.set(recommendation_id, PersonDetail.parse({ brief, page, card, facts: page.facts }));
    return { id, recommendation_id, display_name: sample.name, card, reason, kind: "help" };
  });
  const items = cards.map((person) => ({ kind: "person", person }));
  const feed = DiscoveryFeed.parse({ ...state.data.feed, items });
  state.data = { ...state.data, cards, feed, details };
}

// 实际量字的行框和遮挡，避免把 DOM 中存在但被 [hidden]、遮罩或底栏挡住的文本算通过。
function visibleStory(sheet) {
  const area = sheet.querySelector(".timeline");
  const detail = area.querySelector(".timeline-copy .role");
  const clip = area.getBoundingClientRect();
  const reason = sheet.querySelector(".jd-reason").getBoundingClientRect();
  const range = new Range();
  range.selectNodeContents(detail);
  const rows = [...range.getClientRects()].filter((line) => line.width > 0);
  const visible = (line) =>
    !!line &&
    line.top >= clip.top - 1 &&
    line.bottom <= clip.bottom + 1 &&
    line.left >= clip.left - 1 &&
    line.right <= clip.right + 1 &&
    detail.contains(
      document.elementFromPoint(line.left + line.width / 2, line.top + line.height / 2),
    );
  const heading = sheet.querySelector(".section:has(.timeline) .section-heading");
  return {
    first: visible(rows[0]),
    last: visible(rows.at(-1)),
    all: rows.length > 0 && rows.every(visible),
    scrollable:
      area.scrollHeight > area.clientHeight && getComputedStyle(area).overflowY === "auto",
    hint: getComputedStyle(heading, "::after").content,
    reason:
      reason.top >= clip.bottom - 1 &&
      reason.bottom <= sheet.getBoundingClientRect().bottom + 1 &&
      reason.bottom <= innerHeight,
    position: clip.top,
  };
}

async function checkStory(page, sample) {
  const face = button(page, "看" + sample.name + "的完整画像");
  const sheet = face.locator(".person-sheet");
  const detail = sheet.locator(".timeline-copy .role");
  await detail.waitFor();
  await page.locator(".jd-yes:enabled").waitFor();
  await ready(page);
  await face.evaluate((node) => Promise.all(node.getAnimations().map((motion) => motion.finished)));
  assert.equal(await detail.textContent(), sample.expected);
  const before = await sheet.evaluate(visibleStory);
  assert(before.first && before.reason, sample.name + "的经历开头或底栏不可见");
  if (sample.expected !== long) {
    assert(before.all && !before.scrollable, "短句或可放下的首个原分句未完整显示");
    return;
  }
  assert(before.scrollable && !before.last, "超长原句需要可以滚动的经历区");
  assert.match(before.hint, /滑动读完整经历/);
  await sheet.locator(".timeline").evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  const after = await sheet.evaluate(visibleStory);
  assert(after.last && after.reason, "滚至末尾看不到否定结尾或盖住了底栏");
  assert(Math.abs(after.position - before.position) < 1, "整张卡片不应跟随经历区移动");
}

async function play({ state, open }) {
  const page = await open("member");
  await page.goto(site + state.event.route);
  await page.goto(site + "/discover?event=" + eventId + "&via=discover");
  const start = button(page, "开始看");
  await start.click();
  await start.waitFor({ state: "hidden" });
  for (const sample of samples) {
    await checkStory(page, sample);
    if (sample.expected !== long) await swipe(page, -1);
  }
  console.info("三种经历在真实卡片排版后可读", page.viewportSize().width);
}

async function run(input) {
  assert(input, "请提供虚构材料目录");
  const data = await findEvidence(input);
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of viewports) {
        const state = await searchState(data);
        useStorySamples(state);
        await film({ browser, fixtures, state, viewport }, { name: "paper-story", play });
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run(process.argv[2]);
}
