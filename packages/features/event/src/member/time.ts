import type { MemberHome } from "@jiaoji/schema";

export function localTime(iso: string, timeZone: string, date = false) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    ...(date ? ({ month: "numeric", day: "numeric" } as const) : {}),
  }).format(new Date(iso));
}

function day(iso: string, timeZone: string) {
  const values = new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    weekday: "short",
  }).formatToParts(new Date(iso));
  return Object.fromEntries(values.map(({ type, value }) => [type, value]));
}

export function openingTime(
  stamp: string | null | undefined,
  { as_of, time_zone: zone }: Pick<MemberHome, "as_of" | "time_zone">,
) {
  if (!stamp) return "待开放";
  const now = day(as_of, zone);
  const start = day(stamp, zone);
  const today = now.year === start.year && now.month === start.month && now.day === start.day;
  return today ? localTime(stamp, zone) + " 开放" : localTime(stamp, zone, true);
}

export function eventDate({ poster, time_zone: zone, ended }: MemberHome) {
  const { starts_at: start, ends_at: end } = poster;
  if (poster.time_pending) return "时间待定";
  if (!start && poster.untimed) return ended ? "活动已结束" : "进行中";
  if (!start) return "时间待定";
  const a = day(start, zone);
  const b = end ? day(end, zone) : a;
  const date = `${a.month} 月 ${a.day} 日`;
  if (a.year !== b.year) return `${a.year} 年 ${date} 至 ${b.year} 年 ${b.month} 月 ${b.day} 日`;
  if (a.month !== b.month) return `${date} 至 ${b.month} 月 ${b.day} 日`;
  if (a.day === b.day) return `${date} · ${a.weekday} ${localTime(start, zone)}`;
  return `${a.month} 月 ${a.day}–${b.day} 日 · ${a.weekday}至${b.weekday}`;
}

export function countdown(home: MemberHome) {
  if (home.status === "cancelled") return "活动已取消";
  if (home.ended) return "活动已结束";
  if (home.poster.time_pending) return "报名中";
  if (home.phase_gap) return "等待下一阶段";
  const seconds = home.main.remaining_seconds;
  if (seconds === null) return "";
  if (seconds <= 60) return "即将切换";
  const minutes = Math.ceil(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return `还剩 ${Math.ceil(hours / 24)} 天`;
  const count = [hours && `${hours} 小时`, minutes % 60 && `${minutes % 60} 分`];
  return "还剩 " + count.filter(Boolean).join(" ");
}

export function refreshDelay(home: MemberHome) {
  const schedule = home.schedule;
  const times: Array<string | null | undefined> = [
    home.next_phase_at,
    home.poster.starts_at,
    home.poster.ends_at,
  ];
  if (schedule.mode === "current") times.push(schedule.current.ends_at, schedule.next?.starts_at);
  if (schedule.mode === "upcoming") times.push(schedule.upcoming[0]?.starts_at);
  if (schedule.mode === "break") times.push(schedule.next?.starts_at);
  for (const slot of home.slots) {
    times.push(slot.activity?.opens_at, slot.activity?.closes_at);
  }
  const now = Date.parse(home.as_of);
  const upcoming = times
    .flatMap((stamp) => (stamp ? [Date.parse(stamp) - now] : []))
    .filter((ms) => ms > 0);
  return Math.min(30_000, ...upcoming) + 250;
}
