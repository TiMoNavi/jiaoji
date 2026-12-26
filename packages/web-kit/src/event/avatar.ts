/** 活动页里的人：没有头像照片时用名字生成的渐变圆和一个字。同一个名字每次一样。 */

const TONES = [
  ["#7b5cff", "#c35cff"],
  ["#3fa9ff", "#6a7bff"],
  ["#ff62bd", "#ff8f6b"],
  ["#20c9b3", "#3fa9ff"],
  ["#a35cff", "#ff62bd"],
  ["#8fd14f", "#20c9b3"],
] as const;

export function avatarStyle(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  const [from, to] = TONES[hash % TONES.length]!;
  return { background: `linear-gradient(135deg, ${from}, ${to})` };
}

/** 头像上的字：中文名取最后一个字，英文名取首字母 */
export function avatarText(name: string) {
  const chars = [...name.trim()];
  if (!chars.length) return "?";
  return /^[a-z]/i.test(chars[0]!) ? chars[0]!.toUpperCase() : chars[chars.length - 1]!;
}
