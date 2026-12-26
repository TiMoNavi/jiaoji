/**
 * 9:16 活动海报。整张是一个 SVG：页面上直接显示，下载时原样转成 1080×1920 图片。
 * 视觉来源：docs/design/mockups/event-page.html。
 */
import type { EventInfo } from "@jiaoji/schema";
import qrcode from "qrcode-generator";
import { describeTime } from "@jiaoji/web-kit/event/format";
import { fitTitle, textWidth, truncate, wrapText } from "./text-layout";

const WIDTH = 360;
const HEIGHT = 640;
const SIDE = 25;
const INNER = WIDTH - SIDE * 2;
const INK = "#17142e";
const SOFT = "#5b5775";
const VIOLET = "#5b3df5";
const SANS = "'Noto Sans SC','Noto Sans CJK SC','PingFang SC','Microsoft YaHei',sans-serif";

function qrPath(value: string) {
  const code = qrcode(0, "M");
  code.addData(value);
  code.make();
  const size = code.getModuleCount();
  let path = "";
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      if (code.isDark(row, column)) path += `M${column} ${row}h1v1h-1z`;
    }
  }
  return { size, path };
}

/** 背景光斑：[圆心 x, 圆心 y, 半径 x, 半径 y, 颜色, 不透明度] */
const GLOWS = [
  [346, 38, 220, 218, "#ff9bd2", 0.85],
  [7, 13, 220, 218, "#87c3ff", 0.85],
  [209, 154, 250, 192, "#b8a0ff", 0.7],
  [374, 358, 238, 192, "#ffd0a0", 0.62],
  [-22, 525, 260, 218, "#b0f0d4", 0.75],
  [324, 653, 216, 166, "#beb0ff", 0.6],
] as const;

function Decorations({ id }: { id: string }) {
  return (
    <g aria-hidden="true">
      <g fill="none" stroke="#fff" strokeWidth="1.4">
        <circle cx="286" cy="112" r="68" strokeOpacity=".95" />
        <circle cx="286" cy="112" r="94" strokeOpacity=".7" />
        <circle cx="286" cy="112" r="122" strokeOpacity=".45" />
      </g>
      <rect x="26" y="70" width="86" height="64" fill={`url(#${id}-dots)`} />
      <circle cx="272" cy="118" r="49" fill={`url(#${id}-orb)`} />
      <ellipse
        cx="272"
        cy="118"
        rx="78"
        ry="21"
        fill="none"
        stroke={VIOLET}
        strokeOpacity=".55"
        strokeWidth="1.3"
        transform="rotate(-22 272 118)"
      />
      <circle cx="342" cy="84" r="5" fill={VIOLET} />
      <circle cx="150" cy="112" r="17" fill={`url(#${id}-peach)`} />
      <path
        d="M180 62 a22 22 0 0 1 44 0 z"
        fill={`url(#${id}-aqua)`}
        transform="rotate(-28 202 62)"
      />
      <g fill="#fff">
        <path d="M130 74 q2 10 12 12 q-10 2 -12 12 q-2 -10 -12 -12 q10 -2 12 -12z" />
        <path d="M330 190 q1.4 7 8.4 8.4 q-7 1.4 -8.4 8.4 q-1.4 -7 -8.4 -8.4 q7 -1.4 8.4 -8.4z" />
      </g>
      <path
        d="M28 146 q9 -9 18 0 t18 0 t18 0 t18 0"
        fill="none"
        stroke="#e4489b"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeOpacity=".7"
      />
    </g>
  );
}

function layoutTags(keywords: string[]) {
  const placed: { text: string; x: number; row: number; width: number }[] = [];
  let x = 0;
  let row = 0;
  for (const text of keywords) {
    const width = textWidth(text, 11) + 20;
    if (x > 0 && x + width > INNER) {
      x = 0;
      row += 1;
    }
    placed.push({ text, x, row, width });
    x += width + 7;
  }
  return { placed, height: placed.length ? (row + 1) * 28 - 6 : 0 };
}

export interface PosterProps {
  /** 同一页面上有多张海报时用来区分内部引用 */
  id: string;
  info: EventInfo;
  eventId?: string;
  posterId?: string;
  preview?: string | null;
  /** 还没发布时为空，二维码位置显示占位 */
  code: string | null;
  url: string | null;
}

