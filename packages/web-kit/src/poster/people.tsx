import { visitorFallback } from "@jiaoji/api-client";
import { visibleCredits, type PosterModel } from "./model";
import type { Portraits } from "./portraits";
import { SIDE, VIOLET, WIDTH } from "./poster-art";
import { textWidth, truncate } from "./text-layout";

function fit(value: string) {
  const line = truncate(value, 10, 54);
  if (textWidth(line, 10) <= 54) return line;
  return Array.from(line).slice(0, 5).join("") + "…";
}

type Badge = { label: string; detail?: string; avatar?: string; vacancy?: boolean };

function slots(model: PosterModel, images?: Portraits) {
  const shown = visibleCredits(model);
  const others = model.hidden + model.credits.length - shown.length;
  const badges: Badge[] = shown.map(({ name, work, avatar }) => ({
    label: name,
    detail: work,
    avatar:
      images?.get(avatar ?? visitorFallback)?.png ??
      images?.get(visitorFallback)?.png ??
      visitorFallback,
  }));
  if (others) badges.push({ label: "其他成员", detail: others + " 人" });
  for (const gap of model.vacancies.slice(0, 5 - badges.length))
    badges.push({ label: gap, vacancy: true });
  return badges;
}

function BadgeImage({ avatar, vacancy, clip }: Badge & { clip: string }) {
  if (avatar)
    return <image href={avatar} x="-15" y="25" width="30" height="30" clipPath={`url(#${clip})`} />;
  if (vacancy)
    return (
      <g stroke={VIOLET} strokeWidth="1.5">
        <circle cy="40" r="15" fill="#fff" strokeDasharray="4 3.5" />
        <path d="M-5 40h10M0 35v10" strokeLinecap="round" />
      </g>
    );
  return (
    <g fill="#78738d">
      <circle cy="40" r="15" fill="#eeedf5" />
      <circle cx="5" cy="36" r="3.3" opacity=".6" />
      <path d="M-1 46a6 6 0 0 1 12 0z" opacity=".6" />
      <circle cx="-3.5" cy="35" r="4.4" />
      <path d="M-11 48a7.5 7.5 0 0 1 15 0z" />
    </g>
  );
}

type Props = { id: string; model: PosterModel; top: number; portraits?: Portraits };
export function People({ id, model, top, portraits }: Props) {
  const clip = id + "-portrait";
  return (
    <g transform={`translate(${SIDE} ${top})`}>
      <defs>
        <clipPath id={clip}>
          <circle cy="40" r="15" />
        </clipPath>
      </defs>
      <rect width={WIDTH - 2 * SIDE} height="84" rx="13" fill="#fff" opacity=".74" />
      <text x="14" y="20" fontSize="10" fontWeight="700" letterSpacing="1.8" fill={VIOLET}>
        {truncate(model.heading, 10, 246)}
      </text>
      {slots(model, portraits).map((badge, i) => (
        <g key={i} textAnchor="middle" transform={`translate(${34 + 58 * i} 0)`}>
          <BadgeImage {...badge} clip={clip} />
          <text y={badge.detail ? 66 : 72} fontSize="10" fill={badge.vacancy ? VIOLET : "#37324e"}>
            {fit(badge.label)}
          </text>
          {badge.detail && (
            <text y="78" fontSize="9" fill="#5b5775">
              {fit(badge.detail)}
            </text>
          )}
        </g>
      ))}
    </g>
  );
}
