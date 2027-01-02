import { readFile } from "node:fs/promises";

export const surfaces = ["home", "team", "contest", "inbox"];
export const palettes = ["tide", "apricot"];
export const characters = ["a", "b", "c"];
export const expressions = ["hello", "think", "yay", "oops"];

async function artwork(template) {
  if (!/^[a-z_]+$/.test(template)) throw new Error("请用已有的活动类型");
  const location = new URL(
    "../../../packages/schema/extensions/" + template + "/template.json",
    import.meta.url,
  );
  const data = JSON.parse(await readFile(location, "utf8"));
  return data.creation.artwork;
}

function validate(page, { surface, palette, character, expression }) {
  const local = new URL(page.url());
  if (local.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(local.hostname))
    throw new Error("仅供本机演练");
  if (!surfaces.includes(surface) || !palettes.includes(palette))
    throw new Error("请选择四个备选页面及其配色");
  if (!characters.includes(character) || !expressions.includes(expression))
    throw new Error("请选择形象和表情");
}

// 只在隔离浏览器中叠加评审样式和装饰。刷新即撤销，线上应用不引入此目录。
export async function apply(page, options) {
  const choice = { character: "a", expression: "hello", ...options };
  validate(page, choice);
  const art = await artwork(choice.template);
  const { decorate } = await import("./options/index.mjs");
  await page.evaluate(
    ({ surface, palette, scene }) => {
      const root = document.documentElement;
      root.dataset.sample = surface;
      root.dataset.palette = palette;
      root.dataset.scene = scene;
    },
    { ...choice, scene: art.scene },
  );
  await decorate(page, { ...choice, art });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, (img) => img.decode().catch(() => {})));
  });
}
