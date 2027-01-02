import { readFile } from "node:fs/promises";

// 头像使用产品自带的卡通图。只有作品示意图来自本地虚构的路线。
const portrait = new URL("../../../public/avatars/default-circle.png", import.meta.url);

const map =
  '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600">' +
  '<path fill="#f9f6e4" d="M0 0h900v600H0z"/><path fill="#cae489" d="M0 390 290 510l-88 90H0zM760 0h140v280L684 160z"/>' +
  '<g fill="none" stroke="white" stroke-width="19">' +
  '<path d="m0 75 900 410M60 596l250-603m280 611 245-611M380 620 631-22M0 311 720 601M574 12l342 159"/></g>' +
  '<path d="M-90 283 Q158 153 349 268T941 323" fill="none" stroke="#80ced7" stroke-width="92"/>' +
  '<g stroke="#233843" fill="none" stroke-width="30"><path d="m257 112-47 224m468-66-32 225"/></g>' +
  '<path d="m163 387 48-52 43-224 166 78 275 69-47 238-198-39-90 30-197-100Z" fill="none" stroke="#6445d3" stroke-width="13" stroke-dasharray="22 9" stroke-linejoin="round"/>' +
  '<g fill="#ef734e" stroke="white" stroke-width="9"><circle cx="163" cy="387" r="20"/><circle cx="254" cy="111" r="20"/><circle cx="695" cy="258" r="20"/><circle cx="648" cy="496" r="20"/></g>' +
  '<path d="M65 60v96l26-53 26 53V60" fill="#273041"/></svg>';

async function raster(page, dataUrl, maxWidth) {
  const encoded = await page.evaluate(
    async ({ source, maxWidth }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = Math.min(maxWidth, image.naturalWidth);
      canvas.height = Math.round((canvas.width * image.naturalHeight) / image.naturalWidth);
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL().split(",")[1];
    },
    { source: dataUrl, maxWidth },
  );
  return Buffer.from(encoded, "base64");
}

// 真实网关联调用原生 Node 运行，只需要头像，不载入依赖 TypeScript 的页面样例。
export async function makePortrait(browser) {
  const page = await browser.newPage();
  try {
    const bytes = await readFile(portrait);
    return await raster(page, "data:image/png;base64," + bytes.toString("base64"), 240);
  } finally {
    await page.close();
  }
}

export async function makeMedia(browser) {
  const { profileFor } = await import("./profiles.mjs");
  const page = await browser.newPage();
  try {
    const { owner, facts } = profileFor("rich");
    const illustration = facts.find((fact) => fact.data.image).data.image;
    const avatar = await readFile(portrait);
    const route = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(map);
    return new Map([
      [owner.avatar.src, avatar],
      ["/api/avatars/" + owner.handle, avatar],
      [illustration.src, await raster(page, route, 900)],
    ]);
  } finally {
    await page.close();
  }
}
