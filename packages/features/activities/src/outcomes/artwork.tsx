import { useId, type ReactNode } from "react";

const colors = [
  {
    name: "gold",
    x1: 0,
    y1: 0,
    x2: 1,
    y2: 0,
    stops: [
      [0, "#d8752c"],
      [0.12, "#ffbc36"],
      [0.34, "#ffea8c"],
      [0.48, "#fff4bd"],
      [0.68, "#ffbf40"],
      [0.86, "#f5922e"],
      [1, "#ffd979"],
    ],
  },
  {
    name: "violet",
    x1: 0,
    y1: 0,
    x2: 0.85,
    y2: 1,
    stops: [
      [0, "#af99ff"],
      [0.38, "#7852fa"],
      [0.72, "#5531ed"],
      [1, "#4021b5"],
    ],
  },
  {
    name: "berry",
    x1: 0.25,
    y1: 0,
    x2: 0.8,
    y2: 1,
    stops: [
      [0, "#ffe2f2"],
      [0.32, "#ff86c1"],
      [0.7, "#ee438b"],
      [1, "#ae2464"],
    ],
  },
  {
    name: "leaf",
    x1: 0,
    y1: 0,
    x2: 0.9,
    y2: 0.9,
    stops: [
      [0, "#ffffdf"],
      [0.48, "#e5ff84"],
      [1, "#bfe835"],
    ],
  },
  {
    name: "holo",
    x1: 0.18,
    y1: 0,
    x2: 0.7,
    y2: 1,
    stops: [
      [0, "#fff"],
      [0.18, "#f6edff"],
      [0.48, "#bfafff"],
      [0.74, "#f6e3ff"],
      [1, "#a6dbff"],
    ],
  },
  {
    name: "honey",
    x1: 0,
    y1: 0,
    x2: 0.12,
    y2: 1,
    stops: [
      [0, "#fff5bd"],
      [0.62, "#ffbb3c"],
      [1, "#e9772a"],
    ],
  },
  {
    name: "ink",
    x1: 0,
    y1: 0,
    x2: 0.9,
    y2: 0.8,
    stops: [
      [0, "#7c59f8"],
      [0.56, "#4220b5"],
      [1, "#2c196b"],
    ],
  },
] as const;

export type ArtProps = { id: string };

function Paint({ id }: ArtProps) {
  return (
    <>
      {colors.map(({ name, x1, y1, x2, y2, stops }) => (
        <linearGradient key={name} id={id + "-" + name} x1={x1} y1={y1} x2={x2} y2={y2}>
          {stops.map(([offset, color]) => (
            <stop key={offset} offset={offset} stopColor={color} />
          ))}
        </linearGradient>
      ))}
      <radialGradient id={id + "-glow"}>
        <stop stopColor="white" />
        <stop offset="1" stopColor="white" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={id + "-shadow"}>
        <stop stopColor="#4820ad" stopOpacity=".28" />
        <stop offset="1" stopColor="#4820ad" stopOpacity="0" />
      </radialGradient>
      <path id={id + "-spark"} d="M0-20Q1-3 16 0Q1 3 0 20Q-2 3-16 0Q-2-3 0-20" />
      <path id={id + "-star"} d="M0-21 6-7 21-6 10 4 13 19 0 11-13 19-10 4-21-6-6-7Z" />
    </>
  );
}

export function Platform({ id }: ArtProps) {
  return (
    <g>
      <ellipse cx="200" cy="264" rx="135" ry="19" fill={"url(#" + id + "-shadow)"} />
      <ellipse cx="200" cy="251" rx="123" ry="18" fill={"url(#" + id + "-holo)"} />
      <ellipse cx="200" cy="245" rx="123" ry="18" fill="#faf6ff" stroke="white" strokeWidth="2" />
      <ellipse cx="200" cy="245" rx="101" ry="15" fill={"url(#" + id + "-shadow)"} />
    </g>
  );
}

// 同一场可能同时出现多个板块实例，渐变和图形引用都限定在当前插画内。
export function Artwork({ children }: { children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <svg viewBox="0 0 400 290" width="400" height="290" aria-hidden="true" focusable="false">
      <defs>
        <Paint id={id} />
      </defs>
      {children(id)}
    </svg>
  );
}
