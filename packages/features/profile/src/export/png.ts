import { paperWidth, snapshot } from "./paper";

const width = 1080;
const scale = width / paperWidth;

async function loadDrawing(body: string, height: number) {
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${paperWidth} ${height / scale}">
    <foreignObject width="${paperWidth}" height="${height / scale}">${body}</foreignObject>
  </svg>`;
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(source);
  await image.decode();
  await new Promise(requestAnimationFrame);
  return image;
}

function checkEnd(context: CanvasRenderingContext2D, drawing: HTMLImageElement, height: number) {
  const marker = height + Math.round(14 * scale);
  context.drawImage(drawing, width / 2, marker, 1, 1, 0, 0, 1, 1);
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
  if (Math.abs(red - 66) + Math.abs(green - 191) + Math.abs(blue - 123) > 12)
    throw new Error("长图没有完整绘制");
}

function encode(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (bytes) => (bytes?.size ? resolve(bytes) : reject(new Error("图片编码失败"))),
      "image/png",
    );
  });
}

export async function renderPng(root: HTMLElement) {
  const paper = await snapshot(root);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.ceil(paper.height * scale);
  try {
    const drawing = await loadDrawing(paper.body, canvas.height + Math.ceil(24 * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("无法绘制说明书");
    checkEnd(context, drawing, canvas.height);
    context.fillStyle = "white";
    context.fillRect(0, 0, width, canvas.height);
    context.drawImage(drawing, 0, 0);
    return await encode(canvas);
  } finally {
    canvas.width = canvas.height = 0;
  }
}
