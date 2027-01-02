import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { basename } from "node:path";
import { promisify } from "node:util";
import { insist, siteUrl } from "./settings.mjs";

// 解码真实的图片，不读剪贴板，也不把二维码交给第三方服务。
const decode = String.raw`
import sys
from PIL import Image
import zxingcpp
with Image.open(sys.argv[1]) as image:
    codes = zxingcpp.read_barcodes(image.convert("RGB"), formats=zxingcpp.BarcodeFormat.QRCode)
    if len(codes) != 1:
        raise ValueError("QR")
    sys.stdout.buffer.write(codes[0].text.encode("utf-8"))
`;

export async function scan(config, file, path) {
  const local = file(basename(path));
  insist((await realpath(path)) === (await realpath(local)), "只能识别本次下载的二维码");
  const { stdout } = await promisify(execFile)(config.python, ["-c", decode, local], {
    timeout: 15_000,
    maxBuffer: 16_384,
    windowsHide: true,
    encoding: "utf8",
  });
  return siteUrl(config, new URL(stdout)).href;
}

const waterfront = `
<rect width="640" height="640" fill="#a2e0f1"/>
<circle cx="406" cy="198" r="118" fill="#ffdc65"/>
<path fill="#fff9e4" d="M-24 190 Q20 139 68 155 Q113 75 184 161 Q238 154 255 195Z
 M477 93 Q495 61 521 68 Q546 14 597 68 Q643 63 658 100Z"/>
<path fill="#74afb8" d="M0 306V220H80V273H109V181H168V231H191V255H328V198H364V246H410V178L445 142L479 177V275H513V236H540V175H585V260H640V316Z"/>
<path fill="#25797a" d="M0 287Q59 243 105 273Q122 216 167 276Q227 240 255 281
 Q354 262 380 284Q436 233 479 271Q535 242 577 260Q596 218 640 262V334H0Z"/>
<path fill="#41b4c4" d="M0 307H640V640H0Z"/>
<path stroke="#b5f3df" stroke-width="9" d="M20 334h115m32 26h83m157-34h140m60 50h58M31 420h121m288-19h65m11 56h90M372 484h49"/>
<path fill="#dbec86" d="M0 368 Q473 418 665 591V640H0Z"/>
<path fill="#ffedc0" d="M0 378 Q352 411 635 640H386Q249 462 0 424Z"/>
<path stroke="#398b59" stroke-width="9" d="M63 542l-12-25m14 24l14-33m53-36l23 13m-8 1l6-20m112 130l-11-21m14 24l14-24"/>
`;

const wayfinder = `
<ellipse cx="316" cy="540" rx="93" ry="15" fill="#238477" opacity=".3"/>
<path fill="#ffcb82" d="M285 534L292 77L327 76L321 534Z"/>
<path fill="#2c66cb" d="M147 120L452 106L521 158L453 214L150 226Z"/>
<path fill="#ff793e" d="M119 307L187 249L465 257L462 363L184 358Z"/>
<path stroke="#fff9e7" stroke-width="17" fill="none" d="M210 175L245 174M291 171L437 164M403 139L437 164L406 191M406 309L221 304M249 279L219 304L248 331"/>
<path fill="#fff4dd" d="M292 401L325 401L324 440L291 439Z"/>
`;

const boat = `
<path d="M304 350L319 127L452 341Z" fill="#fff7df"/>
<path d="M286 352L302 201L190 346Z" fill="#fc8247"/>
<path d="M133 356L477 352L432 408L185 405Z" fill="#fdc541"/>
<path d="M142 426L261 427M297 433L439 429" stroke="#e2faf0" stroke-width="11"/>
<path fill="none" d="M109 102Q124 96 135 112Q147 92 161 99M188 65Q207 56 218 78Q231 53 253 65"/>
`;

export async function picture(context, file, role) {
  const path = file(role === "walker" ? "river-sketch.png" : "corner-sign.png");
  // 临时空白页只绘画，避免改动待验收页面和上传表单。
  const drawing = await context.newPage();
  try {
    await drawing.setViewportSize({ width: 640, height: 640 });
    const subject = role === "walker" ? boat : wayfinder;
    await drawing.setContent(
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<body style="margin:0;overflow:hidden"><svg width="640" height="640" viewBox="0 0 640 640" stroke-linecap="round" stroke-linejoin="round">' +
        waterfront +
        '<g stroke="#173d57" stroke-width="10">' +
        subject +
        "</g></svg>",
    );
    await drawing.screenshot({ path, type: "png" });
    return path;
  } finally {
    await drawing.close();
  }
}
