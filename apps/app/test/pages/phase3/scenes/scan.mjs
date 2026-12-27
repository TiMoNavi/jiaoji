import assert from "node:assert/strict";
import { site } from "./stage.mjs";

// 只读项目当前两种二维码的原始网格。邀请海报是 3-M、签到屏是 8-M，均为单段 ASCII。
// 直接读取干净的浏览器图形，不支持摄像头、倾斜、缺损或通用纠错。
const layouts = {
  29: { blocks: [44], centers: [6, 22] },
  49: { blocks: [38, 38, 39, 39], centers: [6, 24, 42] },
};

function reserved(size, x, y) {
  if (x === 6 || y === 6) return true;
  if (x < 9 && (y < 9 || y >= size - 8)) return true;
  if (y < 9 && x >= size - 8) return true;
  if (size >= 45 && ((y < 6 && x >= size - 11) || (x < 6 && y >= size - 11))) return true;
  const { centers } = layouts[size];
  const last = size - 7;
  for (const i of centers) {
    for (const j of centers) {
      if ((i === 6 && (j === 6 || j === last)) || (i === last && j === 6)) continue;
      if (Math.abs(x - i) <= 2 && Math.abs(y - j) <= 2) return true;
    }
  }
  return false;
}

function pattern(grid) {
  const n = grid.length;
  const index = grid[n - 5][8] + 2 * grid[n - 4][8] + 4 * grid[n - 3][8];
  const flags = [
    (x, y) => (x + y) % 2,
    (_, y) => y % 2,
    (x) => x % 3,
    (x, y) => (x + y) % 3,
    (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2,
    (x, y) => ((x * y) % 2) + ((x * y) % 3),
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,
  ];
  return flags[index ^ ((0x5412 >> 10) & 7)];
}

function readBits(grid) {
  const size = grid.length;
  const mask = pattern(grid);
  let bits = "";
  let up = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let row = 0; row < size; row++) {
      const y = up ? size - row - 1 : row;
      for (const x of [right, right - 1]) {
        if (!reserved(size, x, y)) bits += grid[y][x] ^ Number(mask(x, y) === 0);
      }
    }
    up = !up;
  }
  return bits;
}

export function decode(grid) {
  const layout = layouts[grid.length];
  assert(layout && grid.every((row) => row.length === grid.length), "需要重新检查二维码版式");
  const bits = readBits(grid);
  const parts = layout.blocks.map(() => "");
  let pos = 0;
  for (let column = 0; column < Math.max(...layout.blocks); column++) {
    layout.blocks.forEach((length, i) => {
      if (length > column) {
        parts[i] += bits.slice(pos, pos + 8);
        pos += 8;
      }
    });
  }
  const data = parts.join("");
  assert.equal(data.slice(0, 4), "0100", "预期单段字节模式");
  const length = Number.parseInt(data.slice(4, 12), 2);
  assert(length > 0 && 12 + length * 8 <= data.length);
  const bytes = data.slice(12, 12 + length * 8).match(/.{8}/g);
  const url = new URL(String.fromCharCode(...bytes.map((byte) => Number.parseInt(byte, 2))));
  assert.equal(url.origin, site, "只允许本机示例链接");
  assert(!url.username && !url.password && !url.hash);
  return url;
}

// 读产品海报下载对话框里的 PNG 像素。位置和缩放取自同一份 SVG，不从页面文字拼 URL。
async function pixels(image) {
  await image.decode();
  const svg = image.closest(".org-poster").querySelector("[hidden] svg");
  const path = svg.querySelector('path[shape-rendering="crispEdges"]');
  let matrix = new DOMMatrix();
  for (let node = path; node !== svg; node = node.parentNode) {
    const transform = node.transform.baseVal;
    for (let i = transform.numberOfItems - 1; i >= 0; i--) {
      matrix = DOMMatrix.fromMatrix(transform.getItem(i).matrix).multiply(matrix);
    }
  }
  const scale = image.naturalWidth / svg.viewBox.baseVal.width;
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const { data, width } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const size = 29;
  return Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => {
      const point = matrix.transformPoint({ x: x + 0.5, y: y + 0.5 });
      const address = Math.floor(point.y * scale) * width + Math.floor(point.x * scale);
      return Number(data[address * 4] < 128);
    }),
  );
}

export async function invitationCode(image, route) {
  const url = decode(await image.evaluate(pixels));
  assert.equal(url.href, site + route, "生成的海报必须指回同一场活动");
  return url.href;
}

export async function checkinCode(svg, expected) {
  const grid = await svg.evaluate((image) => {
    const size = image.viewBox.baseVal.width - 8;
    const rows = Array.from({ length: size }, () => Array(size).fill(0));
    const path = image.querySelector("path").getAttribute("d");
    for (const [, x, y] of path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) rows[y][x] = 1;
    return rows;
  });
  const url = decode(grid);
  assert.equal(url.pathname, "/checkin");
  assert.deepEqual([...url.searchParams], Object.entries(expected));
  return url.href;
}