export function Poster({ id, info, code, url, eventId, posterId, preview }: PosterProps) {
  const background =
    preview !== undefined
      ? preview
      : posterId
        ? code
          ? `/api/invites/${code}/poster/${posterId}`
          : `/api/events/${eventId}/poster/${posterId}`
        : null;
  const title = fitTitle(info.title || "活动名称", INNER, 54);
  const titleLine = title.size * 1.15;
  const subtitle = info.subtitle ? truncate(info.subtitle, 16, INNER) : "";
  const tags = layoutTags(info.keywords);
  const intro = info.description ? wrapText(info.description, 12.6, INNER, 3) : [];
  const time = describeTime(info.starts_at, info.ends_at);
  const [place = "地点待定", ...rest] = wrapText(info.location, 14.4, 132, 2);
  const facts = [
    info.capacity ? `限 ${info.capacity} 人` : "",
    info.fee ? truncate(info.fee, 10.4, 70) : "",
  ].filter(Boolean);
  const qr = url ? qrPath(url) : null;

  // 从底部往上排，没填的内容整块省掉
  const stubTop = HEIGHT - 22 - 106;
  const infoTop = stubTop - 12 - 70;
  let cursor = infoTop - 14;
  const introTop = (cursor -= intro.length * 22);
  if (intro.length) cursor -= 12;
  const tagsTop = (cursor -= tags.height);
  if (tags.height) cursor -= 14;
  const subtitleTop = (cursor -= subtitle ? 24 : 0);
  if (subtitle) cursor -= 6;
  const titleTop = cursor - title.lines.length * titleLine;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      fontFamily={SANS}
      fill={INK}
      role="img"
      aria-label={`${info.title || "活动"}的海报`}
    >
      <defs>
        {GLOWS.map(([, , , , color, opacity], index) => (
          <radialGradient key={index} id={`${id}-glow${index}`}>
            <stop offset="0" stopColor={color} stopOpacity={opacity} />
            <stop offset=".72" stopColor={color} stopOpacity="0" />
          </radialGradient>
        ))}
        <radialGradient id={`${id}-orb`} cx=".32" cy=".28" r=".85">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset=".34" stopColor="#cbbcff" />
          <stop offset=".7" stopColor="#8d6cff" />
          <stop offset="1" stopColor="#ee73bb" />
        </radialGradient>
        <linearGradient id={`${id}-peach`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffd48a" />
          <stop offset="1" stopColor="#ff8fb4" />
        </linearGradient>
        <linearGradient id={`${id}-aqua`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8ee8e0" />
          <stop offset="1" stopColor="#7fa8ff" />
        </linearGradient>
        <linearGradient
          id={`${id}-shine`}
          gradientUnits="userSpaceOnUse"
          x1={SIDE}
          y1="0"
          x2={SIDE + 240}
          y2="0"
        >
          <stop offset="0" stopColor="#5b3df5" />
          <stop offset=".48" stopColor="#a445e8" />
          <stop offset="1" stopColor="#ea4c97" />
        </linearGradient>
        <linearGradient
          id={`${id}-veil`}
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="0"
          y1={Math.max(0, titleTop - 65)}
          y2={titleTop + 110}
        >
          <stop offset="0" stopColor="#fff" stopOpacity=".35" />
          <stop offset=".42" stopColor="#fff" stopOpacity=".88" />
          <stop offset="1" stopColor="#fff" stopOpacity=".72" />
        </linearGradient>
        <pattern id={`${id}-dots`} width="11" height="11" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.4" fill={VIOLET} fillOpacity=".34" />
        </pattern>
      </defs>

      <rect width={WIDTH} height={HEIGHT} fill="#fff" />
      {background ? (
        <>
          <image
            href={background}
            width={WIDTH}
            height={HEIGHT}
            preserveAspectRatio="xMidYMid slice"
          />
          <rect
            x="12"
            y={Math.max(8, titleTop - 50)}
            width={WIDTH - 24}
            height={Math.max(160, infoTop - titleTop + 30)}
            rx="24"
            fill={`url(#${id}-veil)`}
          />
          {info.organizer_name && (
            <rect x="20" y="19" width="219" height="30" rx="10" fill="#fff" opacity=".8" />
          )}
        </>
      ) : (
        <>
          {GLOWS.map(([cx, cy, rx, ry], index) => (
            <ellipse
              key={index}
              cx={cx}
              cy={cy}
              rx={rx}
              ry={ry}
              fill={`url(#${id}-glow${index})`}
            />
          ))}
          <Decorations id={id} />
        </>
      )}

      {info.organizer_name && (
        <g>
          <rect x={SIDE} y="23" width="22" height="22" rx="7" fill={`url(#${id}-shine)`} />
          <text x={SIDE + 30} y="39" fontSize="12.6" fontWeight="700">
            {truncate(info.organizer_name, 12.6, 180)}
          </text>
        </g>
      )}
      <rect x={WIDTH - SIDE - 74} y="23" width="74" height="22" rx="11" fill="#fff" opacity=".72" />
      <text x={WIDTH - SIDE - 37} y="38" fontSize="11" fontWeight="500" textAnchor="middle">
        活动邀请
      </text>

      {title.lines.map((line, index) => (
        <text
          key={index}
          x={SIDE}
          y={titleTop + index * titleLine + title.size * 0.92}
          fontSize={title.size}
          fontWeight="900"
          fill={index > 0 && index === title.lines.length - 1 ? `url(#${id}-shine)` : INK}
        >
          {line}
        </text>
      ))}
      {subtitle && (
        <text x={SIDE} y={subtitleTop + 17} fontSize="16" fontWeight="500">
          {subtitle}
        </text>
      )}
      {tags.placed.map((tag) => (
        <g key={tag.text} transform={`translate(${SIDE + tag.x} ${tagsTop + tag.row * 28})`}>
          <rect
            width={tag.width}
            height="22"
            rx="11"
            fill="#fff"
            fillOpacity=".82"
            stroke={VIOLET}
            strokeOpacity=".2"
          />
          <text
            x={tag.width / 2}
            y="15"
            fontSize="11"
            fontWeight="500"
            textAnchor="middle"
            fill={VIOLET}
          >
            {tag.text}
          </text>
        </g>
      ))}
      {intro.map((line, index) => (
        <text key={index} x={SIDE} y={introTop + index * 22 + 15} fontSize="12.6" fill="#46425f">
          {line}
        </text>
      ))}

      <g transform={`translate(${SIDE} ${infoTop})`}>
        <rect width={INNER} height="70" rx="13" fill="#fff" opacity=".7" />
        <line x1={INNER / 2} y1="12" x2={INNER / 2} y2="58" stroke={VIOLET} strokeOpacity=".16" />
        {[
          { x: 14, label: "时间", main: time.date, sub: time.year },
          { x: INNER / 2 + 14, label: "地点", main: place, sub: rest.join("") },
        ].map((item) => (
          <g key={item.label} transform={`translate(${item.x} 0)`}>
            <text y="20" fontSize="10" fontWeight="700" letterSpacing="1.8" fill={VIOLET}>
              {item.label}
            </text>
            <text y="40" fontSize="14.4" fontWeight="700">
              {truncate(item.main, 14.4, 136)}
            </text>
            <text y="57" fontSize="10.4" fill={SOFT}>
              {truncate(item.sub, 10.4, 136)}
            </text>
          </g>
        ))}
      </g>

      <g transform={`translate(${SIDE} ${stubTop})`}>
        <rect width={INNER} height="106" rx="14" fill="#fff" />
        {qr ? (
          <g transform={`translate(12 12) scale(${82 / qr.size})`}>
            <path d={qr.path} fill={INK} shapeRendering="crispEdges" />
          </g>
        ) : (
          <g>
            <rect x="12" y="12" width="82" height="82" rx="8" fill="#f1eeff" />
            <text x="53" y="57" fontSize="10" textAnchor="middle" fill={SOFT}>
              发布后生成
            </text>
          </g>
        )}
        <g transform="translate(110 0)">
          <text y="33" fontSize="15" fontWeight="900">
            扫码报名参加
          </text>
          <text y="52" fontSize="10.4" fill={SOFT}>
            {["邀请码", ...facts].join(" · ")}
          </text>
          <text y="85" fontSize="27" fontWeight="800" letterSpacing="2.2" fill={VIOLET}>
            {code ?? "······"}
          </text>
        </g>
      </g>
    </svg>
  );
}
