import type { EventArtwork } from "@jiaoji/schema";
import { artURL } from "../sky/art";
import { WIDTH, HEIGHT } from "./poster-art";

type Props = { id: string; art: EventArtwork; titleTop: number };

function SkyColors({ id, art }: Pick<Props, "id" | "art">) {
  const [top, middle, end] = art.colors;
  return (
    <defs>
      <linearGradient id={id + "-sky"} x1="0" x2="0" y1="0" y2="1">
        <stop stopColor={top} />
        <stop offset=".52" stopColor={middle} />
        <stop offset="1" stopColor={end} />
      </linearGradient>
      <radialGradient id={id + "-sun"} cx=".82" cy=".18" r=".54">
        <stop stopColor="#fff" stopOpacity=".7" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={id + "-shine"}>
        <stop stopColor="#5433e7" />
        <stop offset="1" stopColor="#6945ce" />
      </linearGradient>
    </defs>
  );
}

// 岛屿只占文字上方的空间。长标题、关键词和简介增多时缩小岛屿，票根不动。
export function IslandBackdrop({ id, art, titleTop }: Props) {
  const horizon = titleTop - 14;
  return (
    <g aria-hidden="true">
      <SkyColors id={id} art={art} />
      <rect width={WIDTH} height={HEIGHT} fill={`url(#${id}-sky)`} />
      <rect width={WIDTH} height={HEIGHT} fill={`url(#${id}-sun)`} />
      <image
        href={artURL(art.scene)}
        x="16"
        y="48"
        width={WIDTH - 32}
        height={Math.max(0, horizon - 42)}
        preserveAspectRatio="xMidYMid meet"
      />
      <path
        transform={`translate(0 ${horizon})`}
        d="M0 5Q20-14 52 0Q88-18 124 0Q156-12 189 0Q218-17 252 0Q285-20 313 0Q341-13 360 4V640H0Z"
        fill="white"
        opacity=".55"
      />
    </g>
  );
}
