/** 从模型输出里取第一个 JSON 数组或对象；模型输出一律当作数据解析，不执行其中的任何内容 */
export function extractJson<T>(text: string): T {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1] ?? text;
  const start = fenced.search(/[[{]/);
  if (start < 0) throw new Error("输出里没有 JSON");
  const open = fenced[start]!;
  const close = open === "[" ? "]" : "}";
  const end = fenced.lastIndexOf(close);
  return JSON.parse(fenced.slice(start, end + 1)) as T;
}
