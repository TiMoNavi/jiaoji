import { posterBackground } from "@jiaoji/api-client";
import { EventArtwork, POST_IMAGE_BYTES } from "@jiaoji/schema";
import { originalPosterBackground, posterText } from "./model";

const WIDTH = 1080;
const HEIGHT = 1920;

function islandAsset(path: string) {
  const file = /^\/sky\/([^/]+)\.webp$/.exec(path);
  return !!file && EventArtwork.shape.scene.safeParse(file[1]).success;
}

async function embed(image: SVGImageElement) {
  const href = image.getAttribute("href");
  // 署名头像已经过匿名核对，画布中只允许重绘后的像素，不再请求个人图片。
  if (href?.startsWith("data:image/png;base64,")) return;
  const isIsland = !!href && islandAsset(href);
  const original = isIsland ? href : originalPosterBackground(href);
  if (!original) throw Error("图片来源已变化，请重新生成海报");
  const blob = await posterBackground(original);
  if (!blob.size || blob.size > POST_IMAGE_BYTES || !/^image\/(?:jpeg|webp|png)$/i.test(blob.type))
    throw Error("背景图片无效，请换一张图片后重试");
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  if (isIsland) {
    // SVG 解码即使内部图片失效也可能成功。先核对本地岛屿能正常解码。
    const island = new Image();
    island.src = data;
    await island.decode();
  }
  image.setAttribute("href", data);
}

/** 邀请页、成功页和弹窗共用同一份 SVG。作为图片解码之前内嵌所有资源。 */
export async function toPng(svg: SVGSVGElement) {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute("width", String(WIDTH));
  copy.setAttribute("height", String(HEIGHT));
  await Promise.all([...copy.querySelectorAll("image")].map(embed));
  const source = new XMLSerializer().serializeToString(copy);
  const url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const context = canvas.getContext("2d");
    if (!context) throw Error("浏览器无法生成图片，请刷新后重试");
    context.drawImage(image, 0, 0, WIDTH, HEIGHT);
    const output = canvas.toDataURL("image/png");
    if (!output.startsWith("data:image/png;base64,")) throw Error("未能生成图片，请重试");
    return output;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function posterFilename(title: string) {
  return (posterText(title) || "活动") + "-海报.png";
}

export function saveImage(filename: string, image: string) {
  const link = document.createElement("a");
  link.href = image;
  link.download = filename;
  link.click();
}
