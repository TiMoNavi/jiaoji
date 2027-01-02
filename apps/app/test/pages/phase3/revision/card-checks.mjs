import assert from "node:assert/strict";
import { matchCardText } from "@jiaoji/schema";
import { ready } from "../capture.mjs";
import { button } from "../scenes/browser.mjs";

// 按实际绘出的行框检查，包含只有一部分露出、卡片边缘被裁和被弹层遮挡的情形。
function linesOf(sheet) {
  const paper = sheet.getBoundingClientRect();
  const range = new Range();
  const rows = [];
  const fragments = [];
  const clipped = [];
  function fits(line, parent) {
    for (let node = parent; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      const box = node.getBoundingClientRect();
      if (style.overflowX !== "visible" && (line.left < box.left - 1 || line.right > box.right + 1))
        return false;
      if (style.overflowY !== "visible" && (line.top < box.top - 1 || line.bottom > box.bottom + 1))
        return false;
      if (node === sheet) break;
    }
    return sheet.contains(
      document.elementFromPoint(line.left + line.width / 2, line.top + line.height / 2),
    );
  }
  const options = { opacityProperty: true, visibilityProperty: true };
  for (const item of sheet.querySelectorAll("*")) {
    if (item.closest("svg,.visually-hidden") || !item.checkVisibility(options)) continue;
    for (const child of item.childNodes) {
      if (child.nodeType !== Node.TEXT_NODE || !child.textContent.trim()) continue;
      range.selectNodeContents(child);
      fragments.push(child.textContent.trim());
      for (const line of range.getClientRects()) {
        if (!line.width || !line.height) continue;
        if (!fits(line, item)) clipped.push(item.className || item.tagName);
        const values = [line.left - paper.left, line.top - paper.top, line.width, line.height];
        rows.push(values.map((n) => (n * 358) / paper.width));
      }
    }
  }
  const last = sheet.querySelector(".amber > .jd-reason:last-child");
  const reasonLine = last?.textContent?.trim() ?? "";
  return { rows, fragments, clipped, reasonLine };
}

function dimensions(sheet) {
  const paper = sheet.getBoundingClientRect();
  const canvas = sheet.querySelector(".amber").getBoundingClientRect();
  const portrait = sheet.querySelector("img.portrait, .default-avatar.portrait img");
  const density = sheet.querySelector(".amber").dataset.density;
  const image = portrait.getBoundingClientRect();
  const inside =
    paper.left >= 0 && paper.top >= 0 && paper.right <= innerWidth && paper.bottom <= innerHeight;
  const points = [
    [paper.left + paper.width / 2, paper.top + 2],
    [paper.left + paper.width / 2, paper.bottom - 2],
    [paper.left + 2, paper.top + paper.height / 2],
    [paper.right - 2, paper.top + paper.height / 2],
    [image.left + image.width / 2, image.top + image.height / 2],
  ];
  const visible = points.every(([x, y]) => sheet.contains(document.elementFromPoint(x, y)));
  const same = ["x", "y", "width", "height"].every((k) => Math.abs(paper[k] - canvas[k]) < 0.1);
  const photo =
    portrait.naturalWidth &&
    portrait.naturalHeight &&
    getComputedStyle(portrait).objectFit === "cover";
  const relative = [image.x - paper.x, image.y - paper.y, image.width, image.height].map(
    (n) => (n * 358) / paper.width,
  );
  const greeting = parseFloat(getComputedStyle(sheet.querySelector(".greeting")).fontSize);
  return {
    width: paper.width,
    height: paper.height,
    inside,
    visible,
    same,
    photo,
    relative,
    density,
    greeting,
  };
}

function checkWords({ fragments, clipped, reasonLine }, person) {
  const { card, reason, display_name } = person;
  const text = fragments.join("");
  assert(
    matchCardText(text) === text &&
      !/微信|微博|小红书|抖音|邮箱|电话|联系|账号|二维码|…|\.{3}/u.test(text),
    "出现联系方式、社交账号或省略号",
  );
  assert.deepEqual(clipped, [], "刷卡文字被裁切或遮挡");
  const expected = [
    display_name,
    ...(card.tagline ? [card.tagline] : []),
    ...card.identity,
    ...(card.tags ?? []),
    ...(card.strengths ?? []),
    ...(card.interests ?? []).map((item) => item.title),
    ...(card.stats ?? []).flatMap((item) => [item.value, item.label, item.basis]),
    ...(card.timeline ?? [])
      .flatMap((item) => [item.title, item.period, item.location, item.detail])
      .filter(Boolean),
    ...card.offers.flatMap((line) => line.split("：")),
    "为什么是 TA",
    reason,
  ];
  for (const original of expected)
    assert(text.includes(original), display_name + "的卡片缺少完整内容 " + original);
  assert(reasonLine.endsWith(reason) && [...reason].length <= 30, "理由须完整显示在最后");
}

