import type { ReactNode } from "react";
import type { ImageRef, RichLine } from "@jiaoji/schema";
import { DefaultAvatar } from "./avatar-art";
import { SCENE_ART, type ArtName } from "./scene-art";
import type { RenderContext } from "./context";
import { Icon, hueOf, resolveIconName } from "./icons";
export { Icon, IconTile, hueOf, resolveIcon, resolveIconName } from "./icons";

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

/**
 * 头像：有照片用照片；没有就用圆形卡通默认图，加载失败时由像素图兜底。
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
  return <DefaultAvatar shape="circle" className={`jp-portrait ${className ?? ""}`} />;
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
  const art =
    ART_OF[resolveIconName(icon ?? seed)] ?? ART_FALLBACK[hueOf(seed) % ART_FALLBACK.length]!;
  const { viewBox, inner } = SCENE_ART[art];
  return (
    <span
      className={`jp-scene ${className ?? ""}`}
      data-placeholder="image"
      data-art={art}
      aria-hidden="true"
    >
      <svg
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        dangerouslySetInnerHTML={{ __html: inner }}
      />
    </span>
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

function placeholderCells(seed: string, n: number) {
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
  return cells;
}

/**
 * 二维码占位：看起来像二维码的方块图案，**不可扫描**，只在联系方式服务没给图片时用于示意。
 * 带 data-placeholder="qr"，正式页面遇到它应提示“二维码未设置”而不是展示。
 */
export function QrPlaceholder({ seed }: { seed: string }) {
  const n = 25;
  const cells = placeholderCells(seed, n);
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
