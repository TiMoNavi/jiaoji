const INTERNAL_STATUS = "这一题先放下了，你已经往下聊了";

export function conciseTurn(module: string | undefined, question: string) {
  if (module !== "people" && module !== "activity") return false;
  return !/细说|细讲|详细|详述|展开|多说|多讲|逐条|逐项|具体(?:说|讲|介绍|分析)|说细|完整(?:说|讲|介绍|列出)|in detail|elaborate/iu.test(
    question,
  );
}

/** 先按句子收尾。若模型连一句也写得过长，保留整段短语，避免从半个数字或字形切开。 */
export function conciseAnswer(text: string) {
  const chars = Array.from(text.trim());
  if (chars.length <= 80) return text.trim();
  const head = chars.slice(0, 80).join("");
  const sentence = /^.*[。！？!?\n]/su.exec(head)?.[0];
  if (sentence) return sentence.trim();
  const clause = /^.*[，；,;、]/su.exec(head)?.[0];
  if (clause) return clause.slice(0, -1).trim() + "。";
  return (
    chars
      .slice(0, 79)
      .join("")
      .replace(/[\d.:：]+$/u, "")
      .trim() + "…"
  );
}

function longestPrefixSuffix(text: string[], marker: string[]) {
  const limit = Math.min(text.length, marker.length - 1);
  for (let size = limit; size > 0; size--) {
    if (text.slice(-size).every((char, index) => char === marker[index])) return size;
  }
  return 0;
}

function findSequence(text: string[], marker: string[]) {
  outer: for (let start = 0; start <= text.length - marker.length; start++) {
    for (let offset = 0; offset < marker.length; offset++) {
      if (text[start + offset] !== marker[offset]) continue outer;
    }
    return start;
  }
  return -1;
}

/** Drop an internal conversational status if a model accidentally includes it in user-visible text. */
export function sanitizeAssistantOutput(text: string) {
  return text
    .replace(/这一题先放下了[，,\s]*你已经往下聊了[。.!！?？]?/gu, "")
    .replace(/([。！？!?])\1+/gu, "$1")
    .trim();
}

/** Stream-safe filter that holds only a short suffix so the marker can be matched across chunks. */
export class AssistantOutputFilter {
  private readonly marker = Array.from(INTERNAL_STATUS);
  private pending: string[] = [];
  private held = "";
  private skipPunctuation = false;

  push(chunk: string) {
    this.pending.push(...Array.from(chunk));
    let visible = "";
    for (;;) {
      if (this.skipPunctuation) {
        while (this.pending.length && /^[\s，,。.!！？?？]$/u.test(this.pending[0]!))
          this.pending.shift();
        if (this.pending.length) this.skipPunctuation = false;
      }
      const at = findSequence(this.pending, this.marker);
      if (at >= 0) {
        visible += this.pending.splice(0, at).join("");
        this.pending.splice(0, this.marker.length);
        this.skipPunctuation = true;
        continue;
      }
      const hold = longestPrefixSuffix(this.pending, this.marker);
      const count = this.pending.length - hold;
      if (count > 0) visible += this.pending.splice(0, count).join("");
      break;
    }
    this.held += visible;
    return visible;
  }

  flush() {
    if (this.skipPunctuation) {
      while (this.pending.length && /^[\s，,。.!！？?？]$/u.test(this.pending[0]!))
        this.pending.shift();
    }
    const tail = this.pending.join("");
    this.pending = [];
    // A truncated prefix of the internal status should not leak at end of stream either.
    const chars = Array.from(tail);
    const partial = this.marker
      .slice(0, chars.length)
      .every((char, index) => chars[index] === char);
    const visible = partial ? "" : sanitizeAssistantOutput(tail);
    this.held += visible;
    return visible;
  }

  result() {
    return sanitizeAssistantOutput(this.held);
  }
}
