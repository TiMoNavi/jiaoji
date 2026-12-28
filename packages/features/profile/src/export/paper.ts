import { preparePaperImages } from "./photos";

// 390 仅限定导出预览的外框。纸内仍按 868px 排版，PNG 输出 1080px。
export const paperWidth = 390;
const rootStyles =
  /(?:\.share-sheet\b|\.profile-paper\b|\.profile-document\b|\.amber\b|\.jp-|\.default-avatar\b)/;
const staticStyles = [
  ".profile-paper, .profile-paper * { box-sizing: border-box; animation: none !important; transition: none !important }",
  ".profile-paper .mesh-live { display: none !important }",
  ".profile-paper .paper-contents { visibility: hidden !important }",
  ".profile-paper .mesh-still { display: block !important }",
  ".profile-paper .speck { opacity: .35 !important }",
];

// 只收录说明书的同源规则，包括嵌套的容器查询和伪元素。网页其它样式、字体或网址不进入图像。
function paperRules(rules: CSSRuleList): string {
  const selected: string[] = [];
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule) {
      if (rootStyles.test(rule.selectorText) && !/url\(/i.test(rule.cssText))
        selected.push(rule.cssText);
    } else if ("cssRules" in rule && rule.cssRules instanceof CSSRuleList) {
      const header = rule.cssText.split("{", 1)[0];
      if (!/^@(container|media|supports|layer)\b/.test(header)) continue;
      const nested = paperRules(rule.cssRules);
      if (nested) selected.push(header + "{" + nested + "}");
    }
  }
  return selected.join("\n");
}

function paperStyles() {
  const sheets = [...document.styleSheets].filter(
    (sheet) =>
      !sheet.disabled && (!sheet.href || new URL(sheet.href).origin === window.location.origin),
  );
  const rules = sheets.map((sheet) => paperRules(sheet.cssRules)).join("\n");
  if (
    !rules.includes(".profile-paper") ||
    !rules.includes(".amber") ||
    !rules.includes(".sheet-brand")
  )
    throw new Error("说明书样式尚未加载");
  return [rules, ...staticStyles].join("\n");
}

function documentCopy(paper: HTMLElement) {
  const copy = paper.cloneNode(true) as HTMLElement;
  for (const node of copy.querySelectorAll(
    ".mesh-live, .paper-contents nav, .paper-zoom, .skip-link, .rail, script",
  ))
    node.remove();
  for (const link of copy.querySelectorAll("[href]")) link.removeAttribute("href");
  for (const image of copy.querySelectorAll("img")) {
    image.removeAttribute("loading");
    image.removeAttribute("srcset");
  }
  const wrapper = document.createElement("div");
  wrapper.lang = "zh-CN";
  const styles = document.createElement("style");
  styles.textContent = paperStyles();
  // 检查正文末端能否实际画出。色条在导出范围外，避免浏览器只给一张空白或截断的图。
  const marker = document.createElement("div");
  marker.style.cssText = "margin-top:8px;height:12px;background:#42bf7b";
  wrapper.append(styles, copy, marker);
  return new XMLSerializer().serializeToString(wrapper);
}

export async function snapshot(root: HTMLElement) {
  const paper = root.querySelector<HTMLElement>(".share-sheet");
  if (!paper?.querySelector(".profile-paper") || !paper.querySelector(".sheet-brand"))
    throw new Error("没有找到完整说明书");
  await preparePaperImages(paper);
  await document.fonts.ready;
  // 解码后图文高度可能变化。让阅读器完成最后一次尺寸测量，避免按旧高度裁掉末段。
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const footer = paper.querySelector(":scope > footer");
  const page = paper.querySelector<HTMLElement>(".profile-document[data-fitted] .amber-main");
  const height = Math.ceil(paper.getBoundingClientRect().height);
  if (
    !page ||
    !footer ||
    page.getBoundingClientRect().bottom > footer.getBoundingClientRect().top + 1 ||
    !paper.isConnected ||
    !height ||
    paper.clientWidth !== paperWidth ||
    paper.scrollWidth > paperWidth + 1
  )
    throw new Error("说明书排版未完成");
  return { height, body: documentCopy(paper) };
}
