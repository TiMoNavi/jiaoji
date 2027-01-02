// 两种试跑使用同一套卡片。只有题目中存在、带写入动作的选项才提交到接口。
export interface AskCard {
  args: {
    card_id: string;
    questions: Array<{
      question: string;
      header?: string;
      multi?: boolean;
      options: Array<{ label: string; description?: string; writes_text?: unknown }>;
    }>;
  };
}

export interface ConfirmCard {
  args: { prompt?: string; items: Array<{ fact: unknown; text: string; quote?: string }> };
}

export interface SimulatedReply {
  ask?: Array<{ question: string; labels?: string[] }>;
  confirm?: { keep?: "all" | Array<string | number>; drop?: Array<string | number> };
  message?: string;
  done?: boolean;
}

export function describeCards(asks: AskCard[], confirms: ConfirmCard[], includeQuotes: boolean) {
  const questions = asks.map(({ args }) =>
    args.questions
      .map((item, index) => {
        const options = item.options
          .map(({ label, description }) => `「${label}」${description ? "—" + description : ""}`)
          .join("、");
        const mode = item.multi ? "可多选" : "单选";
        return `选项卡 问题${index + 1}：${item.question}（${mode}）选项：${options}`;
      })
      .join("\n"),
  );
  const confirmations = confirms.map(({ args }) => {
    const lines = args.items.map((item, index) => {
      const quote = includeQuotes && item.quote ? `（原话：${item.quote}）` : "";
      return `${index + 1}. ${item.text}${quote}`;
    });
    return `确认卡「${args.prompt ?? "请确认"}」：\n${lines.join("\n")}`;
  });
  return [...questions, ...confirmations].join("\n");
}

export function chosenAnswers(card: AskCard, reply: SimulatedReply) {
  const parts: string[] = [];
  const chosen: string[] = [];
  const answers = reply.ask ?? [];
  for (const [index, item] of card.args.questions.entries()) {
    const answer = answers.find((entry) => entry.question === item.question) ?? answers[index];
    const labels = (answer?.labels ?? []).filter((label) =>
      item.options.some((option) => option.label === label),
    );
    if (!labels.length) continue;
    chosen.push(
      ...labels.filter(
        (label) => item.options.find((option) => option.label === label)?.writes_text,
      ),
    );
    parts.push(`${item.header ?? item.question}：${labels.join("、")}`);
  }
  return { chosen, parts };
}

export function confirmation(card: ConfirmCard, reply: SimulatedReply) {
  const drop = new Set<number>((reply.confirm?.drop ?? []).map(Number));
  const selected = reply.confirm?.keep;
  const choices =
    !selected || selected === "all"
      ? card.args.items.map((_, index) => index + 1)
      : selected.map(Number);
  return { keep: choices.filter((index) => !drop.has(index)), drop };
}

export function confirmationMessage(card: ConfirmCard, keep: number[], drop: Set<number>) {
  if (!drop.size) return `这 ${keep.length} 条都对`;
  const removed = [...drop].map((index) => card.args.items[index - 1]?.text).join("；");
  return `确认了 ${keep.length} 条，这几条不要：${removed}`;
}
