/**
 * 开发用占位图：模拟数据里的图片地址（/mock-media/…）都由这里生成，
 * 这样不需要把任何真人照片放进仓库（Amber 的照片只在授权范围内使用，不进截图和演示）。
 * 按文件名挑一种画面：人像剪影、风景、城市、海报、产品截图、美食。全是原创的简笔画面。只在非生产环境可用。
 */
function hue(text: string): number {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

type Kind = "portrait" | "landscape" | "city" | "poster" | "screen" | "food" | "bike";

function kindOf(key: string): Kind {
  if (/portrait|avatar|contact-art|cover/.test(key)) return "portrait";
  if (/interest-0|bike|cycl/.test(key)) return "bike";
  if (/interest-2|food/.test(key)) return "food";
  if (/gallery-1|gallery-4|landscape/.test(key)) return "landscape";
  if (/gallery-0|gallery-3|city|interest-1/.test(key)) return "city";
  if (/project|case/.test(key)) return "poster";
  if (/gallery|life|photo|interest/.test(key)) {
    const kinds: Kind[] = ["landscape", "city", "food", "bike"];
    return kinds[hue(key) % kinds.length]!;
  }
  return "screen";
}

function scene(kind: Kind, h: number): string {
  const c = (dh: number, s = 70, l = 80, a = 1) => `hsl(${(h + dh) % 360} ${s}% ${l}% / ${a})`;
  const sky = `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c(0, 80, 90)}"/><stop offset="1" stop-color="${c(40, 75, 80)}"/></linearGradient></defs><rect width="400" height="500" fill="url(#g)"/>`;
  switch (kind) {
    case "portrait":
      return `${sky}<circle cx="300" cy="90" r="70" fill="${c(60, 90, 86, 0.8)}"/><circle cx="200" cy="205" r="62" fill="${c(180, 35, 62)}"/><path d="M118 205c0-70 38-100 82-100s82 30 82 100c-30-30-130-30-164 0z" fill="${c(200, 30, 26)}"/><path d="M50 500c0-110 64-170 150-170s150 60 150 170z" fill="${c(20, 55, 46)}"/>`;
    case "landscape":
      return `${sky}<circle cx="290" cy="140" r="54" fill="${c(70, 95, 84)}"/><path d="M0 330 L110 210 L190 300 L270 190 L400 330 V500 H0Z" fill="${c(0, 45, 62)}"/><path d="M0 400 Q100 340 200 390 T400 370 V500 H0Z" fill="${c(30, 55, 48)}"/>`;
    case "city":
      return `${sky}${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${i * 58 - 10}" y="${220 + ((i * 53) % 90)}" width="52" height="400" fill="${c(i * 8, 30, 40 + (i % 3) * 8)}"/>`).join("")}${Array.from({ length: 24 }, (_, i) => `<rect x="${(i % 6) * 58 + 8}" y="${270 + Math.floor(i / 6) * 40}" width="9" height="13" fill="#fff" opacity=".7"/>`).join("")}`;
    case "food":
      return `${sky}<ellipse cx="200" cy="320" rx="150" ry="46" fill="#fff" opacity=".85"/><ellipse cx="200" cy="304" rx="120" ry="34" fill="${c(150, 60, 58)}"/><circle cx="170" cy="296" r="18" fill="${c(30, 80, 62)}"/><circle cx="214" cy="304" r="14" fill="${c(100, 60, 50)}"/><circle cx="240" cy="290" r="12" fill="${c(0, 85, 66)}"/>`;
    case "bike":
      return `${sky}<circle cx="120" cy="350" r="60" fill="none" stroke="${c(200, 40, 30)}" stroke-width="9"/><circle cx="300" cy="350" r="60" fill="none" stroke="${c(200, 40, 30)}" stroke-width="9"/><path d="M120 350 L190 250 L270 250 L300 350 M190 250 L225 350 L120 350 M270 250 L250 225 H290" fill="none" stroke="${c(200, 40, 30)}" stroke-width="9" stroke-linecap="round"/>`;
    case "poster":
      return `${sky}<rect x="60" y="70" width="280" height="360" rx="14" fill="#fff" opacity=".75"/><circle cx="200" cy="190" r="70" fill="${c(30, 85, 74)}"/><rect x="100" y="300" width="200" height="16" rx="8" fill="${c(0, 40, 40)}"/><rect x="100" y="330" width="140" height="12" rx="6" fill="${c(0, 40, 60)}"/><rect x="100" y="360" width="170" height="12" rx="6" fill="${c(0, 40, 70)}"/>`;
    default:
      return `${sky}<rect x="70" y="60" width="260" height="380" rx="26" fill="#1f2329" opacity=".88"/><rect x="82" y="78" width="236" height="344" rx="16" fill="#fff"/><rect x="98" y="100" width="130" height="14" rx="7" fill="${c(0, 50, 60)}"/><rect x="98" y="132" width="204" height="90" rx="10" fill="${c(40, 75, 86)}"/><rect x="98" y="238" width="204" height="12" rx="6" fill="${c(0, 20, 86)}"/><rect x="98" y="262" width="160" height="12" rx="6" fill="${c(0, 20, 90)}"/><rect x="98" y="300" width="96" height="96" rx="10" fill="${c(80, 70, 84)}"/><rect x="206" y="300" width="96" height="96" rx="10" fill="${c(120, 70, 86)}"/>`;
  }
}

export async function GET(_req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  const { path } = await ctx.params;
  const key = path.join("/");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500" preserveAspectRatio="xMidYMid slice">${scene(kindOf(key), hue(key))}</svg>`;
  return new Response(svg, {
    headers: { "content-type": "image/svg+xml", "cache-control": "no-store" },
  });
}