function compare(previous, current) {
  assert.deepEqual(current.fragments, previous.fragments, "换屏后卡片内容变化");
  assert.equal(current.rows.length, previous.rows.length, "换屏后发生重排");
  const numbers = (sample) => [...sample.relative, ...sample.rows.flat()];
  const reference = numbers(previous);
  const error = Math.max(...numbers(current).map((value, i) => Math.abs(reference[i] - value)));
  assert(error < 0.1, "卡片断行、照片或文字位置偏差 " + error + "px");
}

const densityOf = { 乔木: "rich", 知遥: "mid", 乔岚: "mid", 周禾: "few", 叶青: "few" };

async function checkInterests(sheet, person) {
  assert.equal(
    await sheet.locator(".cover-intro:visible,.tags,.timeline,.stats,.interest-list").count(),
    0,
  );
  assert.deepEqual(await sheet.locator(".bio-facts dt").allTextContents(), ["叫我"]);
  assert.deepEqual(await sheet.locator(".bio-facts dd").allTextContents(), [person.display_name]);
  assert.equal(await sheet.locator(".sheet-highlights > *").count(), 1);
  const words = sheet.locator('.word-cloud[aria-label="我喜欢"] .tile:visible');
  assert.deepEqual(
    await words.allTextContents(),
    person.card.interests.map(({ title }) => title),
  );
  const photo = await sheet.locator(".jd-photo").boundingBox();
  const interests = await sheet.locator(".cloud-block").boundingBox();
  const reason = await sheet.locator(".jd-reason").boundingBox();
  const before = interests.y - photo.y - photo.height;
  const after = reason.y - interests.y - interests.height;
  assert(before >= -1 && after >= -1, "兴趣不应盖住头像或推荐理由");
  assert(Math.max(before, after) <= interests.height, "兴趣旁留出了一整栏空白");
}

export async function checkCard(page, person, previous) {
  const face = button(page, "看" + person.display_name + "的完整画像");
  const sheet = face.locator(".person-sheet");
  const photo = sheet.locator(person.card.avatar ? "img.portrait" : ".default-avatar.portrait img");
  await photo.waitFor();
  await photo.evaluate((image) => image.decode());
  await page.locator(".jd-yes:enabled").waitFor();
  await ready(page);
  const src = await photo.getAttribute("src");
  assert.equal(src, person.card.avatar?.src ?? "/avatars/default-rect.png");
  assert.equal(await sheet.locator(".default-avatar svg").count(), 0);
  assert.equal(await sheet.locator("a, .qr-list, .contact-card, .mail-channels").count(), 0);
  assert.equal(await sheet.locator("img").count(), 1);
  const size = await sheet.evaluate(dimensions);
  assert.equal(size.density, densityOf[person.display_name], "内容档位不符合虚构样本");
  assert(size.inside && size.same && size.visible, "整张卡应在屏内，且没有被覆盖或裁切");
  assert(size.width > 200 && Math.abs(size.height - (size.width * 612) / 358) < 0.1, "画布变形");
  const [portraitWidth, greeting] = { rich: [104, 40], mid: [116, 44], few: [142, 52] }[
    size.density
  ];
  assert(
    size.photo && Math.abs(size.relative[2] - portraitWidth) < 0.1,
    "头像没有跟随内容多少变化",
  );
  assert(Math.abs(size.relative[3] - (portraitWidth * 4) / 3) < 0.1, "头像变形");
  assert.equal(size.greeting, greeting, "封面字号没有跟随内容多少变化");
  const sample = { ...size, ...(await sheet.evaluate(linesOf)) };
  checkWords(sample, person);
  if (person.card.timeline) {
    assert.equal(await sheet.locator(".word-cloud .tile:visible").count(), 5);
    assert.equal(await sheet.locator(".timeline-node:visible").count(), 1);
  }
  if (person.card.stats) assert.equal(await sheet.locator(".stat:visible").count(), 3);
  if (size.density === "few") await checkInterests(sheet, person);
  if (previous) compare(previous, sample);
  return sample;
}
