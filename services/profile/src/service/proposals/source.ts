import type { SourceRef } from "@jiaoji/schema";
import { OpError } from "../types";
import { quoteIsVerbatim } from "../../model";
import type { OperationOf, Proposal } from "./session";

// 轮次来自工具委派。历史原话只有文本，没有对应消息编号，不能把当前轮冒充历史轮。
export function proposalSource(
  { proposer, spoken }: Proposal,
  op: OperationOf<"add"> | OperationOf<"set">,
): SourceRef {
  const src = op.src;
  if (op.origin === "material" && (src?.kind === "file" || src?.kind === "link")) return src;
  if (proposer.actor === "user" && src) return src;
  if (
    src &&
    (src.kind !== "interview" ||
      src.messageId !== undefined ||
      (src.turn !== undefined && src.turn !== proposer.turn))
  ) {
    throw new OpError(
      "validation_failed",
      "访谈出处由本轮对话确定，请省略 src，不能代填本人编辑或其他消息。",
    );
  }
  const latest = spoken?.[0];
  if (
    op.origin === "said" &&
    op.quote &&
    latest &&
    !quoteIsVerbatim(op.quote, [latest]) &&
    quoteIsVerbatim(op.quote, spoken)
  ) {
    return { kind: "interview" };
  }
  return proposer.turn === undefined
    ? { kind: "interview" }
    : { kind: "interview", turn: proposer.turn };
}
