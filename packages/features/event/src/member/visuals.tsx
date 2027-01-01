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
