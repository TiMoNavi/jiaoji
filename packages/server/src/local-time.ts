/**
 * 给模型看的时间：北京时间（和活动页面显示的一致），直接写成能说出口的中文。
 * 库里多是 UTC，模型自己换算时区和上下午都会出错，所以不交给它。
 */
const ZONE = "Asia/Shanghai";
const PARTS = new Intl.DateTimeFormat("zh-CN", {
  timeZone: ZONE,
  month: "numeric",
  day: "numeric",
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
  hourCycle: "h23",
});

function period(hour: number) {
  if (hour < 5) return "凌晨";
  if (hour < 9) return "早上";
  if (hour < 12) return "上午";
  if (hour < 13) return "中午";
  if (hour < 18) return "下午";
  return "晚上";
}

/** 例：12月25日（周五）下午3:48 */
export function spokenTime(value: string | Date): string {
  const parts = Object.fromEntries(
    PARTS.formatToParts(new Date(value)).map(({ type, value: text }) => [type, text]),
  );
  const hour = Number(parts.hour);
  const clock = `${hour > 12 ? hour - 12 : hour}:${parts.minute}`;
  return `${parts.month}月${parts.day}日（${parts.weekday}）${period(hour)}${clock}`;
}
