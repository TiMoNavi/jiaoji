import { availableToBuilder } from "../interview-policy";
import { checkTextEdit, requireProfileBlock } from "../editor-policy";
import type { OperationOf, Proposal } from "./session";
import { OpError, type Draft } from "../types";
import { NOTE_LIKE, autoText, labelKey } from "../labels";
import { rowFor, settle, touch, validateItem } from "../facts";
import type { ProfileRuntime } from "../runtime";
import { containsContact, quoteIsVerbatim, touchesOffer } from "../../model";
import { place } from "../layout";

function rejectDuplicate(op: OperationOf<"add">, data: Record<string, unknown>, draft: Draft) {
  // 同一个项目、同一份“能给”不要写两条：补充说明改写原来那条的描述（set）。试跑里“城市噪声地图”被 add 了两次
  const key = labelKey(op.block, data);
  const twin =
    key &&
    [...draft.rows.values()].find(
      (r) =>
        r.status !== "withdrawn" &&
        r.blockType === op.block &&
        labelKey(r.blockType, r.data as Record<string, unknown>) === key,
    );
  if (twin && !availableToBuilder(twin))
    throw new OpError("conflict", "这项内容已存在，请本人在页面上更新");
  if (twin)
    throw new OpError(
      "conflict",
      `已经有同名的「${key}」（${twin.id}）。补充内容用 set 改它的 ${op.block === "experience" ? "details" : "description"}，不要再 add 一条`,
    );
}

async function requestedAudience({ proposer, notes, verbatim }: Proposal, op: OperationOf<"add">) {
  // 可见范围由本人决定：模型自己收紧（试跑里它给封面都写了“仅同场”）会让页面对外一片空白。没有本人原话撑着就按默认
  let audience = op.audience;
  if (
    audience &&
    proposer.actor === "ai" &&
    !(RESTRICT.test(op.quote ?? "") && (await verbatim(op.quote)))
  ) {
    notes.push(
      "没有本人要求收紧的原话，可见范围按默认保存；不要自己收紧可见范围，他说了“只给部分人看”再带上那句原话",
    );
    audience = undefined;
  }
  return audience;
}

function newText({ notes }: Proposal, op: OperationOf<"add">, data: Record<string, unknown>) {
  let text = op.text;
  if (NOTE_LIKE.test(text) || text.trim().length < 4) {
    text = autoText(op.block, data as Record<string, unknown>);
    notes.push("text 要写这条事实本身，不是“补充…”这样的修改说明，已按内容自动生成");
  }
  return text;
}

async function addedRow(proposal: Proposal, op: OperationOf<"add">, data: Record<string, unknown>) {
  const { userId, proposer, eventId, now } = proposal;
  const audience = await requestedAudience(proposal, op);
  const text = newText(proposal, op, data);
  const row = rowFor(userId, op.block, data, text, {
    eventId: op.scope === "global" ? null : eventId,
    audience,
    origin: op.origin,
    src:
      op.src ??
      (proposer.turn !== undefined
        ? { kind: "interview", turn: proposer.turn }
        : { kind: "interview" }),
    quote: op.quote?.slice(0, 200),
    by: proposer.actor,
    now,
  });
  if (op.ai_use) row.aiUse = row.aiUse.filter((use) => op.ai_use?.some((item) => item === use));
  return row;
}

function hasEvidence(block: string, data: Record<string, unknown>) {
  return block === "offers" && Array.isArray(data.backedBy) && data.backedBy.length > 0;
}

export async function addFact(
  runtime: ProfileRuntime,
  proposal: Proposal,
  op: OperationOf<"add">,
  index: number,
) {
  const { materialOf, draft, lens, eventId, notes, refs, verbatim, backed, advance, now, applied } =
    proposal;
  requireProfileBlock(op.block);
  checkTextEdit(op.value);
  if (op.src?.kind === "photo") throw new OpError("validation_failed", "照片请选择后再保存");
  if (containsContact(op.quote)) throw new OpError("validation_failed", "quote 里像是有联系方式");
  const { definition, data } = validateItem(op.block, op.value, op.text);
  const fromMaterial = op.origin === "material" ? materialOf(op.src) : undefined;
  if (definition.cardinality === "many") rejectDuplicate(op, data, draft);
  if (definition.eventScoped && !eventId)
    notes.push("现在没有绑定活动，这条按通用内容保存，不限定在某场活动");
  const row = await addedRow(proposal, op, data);
  place(draft, lens, row, op.place, refs);
  const note = settle(
    runtime,
    row,
    op.origin,
    op.origin === "material"
      ? Boolean(op.quote && quoteIsVerbatim(op.quote, [fromMaterial!]))
      : op.origin === "said" && (await verbatim(op.quote)),
    touchesOffer(op.block, undefined, data),
  );
  touch(draft, row, now);
  if (op.ref) refs.set(op.ref, row.id);
  if (hasEvidence(op.block, data)) backed.push(row);
  await advance(op.block, op.origin);
  applied.push({
    index,
    fact_id: row.id as never,
    ref: op.ref,
    needs_confirm: row.status !== "confirmed" || undefined,
    note: note ?? undefined,
  });
}

/** 本人要求限制可见范围的说法；模型收紧可见范围必须带这样的原话 */
const RESTRICT = /只给|仅(限|供|自己)|别让|不要让|不想让|不让|不公开|保密|私密|不要公开|只想让/u;
