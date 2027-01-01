/** 核对助手的结论。没问题就放行，有问题时指出错在哪几个字，并给出改好的整段。 */
export type Verdict = { ok: true } | { ok: false; wrong: string; reply: string };

export function readVerdict(value: unknown): Verdict {
  const { ok, wrong, reply } = (value ?? {}) as Record<string, unknown>;
  if (ok === true) return { ok };
  if (ok === false && typeof reply === "string" && reply.trim())
    return { ok, wrong: typeof wrong === "string" ? wrong.trim() : "", reply: reply.trim() };
  throw new Error("核对结果格式不对");
}

/** 程序没发现问题、它又指不出错在哪几个字时，是在改文风，保留原来的话。 */
export function accept(verdict: Verdict, text: string, problem?: string) {
  return verdict.ok || (!problem && !(verdict.wrong && text.includes(verdict.wrong)));
}
