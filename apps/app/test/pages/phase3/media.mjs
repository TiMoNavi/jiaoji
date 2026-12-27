// 虚构画者的头像与作品插图，只作为本地接口的图片内容，和页面绘制、长图导出彼此独立。
const portrait =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 480" width="480" height="480">' +
  '<path fill="#e5deff" d="M0 0h480v480H0z"/><circle cx="398" cy="70" r="145" fill="#d7f87a"/>' +
  '<path d="M0 395q122 16 182-106t147-118Q462 168 493 60" fill="none" stroke="white" stroke-width="24"/>' +
  '<path d="M128 323Q52 93 217 71q142-31 151 153l25 105-40 62H132z" fill="#2b253e"/>' +
  '<path d="M63 480q9-124 148-138h66q126 16 140 138" fill="#6546db"/>' +
  '<path d="M211 288v68q30 56 68 0v-74" fill="#faac84"/>' +
  '<path d="M151 205q-3 92 80 116h23q69-19 76-100l-9-65-114-29z" fill="#ffc7a1"/>' +
  '<path d="M125 198q30-134 178-86l33 98q-75-9-102-71-46 62-109 59" fill="#2b253e"/>' +
  '<g fill="none" stroke="#2b253e" stroke-linecap="round" stroke-width="5">' +
  '<circle cx="197" cy="225" r="32"/><circle cx="282" cy="225" r="32"/>' +
  '<path d="M229 222q11-8 21 0m-33 49q23 20 45 0M200 224v5m78-5v5"/></g>' +
  '<path d="m87 397 60-28 68 30 69-30v111H87Z" fill="#fdf8e4"/>' +
  '<path d="M147 369v111m68-81v81" stroke="#dcd2ae" stroke-width="4"/>' +
  '<path d="M88 453q66 17 93-7t103-39" fill="none" stroke="#6ccadc" stroke-width="19"/></svg>';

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

async function raster(page, svg) {
  const encoded = await page.evaluate(async (source) => {
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(source);
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas.toDataURL().split(",")[1];
  }, svg);
  return Buffer.from(encoded, "base64");
}

// 真实网关联调用原生 Node 运行，只需要头像，不载入依赖 TypeScript 的页面样例。
export async function makePortrait(browser) {
  const page = await browser.newPage();
  try {
    return await raster(page, portrait);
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
    const avatar = await raster(page, portrait);
    return new Map([
      [owner.avatar.src, avatar],
      ["/api/avatars/" + owner.handle, avatar],
      [illustration.src, await raster(page, map)],
    ]);
  } finally {
    await page.close();
  }
}
