export function localTime(value: string, zone: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: zone,
    day: "numeric",
    month: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}
