import type { ReactNode } from "react";
import type { ImageRef, RichLine } from "@jiaoji/schema";
import { Sparkles, icons as LUCIDE, type LucideIcon } from "lucide-react";
import { PixelAvatar } from "./avatar-art";
import { SCENE_ART, type ArtName } from "./scene-art";
import type { RenderContext } from "./context";

/* ------------------------------- 富文本行 ------------------------------- */

/** {emphasis} 片段高亮；其余是纯文本（React 已转义，不会注入 HTML） */
const NUMBER_WITH_UNIT =
  /(\d[\d,.]*\s?(?:%|％|k|K|w|W|万|亿|倍|×|x|X|\+|人|帧|fps|FPS|ms|MB|GB|星|次曝光))/g;

/** 纯文本里带单位的数字（40k+、18 场直播、−38%）自动强调；本人写的 {emphasis} 优先 */
function emphasizeNumbers(text: string) {
  const parts = text.split(NUMBER_WITH_UNIT);
  if (parts.length === 1) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <strong key={i} className="jp-em">
            {part}
          </strong>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

export function Rich({ line }: { line: RichLine }) {
  if (typeof line === "string") return emphasizeNumbers(line);
  return (
    <>
      {line.map((part, i) =>
        typeof part === "string" ? (
          <span key={i}>{part}</span>
        ) : (
          <strong key={i} className="jp-em">
            {part.emphasis}
          </strong>
        ),
      )}
    </>
  );
}

/* --------------------------------- 图片 --------------------------------- */

export function imageSrc(image: ImageRef | undefined, ctx: RenderContext): string | undefined {
  if (!image) return undefined;
  if (image.mediaId) return ctx.mediaUrl(image.mediaId);
  return image.src;
}

export function Img({
  image,
  ctx,
  className,
  sizes,
  eager,
}: {
  image: ImageRef | undefined;
  ctx: RenderContext;
  className?: string;
  sizes?: string;
  eager?: boolean;
}) {
  const src = imageSrc(image, ctx);
  if (!src || !image) return null;
  return (
    // 正式图片走自己的媒体服务；原生 img 保证 SSR 输出稳定，尺寸由 CSS 控制
    <img
      className={className}
      src={src}
      alt={image.alt}
      sizes={sizes}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      style={{
        objectPosition: image.position,
        objectFit: image.fit,
      }}
    />
  );
}

/** 由文字生成稳定的色相，让没有图的地方也各有各的样子 */
export function hueOf(seed: string): number {
  let h = 7;
  for (const ch of seed) h = (h * 33 + ch.charCodeAt(0)) % 360;
  return h;
}

/**
 * 头像：有照片用照片；没有就用默认头像（中性的像素风小人，见 avatar-art.tsx），页面不会因为缺头像出现空洞。
 * 外层尺寸、圆角由 CSS 决定。带 data-placeholder，导出分享卡时可以识别。
 */
export function Portrait({
  image,
  ctx,
  className,
}: {
  image: ImageRef | undefined;
  /** 不再按名字画字母章；保留参数位置以免改动各处调用 */
  name?: string;
  ctx: RenderContext;
  className?: string;
}) {
  const src = imageSrc(image, ctx);
  if (src && image) {
    return (
      <span className={`jp-portrait ${className ?? ""}`}>
        <Img image={image} ctx={ctx} eager />
      </span>
    );
  }
  return (
    <span className={`jp-portrait jp-portrait-art ${className ?? ""}`} data-placeholder="avatar" aria-hidden="true">
      <PixelAvatar crop="square" />
    </span>
  );
}

/**
 * 默认配图：没有照片 / 截图的位置用它占位，保证图文版式不因缺图而变。
 * 五幅扁平插画（骑行、咖啡与美食、看展与影音、手帐与读书、产品与代码），见 scene-art.ts；
 * 按图标 / 标题挑最贴的一幅，认不出时按文字稳定地挑，同一段文字永远是同一幅。
 * 它不冒充本人的照片或作品截图：带 data-placeholder，导出分享卡时可以识别并跳过。
 */
const ART_OF: Record<string, ArtName> = {
  Bike: "cycling",
  Footprints: "cycling",
  Mountain: "cycling",
  Tent: "cycling",
  Waves: "cycling",
  Snowflake: "cycling",
  Dumbbell: "cycling",
  Coffee: "coffee",
  CupSoda: "coffee",
  CookingPot: "coffee",
  Utensils: "coffee",
  Wine: "coffee",
  Sprout: "coffee",
  Flower2: "coffee",
  Leaf: "coffee",
  PawPrint: "coffee",
  Heart: "coffee",
  Camera: "exhibition",
  Clapperboard: "exhibition",
  Video: "exhibition",
  Film: "exhibition",
  Music: "exhibition",
  Disc3: "exhibition",
  Guitar: "exhibition",
  Mic: "exhibition",
  Headphones: "exhibition",
  Palette: "exhibition",
  Plane: "exhibition",
  Map: "exhibition",
  Globe: "exhibition",
  BookOpen: "notebook",
  PenLine: "notebook",
  PenTool: "notebook",
  GraduationCap: "notebook",
  Gamepad2: "notebook",
  Dices: "notebook",
  Lightbulb: "notebook",
  Code: "product",
  Cpu: "product",
  GitBranch: "product",
  Bot: "product",
  Brain: "product",
  Database: "product",
  Github: "product",
  TrendingUp: "product",
  Megaphone: "product",
  Presentation: "product",
  Users: "product",
  Handshake: "product",
  Rocket: "product",
  Target: "product",
  Star: "product",
};
const ART_FALLBACK: ArtName[] = ["notebook", "exhibition", "product", "cycling", "coffee"];

export function Scene({
  seed,
  icon,
  className,
}: {
  seed: string;
  icon?: string;
  className?: string;
}) {
  const art = ART_OF[resolveIconName(icon ?? seed)] ?? ART_FALLBACK[hueOf(seed) % ART_FALLBACK.length]!;
  const { viewBox, inner } = SCENE_ART[art];
  return (
    <span className={`jp-scene ${className ?? ""}`} data-placeholder="image" data-art={art} aria-hidden="true">
      <svg
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        dangerouslySetInnerHTML={{ __html: inner }}
      />
    </span>
  );
}

/** 紫色线条图标（文档式排版里不加方块底），摘要、合作方式共用 */
export function IconTile({ name }: { name?: string; tone?: "lime" | "solid" }) {
  return (
    <span className="jp-ico">
      <Icon name={name} size={24} />
    </span>
  );
}

/* --------------------------------- 图标 --------------------------------- */

/**
 * 图标按名字解析，来源是 lucide 的全部图标（约 1700 个）：
 * 1. 直接是 lucide 图标名（kebab-case 或 PascalCase，如 "bike"、"cooking-pot"）；
 * 2. 常用别名和中文关键词（“骑行”“黑胶”“露营”……），按包含关系匹配；
 * 3. 都不认识时，按文字稳定地挑一个中性图标，不再千篇一律地用同一个。
 */
const ALIASES: [RegExp, string][] = [
  [/骑行|自行车|单车|cycl|bike/i, "Bike"],
  [/黑胶|唱片|vinyl/i, "Disc3"],
  [/做饭|烹饪|厨|烘焙|cook/i, "CookingPot"],
  [/咖啡|coffee/i, "Coffee"],
  [/茶/, "CupSoda"],
  [/酒|wine|beer/i, "Wine"],
  [/美食|吃|food/i, "Utensils"],
  [/电影|影视|film|movie/i, "Clapperboard"],
  [/摄影|拍照|相机|camera|photo/i, "Camera"],
  [/吉他|guitar/i, "Guitar"],
  [/音乐|乐队|唱歌|music|band/i, "Music"],
  [/播客|podcast|mic/i, "Mic"],
  [/跑步|马拉松|run/i, "Footprints"],
  [/健身|力量|举铁|gym|sport|运动/i, "Dumbbell"],
  [/游泳|swim/i, "Waves"],
  [/徒步|登山|户外|outdoor|hik/i, "Mountain"],
  [/露营|camp/i, "Tent"],
  [/滑雪|ski/i, "Snowflake"],
  [/旅行|旅游|旅|travel|plane/i, "Plane"],
  [/阅读|读书|书|book/i, "BookOpen"],
  [/写作|写字|博客|writ/i, "PenLine"],
  [/游戏|电玩|game/i, "Gamepad2"],
  [/桌游|棋|dice/i, "Dices"],
  [/绘画|画画|插画|draw|paint/i, "Palette"],
  [/设计|design/i, "PenTool"],
  [/手工|木工|diy|craft/i, "Hammer"],
  [/园艺|植物|花|plant/i, "Sprout"],
  [/宠物|猫|狗|pet/i, "PawPrint"],
  [/瑜伽|冥想|yoga/i, "Flower2"],
  [/编程|代码|开发|code/i, "Code"],
  [/开源|open.?source/i, "GitBranch"],
  [/硬件|嵌入式|单片机|电路|chip|esp32/i, "Cpu"],
  [/机器人|robot/i, "Bot"],
  [/ai|智能|模型|算法/i, "Brain"],
  [/数据|data/i, "Database"],
  [/投资|理财|股票|invest/i, "TrendingUp"],
  [/营销|增长|品牌|marketing/i, "Megaphone"],
  [/创业|启动|startup|rocket/i, "Rocket"],
  [/学习|学校|大学|school/i, "GraduationCap"],
  [/直播|视频|video|live/i, "Video"],
  [/展会|演讲|分享|expo|talk/i, "Presentation"],
  [/社群|社区|朋友|users|community/i, "Users"],
  [/合作|共创|handshake|collab/i, "Handshake"],
  [/咨询|顾问|consult/i, "MessagesSquare"],
  [/邮件|mail/i, "Mail"],
  [/地图|map/i, "Map"],
  [/github/i, "Github"],
  [/linkedin/i, "Linkedin"],
  [/twitter|^x$/i, "Twitter"],
  [/youtube|油管/i, "Youtube"],
  [/instagram/i, "Instagram"],
  [/figma/i, "Figma"],
  [/notion/i, "NotebookPen"],
  [/小红书|xiaohongshu|xhs/i, "BookHeart"],
  [/bilibili|b站|哔哩/i, "Tv"],
  [/知乎|zhihu/i, "MessageCircleQuestionMark"],
  [/微博|weibo/i, "Newspaper"],
  [/微信|wechat/i, "MessageCircle"],
  [/网站|主页|web|site/i, "Globe"],
  [/now|现在/i, "Rocket"],
  [/offer|能给/i, "Handshake"],
  [/purpose|这次来/i, "Target"],
  [/place|地点/i, "MapPin"],
  [/work|工作/i, "Briefcase"],
  [/idea|想法/i, "Lightbulb"],
  [/explore|探索/i, "Compass"],
  [/check/i, "Check"],
  [/out/i, "ArrowUpRight"],
];
const NEUTRAL = ["Star", "Shapes", "Compass", "Leaf", "Gem", "Puzzle", "Lightbulb", "Heart"];
const LIB = LUCIDE as unknown as Record<string, LucideIcon>;

function pascal(name: string): string {
  return name
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join("");
}

/** 解析成 lucide 的图标名（PascalCase）；认不出时按文字稳定地挑一个中性图标名 */
export function resolveIconName(name?: string): string {
  const raw = (name ?? "").trim();
  if (!raw) return "Sparkles";
  for (const key of [raw, pascal(raw), pascal(raw.toLowerCase())]) {
    if (LIB[key]) return key;
  }
  for (const [re, target] of ALIASES) {
    if (re.test(raw) && LIB[target]) return target;
  }
  return NEUTRAL[hueOf(raw) % NEUTRAL.length]!;
}

export function resolveIcon(name?: string): LucideIcon {
  return LIB[resolveIconName(name)] ?? Sparkles;
}

/** 尺寸按 --u（页面缩放单位）换算，缩放页面时图标跟着等比变化 */
export function Icon({ name, size = 18 }: { name?: string; size?: number }) {
  const Cmp = resolveIcon(name);
  const dim = `calc(${size} * var(--u, 1px))`;
  return (
    <Cmp
      strokeWidth={1.75}
      aria-hidden="true"
      style={{ width: dim, height: dim }}
      width={size}
      height={size}
    />
  );
}

/* --------------------------------- 栏目头 --------------------------------- */

/** 栏目标题（取自模板）：紫色小图标 + 标题，副标题是 Georgia 斜体；各栏的对齐和颜色由 CSS 按栏目类型定 */
export function SectionHead({
  title,
  subtitle,
  id,
  icon,
}: {
  title: string;
  subtitle?: string;
  id?: string;
  icon?: string;
  index?: number;
}) {
  return (
    <header className="jp-head">
      <h2 className="jp-title" id={id}>
        {icon ? <Icon name={icon} size={22} /> : null}
        <span>{title}</span>
      </h2>
      {subtitle ? <p className="jp-subtitle">{subtitle}</p> : null}
    </header>
  );
}

/**
 * 二维码占位：看起来像二维码的方块图案，**不可扫描**，只在联系方式服务没给图片时用于示意。
 * 带 data-placeholder="qr"，正式页面遇到它应提示“二维码未设置”而不是展示。
 */
export function QrPlaceholder({ seed }: { seed: string }) {
  const n = 25;
  let x = hueOf(seed) + 17;
  const rnd = () => {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    return x / 0x7fffffff;
  };
  const cells: ReactNode[] = [];
  const inFinder = (r: number, c: number) =>
    (r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (inFinder(r, c)) continue;
      if (rnd() > 0.52) cells.push(<rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" />);
    }
  }
  const finder = (r: number, c: number) => (
    <g key={`f${r}${c}`}>
      <rect x={c} y={r} width="7" height="7" />
      <rect x={c + 1} y={r + 1} width="5" height="5" fill="#fff" />
      <rect x={c + 2} y={r + 2} width="3" height="3" />
    </g>
  );
  return (
    <svg
      className="jp-qr-svg"
      viewBox={`-2 -2 ${n + 4} ${n + 4}`}
      role="img"
      aria-label="二维码示意（不可扫描）"
      data-placeholder="qr"
    >
      <rect x="-2" y="-2" width={n + 4} height={n + 4} fill="#fff" />
      <g fill="#1f2329">
        {cells}
        {finder(0, 0)}
        {finder(0, n - 7)}
        {finder(n - 7, 0)}
      </g>
    </svg>
  );
}

export function Chip({ children, tone }: { children: ReactNode; tone?: "lime" | "plain" }) {
  return <span className={`jp-chip ${tone === "lime" ? "jp-chip-lime" : ""}`}>{children}</span>;
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** 草稿标记，仅本人视图出现 */
export function DraftMark({ show }: { show: boolean }) {
  return show ? <span className="jp-draft">草稿</span> : null;
}

/**
 * 封面右侧的“网络图”：一个中心点向六个点辐射（模板首屏的 cover-mesh，静态版）。
 * 纯装饰，aria-hidden；没有头像照片时才出现。
 */
export function Mesh() {
  const pts: [number, number][] = [
    [147, 66],
    [256, 63],
    [277, 139],
    [245, 201],
    [150, 206],
    [133, 148],
  ];
  return (
    <svg className="jp-cover-mesh" viewBox="0 0 420 246" aria-hidden="true">
      <defs>
        <filter id="jp-mesh-glow" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>
      {pts.map(([x, y], i) => (
        <g key={i}>
          <line x1="210" y1="123" x2={x} y2={y} stroke="#752af8" strokeOpacity="0.28" />
          <circle cx={x} cy={y} r="2.25" fill="#782cff" />
        </g>
      ))}
      <circle
        cx="210"
        cy="123"
        r="8"
        fill="#8337ff"
        fillOpacity="0.55"
        filter="url(#jp-mesh-glow)"
      />
      <circle cx="210" cy="123" r="4.25" fill="#782cff" />
    </svg>
  );
}
