import { readFile } from "node:fs/promises";
import { materials } from "./materials.mjs";
import { mascot } from "./mascots.mjs";
import { identity, panorama } from "./illustrations.mjs";
import { iconStyles } from "./icons.mjs";

const pages = {
  home: { header: ".mh-poster", sheets: ["poster", "guide", "features"] },
  team: { header: ".ac-member .ac-intro", sheets: ["activity"] },
  contest: { header: ".ac-member .ac-intro", sheets: ["activity"] },
  inbox: { header: ".mail-hub .mail-title", sheets: ["inbox"] },
};

async function styles({ sheets }, colors) {
  const files = ["shared", ...sheets].map((name) => new URL(name + ".css", import.meta.url));
  const contents = await Promise.all(files.map((file) => readFile(file, "utf8")));
  const palette = Object.entries(colors).map(([key, value]) => `--paint-${key}:${value};`);
  return [`html[data-sample]{${palette.join("")}}`, ...contents, iconStyles(colors)].join("\n");
}

// 装饰只取本目录的静态 SVG，不从网页、用户输入或网络拼接任何图形。
function place({ header, drawing, card, large, small }) {
  const insert = (target, graphic) => {
    if (!target) return;
    const image = new DOMParser().parseFromString(graphic, "image/svg+xml");
    if (image.querySelector("parsererror")) throw new Error("评审插画格式错误");
    target.appendChild(document.importNode(image.documentElement, true));
  };
  const banner = document.querySelector(header);
  if (!banner) throw new Error("请先打开对应的评审页面");
  if (banner.dataset.upload !== "true") insert(banner, drawing);
  if (!large) return;
  insert(document.querySelector(".mh-features .mh-profile"), card);
  // 只在真实的助手入口出现。关闭助手后，普通推荐入口的图文次序与此处不同。
  const assistant = document.querySelector(".mh-find:has(> .mh-goal + .sky-cloud)");
  insert(assistant, large);
  insert(assistant?.querySelector("strong"), small);
}

export async function decorate(page, options) {
  const { surface, character, expression } = options;
  const { colors, drawing } = materials(options);
  const config = pages[surface];
  await page.addStyleTag({ content: await styles(config, colors) });
  await page.evaluate(place, {
    header: config.header,
    drawing: panorama(drawing),
    ...(surface === "home" && {
      card: identity,
      large: mascot(character, expression, "large"),
      small: mascot(character, expression, "small"),
    }),
  });
}
