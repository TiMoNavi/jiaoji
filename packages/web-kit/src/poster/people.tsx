import type { PosterModel } from "./model";
import { SIDE, VIOLET, WIDTH } from "./poster-art";
import { textWidth, truncate } from "./text-layout";

const colors = ["#7a5cf0", "#e06aa8", "#4fa9b8", "#6885e1", "#a469cc"];

function fit(value: string) {
  const line = truncate(value, 10, 54);
  if (textWidth(line, 10) <= 54) return line;
  return Array.from(line).slice(0, 5).join("") + "…";
}

function slots({ credits, hidden, vacancies }: PosterModel) {
  const shown = credits.slice(0, hidden || credits.length > 5 ? 4 : 5);
  const others = hidden + credits.length - shown.length;
  const badges = shown.map(({ name, work }, i) => ({
    initial: Array.from(name)[0],
    label: work || name,
    color: colors[i],
  }));
  if (others) badges.push({ initial: String(others), label: "其他成员", color: "#78738d" });
  for (const gap of vacancies.slice(0, 5 - badges.length))
    badges.push({ initial: "", label: gap, color: VIOLET });
  return badges;
}

export function People({ model, top }: { model: PosterModel; top: number }) {
  return (
    <g transform={`translate(${SIDE} ${top})`}>
      <rect width={WIDTH - 2 * SIDE} height="84" rx="13" fill="#fff" opacity=".74" />
      <text x="14" y="20" fontSize="10" fontWeight="700" letterSpacing="1.8" fill={VIOLET}>
        {truncate(model.heading, 10, 246)}
      </text>
      {slots(model).map(({ initial, label, color }, i) => (
        <g key={i} transform={`translate(${34 + 58 * i} 0)`}>
          <circle
            cy="44"
            r="15"
            fill={initial ? color : "#fff"}
            stroke={initial ? "none" : color}
            strokeDasharray="4 3.5"
            strokeWidth="1.5"
          />
          <text
            y="48.6"
            fontSize="13"
            fontWeight="700"
            textAnchor="middle"
            fill={initial ? "#fff" : color}
          >
            {initial || "+"}
          </text>
          <text y="74" fontSize="10" textAnchor="middle" fill={initial ? "#5b5775" : color}>
            {fit(label)}
          </text>
        </g>
      ))}
    </g>
  );
}
