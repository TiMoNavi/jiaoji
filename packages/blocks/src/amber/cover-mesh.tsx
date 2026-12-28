/*
 * 封面右侧的网络图和漂浮的粒子。
 * template.js 的 coverMesh() 用 canvas 画，必须等脚本跑起来才有；这里改成服务端直接输出 SVG，
 * 点位、线条、动画的节奏和原版一致（周期 ≈ 11.3 秒，中心点画小圆，卫星点绕着各自的位置走椭圆），
 * 动画用 SVG 自带的 animate，不依赖脚本，导出成静态页面也会动。
 * “减少动态效果”时换成静止的一帧（见 extra.css 里的 .mesh-live / .mesh-still）。
 */
const POINTS: Array<[number, number]> = [
  [147, 66],
  [256, 63],
  [277, 139],
  [245, 201],
  [150, 206],
  [133, 148],
];
const CENTER: [number, number] = [210, 123];
const STEPS = 24;
const PERIOD = 2 * Math.PI * 1.8; // 秒：phase = t/1800ms，一圈 2π

/** 漂浮的小粒子：位置、大小、周期都是固定的（服务端和客户端一致，不用随机数） */
const SPECKS: Array<[number, number, number, number, number]> = [
  [60, 40, 2.2, 7.2, 0],
  [96, 112, 1.6, 9.1, 1.4],
  [88, 190, 2.6, 8.4, 3.1],
  [196, 22, 1.8, 10.2, 0.7],
  [330, 36, 2.4, 8.8, 2.2],
  [364, 104, 1.5, 9.6, 4.0],
  [352, 176, 2.8, 7.8, 1.1],
  [300, 226, 1.7, 10.8, 2.9],
  [196, 232, 2.2, 8.2, 0.3],
  [30, 140, 1.4, 11.2, 3.6],
  [404, 140, 2.0, 9.4, 5.1],
  [280, 14, 1.3, 10.0, 1.9],
];

const f = (n: number) => n.toFixed(2);
/** 一圈里等间隔取样，SVG 在样点之间线性插值，肉眼上是平滑的椭圆 */
function track(base: number, amp: number, index: number, fn: (x: number) => number, k: number) {
  return Array.from({ length: STEPS + 1 }, (_, i) =>
    f(base + amp * fn((i / STEPS) * 2 * Math.PI + index * k)),
  ).join(";");
}

function meshTracks(live: boolean) {
  const dur = `${f(PERIOD)}s`;
  const anim = (attr: string, values: string) =>
    live ? (
      <animate attributeName={attr} values={values} dur={dur} repeatCount="indefinite" />
    ) : null;
  const cx = track(CENTER[0], 3, 0, Math.sin, 0);
  const cy = track(CENTER[1], 3, 0, Math.cos, 0);
  return { anim, cx, cy };
}

type MeshTracks = ReturnType<typeof meshTracks>;

function Spokes({ anim, cx, cy }: MeshTracks) {
  return POINTS.map(([bx, by], i) => {
    const x = track(bx, 7, i, Math.sin, 1.9);
    const y = track(by, 6, i, Math.cos, 1.1);
    const x0 = bx + 7 * Math.sin(i * 1.9);
    const y0 = by + 6 * Math.cos(i * 1.1);
    return (
      <g key={i}>
        <line
          x1={CENTER[0]}
          y1={CENTER[1]}
          x2={f(x0)}
          y2={f(y0)}
          stroke="rgba(117, 42, 248, .28)"
          strokeWidth="1"
        >
          {anim("x1", cx)}
          {anim("y1", cy)}
          {anim("x2", x)}
          {anim("y2", y)}
        </line>
        <circle cx={f(x0)} cy={f(y0)} r="2.25" fill="#782cff">
          {anim("cx", x)}
          {anim("cy", y)}
        </circle>
      </g>
    );
  });
}

function MeshCenter({ tracks, glow }: { tracks: MeshTracks; glow: string }) {
  const { anim, cx, cy } = tracks;
  return (
    <>
      <circle
        cx={CENTER[0]}
        cy={CENTER[1]}
        r="9"
        fill="rgba(131, 55, 255, .55)"
        filter={`url(#${glow})`}
      >
        {anim("cx", cx)}
        {anim("cy", cy)}
      </circle>
      <circle cx={CENTER[0]} cy={CENTER[1]} r="4.25" fill="#782cff">
        {anim("cx", cx)}
        {anim("cy", cy)}
      </circle>
    </>
  );
}

function Mesh({ live, glow }: { live: boolean; glow: string }) {
  const tracks = meshTracks(live);
  return (
    <svg
      className={`cover-mesh ${live ? "mesh-live" : "mesh-still"}`}
      viewBox="0 0 420 246"
      width="420"
      height="246"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <filter id={glow} x="-200%" y="-200%" width="500%" height="500%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>
      <Spokes {...tracks} />
      <MeshCenter glow={glow} tracks={tracks} />
      {SPECKS.map(([x, y, r, d, delay], i) => (
        <circle
          key={`s${i}`}
          className="speck"
          cx={x}
          cy={y}
          r={r}
          style={{ animationDuration: `${d}s`, animationDelay: `-${delay}s` }}
        />
      ))}
    </svg>
  );
}

export function CoverMesh({ stillId }: { stillId?: string } = {}) {
  if (stillId) return <Mesh live={false} glow={stillId + "-glow"} />;
  return (
    <>
      <Mesh live glow="mesh-glow-l" />
      <Mesh live={false} glow="mesh-glow-s" />
    </>
  );
}
