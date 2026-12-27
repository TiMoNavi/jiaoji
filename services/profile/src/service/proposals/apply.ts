import { availableToBuilder, builderDraft } from "../interview-policy";
import type { ProfileRuntime } from "../runtime";
import { proposalEvidence, proposalSession, type Operation, type Proposal } from "./session";
import { addFact } from "./add";
import { updateFact } from "./update";
import { acceptChoice, confirmFact, removeFact } from "./decisions";
import { addBlock, moveBlock, removeBlock, updateBlock } from "./blocks";
import type { ProposeInput, ProposeResult } from "@jiaoji/schema";
import { OpError, type ProposeContext, type DraftTransaction, type SessionRow } from "../types";
import type { UserCard } from "@jiaoji/server";
import { thinNotes } from "../../model";
import { checklistFor, lensFor, prefetchLens } from "../lens";
import { ensureSession, loadDraft, save } from "../draft";
import { seedLayout } from "../layout";

function applyOperation(runtime: ProfileRuntime, proposal: Proposal, op: Operation, index: number) {
  if (op.op === "add" || op.op === "set") {
    if (op.origin === "material") proposal.materialOf(op.src);
    else if (op.src?.kind === "file" || op.src?.kind === "link")
      throw new OpError("validation_failed", "只有经过原文核对的资料才能标注文件或链接出处");
  }
  switch (op.op) {
    case "add":
      return addFact(runtime, proposal, op, index);
    case "set":
      return updateFact(runtime, proposal, op, index);
    case "remove":
      return removeFact(proposal, op, index);
    case "confirm":
      return confirmFact(proposal, op, index);
    case "pick":
      return acceptChoice(proposal, op, index);
    case "add_block":
      return addBlock(proposal, op, index);
    case "set_block":
      return updateBlock(proposal, op, index);
    case "move_block":
      return moveBlock(proposal, op, index);
    case "remove_block":
      return removeBlock(proposal, op, index);
  }
}

async function applyOperations(runtime: ProfileRuntime, proposal: Proposal, input: ProposeInput) {
  const { rejected } = proposal;
  for (const [index, op] of input.ops.entries()) {
    try {
      await applyOperation(runtime, proposal, op, index);
    } catch (error) {
      if (!(error instanceof OpError)) throw error;
      rejected.push({ index, code: error.code, message: error.message });
    }
  }
}

function resolveEvidence({ backed, draft, resolve, notes, proposer, session }: Proposal) {
  // “能给”的 backedBy：只能指向经历或作品，找不到的忽略并说明
  for (const row of backed) {
    const data = { ...((row.data ?? {}) as Record<string, unknown>) };
    const wanted = (data.backedBy as string[] | undefined) ?? [];
    const kept: string[] = [];
    for (const ref of wanted) {
      const target = draft.rows.get(resolve(ref));
      if (
        !target ||
        (proposer.actor === "ai" && !availableToBuilder(target, session.firstStep?.materialIds))
      )
        notes.push(`backedBy 里的 ${ref} 找不到，已忽略`);
      else if (!EVIDENCE_BLOCKS.includes(target.blockType))
        notes.push(`backedBy 只能指向经历或作品，${target.id} 是 ${target.blockType}，已忽略`);
      else kept.push(target.id);
    }
    data.backedBy = kept;
    row.data = data;
    draft.changed.set(row.id, row);
  }
}

function proposalResult(
  { draft, session, applied, rejected, notes, lens }: Proposal,
  user: UserCard | null,
): ProposeResult {
  return {
    draft_version: draft.rev,
    applied,
    rejected,
    notes,
    // 这次动过的事实里内容太薄的：让模型接着问、补完，而不是留着光秃秃的标题
    thin: thinNotes(
      [...draft.changed.values()].filter((row) =>
        availableToBuilder(row, session.firstStep?.materialIds),
      ),
    ).slice(0, 8),
    checklist: checklistFor(
      builderDraft(draft, session.firstStep?.materialIds),
      session,
      lens,
      user,
    ),
  };
}

/** 把事务外的可用清单与事务内的本人选择取交集，只对本轮工具生效。 */
function sessionForBuilder(session: SessionRow, selected: string[]) {
  const step = session.firstStep;
  if (!step) return session;
  const materialIds = step.materialIds.filter((id) => selected.includes(id));
  return { ...session, firstStep: { ...step, materialIds } };
}

export async function propose(
  runtime: ProfileRuntime,
  userId: string,
  input: ProposeInput,
  proposer: ProposeContext,
): Promise<ProposeResult> {
  const { db, clock } = runtime;

  const evidence = await proposalEvidence(runtime, userId, input, proposer);
  const prefetched = await prefetchLens(runtime, userId);
  return db.transaction(async (tx) => {
    const transaction = tx as unknown as DraftTransaction;
    const saved = await ensureSession(transaction, userId, true);
    const session = proposer.actor === "ai" ? sessionForBuilder(saved, evidence.selected) : saved;
    const { eventId, lens } = await lensFor(runtime, userId, session, prefetched);
    const draft = await loadDraft(transaction, userId, runtime.selection);
    seedLayout(draft, lens);
    const now = clock();
    const actor = proposer.actor === "user" ? "user" : `ai:${proposer.runId ?? "unknown"}`;
    const proposal: Proposal = {
      userId,
      proposer,
      draft,
      session,
      lens,
      eventId,
      now,
      ...proposalSession(draft, session, proposer, evidence),
    };
    await applyOperations(runtime, proposal, input);
    resolveEvidence(proposal);
    const updated = { ...session, firstStep: saved.firstStep };
    await save(runtime, transaction, userId, draft, updated, lens, actor);
    return proposalResult(proposal, prefetched.user);
  });
}

const EVIDENCE_BLOCKS = ["experience", "projects", "featured", "education"];
