import { BLOCKS, type BlockKey } from "@jiaoji/schema";
const icons = {
  ...(Object.fromEntries(BLOCKS.map((block) => [block.kind, block.icon])) as Record<
    BlockKey,
    string
  >),
  home: "M4 11l8-7l8 7v9h-5v-6H9v6H4z",
  find: "M10.5 17a6.5 6.5 0 1 0 0-13a6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20",
  inbox: "M4 5h16v11H11l-5 4v-4H4z",
  me: "M12 12a4 4 0 1 0 0-8a4 4 0 0 0 0 8zM4.5 20c.6-4 3.5-6 7.5-6s6.9 2 7.5 6",
  back: "M19 12H5m6-6-6 6 6 6",
  tick: "M5 12.5l4.5 4.5L19 7.5",
  lock: "M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3",
  bell: "M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4",
  down: "M6 9l6 6 6-6",
  more: "M5 12h.1M12 12h.1M19 12h.1",
};

export function Icon({
  name,
  size = 24,
  path,
}: {
  name: keyof typeof icons;
  size?: number;
  path?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path || icons[name]} />
    </svg>
  );
}

function Orbits() {
  return (
    <>
      <g fill="none" stroke="#fff" strokeWidth="1.4">
        <circle cx="306" cy="120" r="78" strokeOpacity=".95" />
        <circle cx="306" cy="120" r="108" strokeOpacity=".7" />
        <circle cx="306" cy="120" r="140" strokeOpacity=".45" />
      </g>
      <circle cx="306" cy="120" r="55" fill="url(#member-orb)" />
      <ellipse
        cx="306"
        cy="120"
        rx="88"
        ry="24"
        fill="none"
        stroke="#5b3df5"
        strokeOpacity=".55"
        strokeWidth="1.4"
        transform="rotate(-22 306 120)"
      />
      <circle cx="384" cy="84" r="5.5" fill="#5b3df5" />
      <circle cx="158" cy="104" r="17" fill="url(#member-peach)" />
      <path d="M172 72a20 20 0 0 1 40 0z" fill="url(#member-aqua)" transform="rotate(-28 192 72)" />
      <path
        d="M30 116q9-9 18 0t18 0t18 0t18 0"
        fill="none"
        stroke="#e4489b"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeOpacity=".7"
      />
      <path d="M112 78q2 10 12 12q-10 2-12 12q-2-10-12-12q10-2 12-12z" fill="#fff" />
    </>
  );
}

export function HeroArt() {
  return (
    <svg
      className="mh-deco"
      viewBox="0 0 390 400"
      preserveAspectRatio="xMaxYMin slice"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="member-orb" cx=".32" cy=".28" r=".85">
          <stop offset="0" stopColor="#fff" />
          <stop offset=".34" stopColor="#cbbcff" />
          <stop offset=".7" stopColor="#8d6cff" />
          <stop offset="1" stopColor="#ee73bb" />
        </radialGradient>
        <linearGradient id="member-peach" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffd48a" />
          <stop offset="1" stopColor="#ff8fb4" />
        </linearGradient>
        <linearGradient id="member-aqua" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8ee8e0" />
          <stop offset="1" stopColor="#7fa8ff" />
        </linearGradient>
      </defs>
      <Orbits />
    </svg>
  );
}
