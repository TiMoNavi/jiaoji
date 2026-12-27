import { availableToBuilder } from "../interview-policy";
import type { LensConfig, ProposeInput, ProposeResult } from "@jiaoji/schema";
import type { ProfileRuntime } from "../runtime";
import { OpError, type Draft, type ProposeContext, type SessionRow } from "../types";
import { materialEvidence, materialSource } from "../first-step/evidence";
import { advancedStage, metaOf, quoteIsVerbatim, type FactRow, type Origin } from "../../model";

export type Operation = ProposeInput["ops"][number];

export type OperationOf<Kind extends Operation["op"]> = Extract<Operation, { op: Kind }>;

export async function proposalEvidence(
  runtime: ProfileRuntime,
  userId: string,
  input: ProposeInput,
  proposer: ProposeContext,
) {
  // 对话记录在事务外读好：事务里不能再走另一条连接
  const spoken = proposer.userTexts ? await proposer.userTexts() : null;
  const lastSpoken = proposer.latestUserAt ? await proposer.latestUserAt() : null;
  // 来自资料的内容：资料必须是本人自己的、已解析好的；原文在事务外读好
  const wanted = new Set<string>();
  for (const op of input.ops) {
    if (
      (op.op === "add" || op.op === "set") &&
      op.origin === "material" &&
      op.src &&
      "materialId" in op.src &&
      op.src.materialId
    ) {
      wanted.add(op.src.materialId);
    }
  }
  const evidence = await materialEvidence(runtime, userId, wanted);
  return { spoken, lastSpoken, ...evidence };
}

export function proposalSession(
  draft: Draft,
  session: SessionRow,
  proposer: ProposeContext,
  evidence: Awaited<ReturnType<typeof proposalEvidence>>,
) {
  const { sources, spoken, lastSpoken } = evidence;
  const refs = new Map<string, string>();
  const applied: ProposeResult["applied"] = [];
  const rejected: ProposeResult["rejected"] = [];
  const notes: string[] = [];
  const backed: FactRow[] = [];
  const resolve = (id: string) => refs.get(id) ?? id;
  const rowOf = lookup(draft, session, proposer, resolve);
  const materialOf = materialSource(sources, session.firstStep);
  const verbatim = async (quote?: string) => (quote ? quoteIsVerbatim(quote, spoken) : false);
  const userRepliedAfter = async (at: string) => lastSpoken !== null && new Date(at) < lastSpoken;
  const { lockedByUser, advance } = proposalRules(session, proposer);
  return {
    refs,
    spoken,
    applied,
    rejected,
    notes,
    backed,
    resolve,
    rowOf,
    materialOf,
    verbatim,
    userRepliedAfter,
    lockedByUser,
    advance,
  };
}

function lookup(
  draft: Draft,
  session: SessionRow,
  proposer: ProposeContext,
  resolve: (id: string) => string,
) {
  return (id: string) => {
    const row = draft.rows.get(resolve(id));
    if (
      !row ||
      (proposer.actor === "ai" && !availableToBuilder(row, session.firstStep?.materialIds))
    )
      throw new OpError("not_found", `找不到 ${id}。先用 profile.get_draft 看一下现有的 id`);
    return row;
  };
}

function proposalRules(session: SessionRow, proposer: ProposeContext) {
  const lockedByUser = (row: FactRow) => {
    if (proposer.actor === "ai" && metaOf(row).by === "user") {
      throw new OpError("user_locked", `本人刚手动改过 ${row.id}，请以现有内容为准，不要再改回去`);
    }
  };
  const advance = async (block: string, origin: Origin) => {
    // 资料一次性导入会写进很多种积木，不代表对话走到了那里；只有对话里写进的内容推进阶段
    if (origin === "material") return;
    const to = advancedStage(session.stage, block);
    if (!to) return;
    const from = session.stage;
    session.stage = to;
    await proposer.onStage?.(from, to);
  };
  return { lockedByUser, advance };
}

export type Proposal = ReturnType<typeof proposalSession> & {
  userId: string;
  session: SessionRow;
  draft: Draft;
  lens: LensConfig;
  now: Date;
  eventId: string | null;
  proposer: ProposeContext;
};
