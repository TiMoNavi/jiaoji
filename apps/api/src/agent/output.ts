const INTERNAL_STATUS = "这一题先放下了，你已经往下聊了";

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
