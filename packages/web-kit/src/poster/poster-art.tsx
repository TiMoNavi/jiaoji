import { createElement } from "react";
import type { PosterArt } from "./model";
export const WIDTH = 360;
export const HEIGHT = 640;
export const SIDE = 25;
export const VIOLET = "#5b3df5";

/** 背景光斑：[圆心 x, 圆心 y, 半径 x, 半径 y, 颜色, 不透明度] */
const GLOWS = [
  [346, 38, 220, 218, "#ff9bd2", 0.85],
  [7, 13, 220, 218, "#87c3ff", 0.85],
  [209, 154, 250, 192, "#b8a0ff", 0.7],
  [374, 358, 238, 192, "#ffd0a0", 0.62],
  [-22, 525, 260, 218, "#b0f0d4", 0.75],
  [324, 653, 216, 166, "#beb0ff", 0.6],
] as const;

function Sparkles() {
  return (
    <>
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
    </>
  );
}

function illustration(id: string, item: PosterArt, key: number) {
  const { shape, ...attributes } = item;
  const paint = (value?: string) =>
    value && !value.startsWith("#") && value !== "none" ? `url(#${id}-${value})` : value;
  return createElement(shape, {
    ...attributes,
    key,
    fill: paint(item.fill),
    stroke: paint(item.stroke),
    strokeOpacity: item.strokeOpacity?.toString().replace(/^0\./, "."),
  });
}

type ArtProps = { id: string; art: readonly PosterArt[] };
function Decorations({ id, art }: ArtProps) {
  return (
    <g aria-hidden="true">
      <g fill="none" stroke="#fff" strokeWidth="1.4">
        <circle cx="286" cy="112" r="68" strokeOpacity=".95" />
        <circle cx="286" cy="112" r="94" strokeOpacity=".7" />
        <circle cx="286" cy="112" r="122" strokeOpacity=".45" />
      </g>
      <rect x="26" y="70" width="86" height="64" fill={`url(#${id}-dots)`} />
      {art.map((item, index) => illustration(id, item, index))}
      <Sparkles />
    </g>
  );
}

type BackgroundProps = {
  id: string;
  art: readonly PosterArt[];
  background: string | null;
  titleTop: number;
  infoTop: number;
  organizer: string;
};

function GlowDefinitions({ id }: { id: string }) {
  return (
    <>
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
    </>
  );
}

function PaintDefinitions({ id, titleTop }: BackgroundProps) {
  return (
    <defs>
      <GlowDefinitions id={id} />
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
  );
}

function DefaultArt({ id, art }: ArtProps) {
  return (
    <>
      {GLOWS.map(([cx, cy, rx, ry], index) => (
        <ellipse key={index} cx={cx} cy={cy} rx={rx} ry={ry} fill={`url(#${id}-glow${index})`} />
      ))}
      <Decorations id={id} art={art} />
    </>
  );
}

export function PosterBackdrop(props: BackgroundProps) {
  const { id, titleTop, infoTop, background, organizer } = props;
  return (
    <>
      <PaintDefinitions {...props} />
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
          {organizer && (
            <rect x="20" y="19" width="219" height="30" rx="10" fill="#fff" opacity=".8" />
          )}
        </>
      ) : (
        <DefaultArt id={id} art={props.art} />
      )}
    </>
  );
}
