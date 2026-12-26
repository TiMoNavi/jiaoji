/** 活动时间的显示和输入。活动都按北京时间处理。 */

const ZONE = "Asia/Shanghai";

function parts(iso: string) {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("zh-CN", {
      timeZone: ZONE,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(iso))
      .map((part) => [part.type, part.value]),
  );
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    weekday: values.weekday ?? "",
    time: `${values.hour}:${values.minute}`,
  };
}

/** date：“3月20–21日”；year：“2027 年 · 周六至周日”；hours：“周六 09:30 至周日 18:00” */
export function describeTime(start: string | null, end: string | null) {
  if (!start) return { date: "时间待定", year: "", hours: "" };
  const a = parts(start);
  const b = end ? parts(end) : a;
  const sameDay = a.year === b.year && a.month === b.month && a.day === b.day;
  if (sameDay) {
    return {
      date: `${a.month}月${a.day}日`,
      year: `${a.year} 年 · ${a.weekday}`,
      hours: end ? `${a.time} – ${b.time}` : a.time,
    };
  }
  const sameMonth = a.year === b.year && a.month === b.month;
  return {
    date: sameMonth
      ? `${a.month}月${a.day}–${b.day}日`
      : `${a.month}月${a.day}日–${b.month}月${b.day}日`,
    year: `${a.year} 年 · ${a.weekday}至${b.weekday}`,
    hours: `${a.weekday} ${a.time} 至${b.weekday} ${b.time}`,
  };
}

/** ISO 时间 → <input type="datetime-local"> 的值 */
export function toInputTime(iso: string | null) {
  if (!iso) return "";
  const p = parts(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${p.time}`;
}

export function fromInputTime(value: string) {
  return value ? `${value.slice(0, 16)}:00+08:00` : null;
}
