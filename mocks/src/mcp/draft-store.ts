/**
 * 内存中的草稿存储 + profile.* 工具桩。
 * 供 MSW handlers、Skill 评测（22 的“工具桩”）和前端开发使用；真实实现见任务 21。
 *
 * 简化之处（真实服务需要做，这里不做）：权限判定、修订记录、冲突合并、清单计算。
 */
import type {
  CanvasOp,
  DraftDigest,
  Fact,
  DraftProfileData,
  ProfileDataInput,
  ProposeInput,
  ProposeResult,
} from "@jiaoji/schema";
import {
  AUDIENCE_RANK,
  FACT_DEFAULTS,
  DraftProfileData as ProfileDataSchema,
  ProposeInput as ProposeInputSchema,
  applyCanvasOps,
  getBlock,
  newBlockId,
  newFactId,
  parseFactData,
} from "@jiaoji/schema";

export interface DraftRecord {
  draftId: string;
  version: number;
  profile: DraftProfileData;
  /** 自上次 get_draft 以来用户的手动修改摘要 */
  userChanges: string[];
}

export class VersionConflictError extends Error {
  constructor(public readonly currentVersion: number) {
    super(`草稿版本落后，当前版本为 ${currentVersion}`);
  }
}

export class DraftStore {
  private drafts = new Map<string, DraftRecord>();

  constructor(seed: Record<string, ProfileDataInput> = {}) {
    for (const [id, p] of Object.entries(seed)) this.put(id, p);
  }

  put(draftId: string, input: ProfileDataInput): DraftRecord {
    const profile = ProfileDataSchema.parse(input);
    const record: DraftRecord = {
      draftId,
      version: profile.meta.draftVersion ?? 1,
      profile,
      userChanges: [],
    };
    this.drafts.set(draftId, record);
    return record;
  }

  get(draftId: string): DraftRecord | undefined {
    return this.drafts.get(draftId);
  }

  /** 用户在画布上的编辑：要求 base_version 等于当前版本，否则抛出 VersionConflictError */
  patch(draftId: string, baseVersion: number, ops: CanvasOp[]): DraftRecord {
    const rec = this.mustGet(draftId);
    if (baseVersion !== rec.version) throw new VersionConflictError(rec.version);
    const next = this.commit(rec, ops);
    next.userChanges.push(...ops.map(describeOp));
    return next;
  }

  /** AI 或系统写入：总是基于最新版本 */
  apply(draftId: string, ops: CanvasOp[]): DraftRecord {
    return this.commit(this.mustGet(draftId), ops);
  }

  private commit(rec: DraftRecord, ops: CanvasOp[]): DraftRecord {
    const profile = ProfileDataSchema.parse(applyCanvasOps(rec.profile, ops));
    rec.version += 1;
    rec.profile = { ...profile, meta: { ...profile.meta, draftVersion: rec.version } };
    return rec;
  }

  private mustGet(draftId: string): DraftRecord {
    const rec = this.drafts.get(draftId);
    if (!rec) throw new Error(`草稿不存在：${draftId}`);
    return rec;
  }

  /* ------------------------------ profile.* 工具桩 ------------------------------ */

  /** profile.get_draft */
  digest(draftId: string, sections?: string[]): DraftDigest {
    const rec = this.mustGet(draftId);
    const byId = new Map(rec.profile.facts.map((f) => [f.id, f]));
    const placed = new Set<string>();
    const toDigest = (f: Fact) => ({
      id: f.id,
      text: f.text,
      status: f.status,
      audience: f.audience,
      event_scoped: f.eventId !== null,
      user_edited: f.source.kind === "user_edit",
      rev: f.rev,
    });
    const blocks = rec.profile.layout.blocks
      .filter((b) => !sections || sections.includes(b.type) || sections.includes(b.id))
      .map((b) => {
        b.factIds.forEach((id) => placed.add(id));
        return {
          id: b.id,
          type: b.type,
          ...(b.title ? { title: b.title } : {}),
          hidden: b.hidden,
          user_locked: b.userLocked,
          facts: b.factIds
            .map((id) => byId.get(id))
            .filter((f): f is Fact => !!f)
            .map(toDigest),
        };
      });
    const userChanges = rec.userChanges;
    rec.userChanges = [];
    return {
      draft_version: rec.version,
      template: rec.profile.layout.template,
      blocks,
      unplaced: sections ? [] : rec.profile.facts.filter((f) => !placed.has(f.id)).map(toDigest),
      user_changes: userChanges,
    };
  }

  /**
   * profile.propose：把 ProposeOp 转成 CanvasOp 并应用。逐条校验，失败的进入 rejected。
   * 返回结果和实际应用的画布操作（MSW 用它们拼出 canvas.patch 事件）。
   */
  propose(
    draftId: string,
    rawInput: ProposeInput,
    ctx: { eventId?: string | null; now?: string } = {},
  ): { result: ProposeResult; ops: CanvasOp[] } {
    const input = ProposeInputSchema.parse(rawInput);
    const rec = this.mustGet(draftId);
    let working = rec.profile;
    const applied: ProposeResult["applied"] = [];
    const rejected: ProposeResult["rejected"] = [];
    const notes: string[] = [];
    const allOps: CanvasOp[] = [];
    const refs = new Map<string, string>();
    const resolve = (id: string) => refs.get(id) ?? id;
    const now = ctx.now ?? new Date().toISOString();

    if (
      input.base_version !== undefined &&
      input.base_version < rec.version &&
      rec.userChanges.length
    ) {
      notes.push(`用户刚手动修改了：${rec.userChanges.join("；")}。请以新内容为准。`);
    }

    input.ops.forEach((op, index) => {
      const reject = (code: ProposeResult["rejected"][number]["code"], message: string) =>
        rejected.push({ index, code, message });
      const ops: CanvasOp[] = [];
      switch (op.op) {
        case "add": {
          const def = getBlock(op.block);
          const parsed = parseFactData(op.block, op.value);
          if (!def || !parsed.success) {
            reject("validation_failed", parsed.success ? `未知积木 ${op.block}` : parsed.error);
            return;
          }
          const eventScoped = op.scope === "event" || (op.scope === undefined && def.eventScoped);
          if (eventScoped && !ctx.eventId) {
            reject("validation_failed", "当前没有活动上下文，不能写入本场内容");
            return;
          }
          const defaults = eventScoped ? FACT_DEFAULTS.seeking : FACT_DEFAULTS.confirmed;
          // AI 只能收紧受众，不能放宽
          const audience =
            op.audience && AUDIENCE_RANK[op.audience] > AUDIENCE_RANK[defaults.audience]
              ? op.audience
              : defaults.audience;
          const fact: Fact = {
            id: newFactId(),
            role: def.role,
            block: op.block,
            text: op.text,
            data: parsed.data,
            audience,
            aiUse: op.ai_use ?? [...defaults.aiUse],
            eventId: eventScoped ? (ctx.eventId ?? null) : null,
            source: op.src ?? { kind: "interview" },
            status: "draft",
            rev: 1,
            updatedAt: now,
          };
          ops.push({ op: "fact.upsert", fact });
          const targetId = op.place?.block_id ? resolve(op.place.block_id) : undefined;
          let node = working.layout.blocks.find((b) =>
            targetId ? b.id === targetId : b.type === op.block,
          );
          if (!node) {
            node = {
              id: newBlockId(),
              type: op.block,
              factIds: [],
              props: {},
              hidden: false,
              userLocked: false,
            };
          } else if (node.type !== op.block) {
            reject("validation_failed", `积木 ${node.id} 的类型是 ${node.type}`);
            return;
          }
          const factIds = [...node.factIds];
          factIds.splice(Math.min(op.place?.index ?? factIds.length, factIds.length), 0, fact.id);
          ops.push({ op: "block.upsert", node: { ...node, factIds } });
          if (op.ref) refs.set(op.ref, fact.id);
          applied.push({
            index,
            fact_id: fact.id,
            block_id: node.id,
            ...(op.ref ? { ref: op.ref } : {}),
          });
          break;
        }
        case "set": {
          const id = resolve(op.fact);
          const old = working.facts.find((f) => f.id === id);
          if (!old) return reject("not_found", `事实不存在：${op.fact}`);
          const data = op.path ? setPointer(old.data, op.path, op.value) : op.value;
          const parsed = parseFactData(old.block, data);
          if (!parsed.success) return reject("validation_failed", parsed.error);
          ops.push({
            op: "fact.upsert",
            fact: {
              ...old,
              data: parsed.data,
              text: op.text ?? old.text,
              source: op.src ?? old.source,
              rev: old.rev + 1,
              updatedAt: now,
            },
          });
          applied.push({ index, fact_id: id });
          break;
        }
        case "remove": {
          if (!working.facts.some((f) => f.id === op.fact))
            return reject("not_found", `事实不存在：${op.fact}`);
          ops.push({ op: "fact.remove", fact_id: op.fact });
          applied.push({ index, fact_id: op.fact });
          break;
        }
        case "add_block": {
          const def = getBlock(op.type);
          if (!def) return reject("validation_failed", `未知积木 ${op.type}`);
          const id = newBlockId();
          const after = op.after ? working.layout.blocks.findIndex((b) => b.id === op.after) : -1;
          ops.push({
            op: "block.upsert",
            node: {
              id,
              type: op.type,
              ...(op.variant ? { variant: op.variant } : {}),
              ...(op.title ? { title: op.title } : {}),
              factIds: [],
              props: {},
              hidden: false,
              userLocked: false,
            },
            ...(after >= 0 ? { index: after + 1 } : {}),
          });
          if (op.ref) refs.set(op.ref, id);
          applied.push({ index, block_id: id, ...(op.ref ? { ref: op.ref } : {}) });
          break;
        }
        case "set_block":
        case "move_block":
        case "remove_block": {
          const node = working.layout.blocks.find((b) => b.id === op.block_id);
          if (!node) return reject("not_found", `积木不存在：${op.block_id}`);
          if (node.userLocked) return reject("user_locked", "用户手动调整过这个积木，AI 不再改动");
          if (op.op === "remove_block") ops.push({ op: "block.remove", block_id: node.id });
          else if (op.op === "move_block")
            ops.push({ op: "block.move", block_id: node.id, index: op.index });
          else
            ops.push({
              op: "block.upsert",
              node: {
                ...node,
                ...(op.variant !== undefined ? { variant: op.variant } : {}),
                ...(op.title !== undefined ? { title: op.title } : {}),
                ...(op.hidden !== undefined ? { hidden: op.hidden } : {}),
                ...(op.props ? { props: { ...node.props, ...op.props } } : {}),
              },
            });
          applied.push({ index, block_id: node.id });
          break;
        }
      }
      const next = ProfileDataSchema.safeParse(applyCanvasOps(working, ops));
      if (!next.success) {
        applied.pop();
        reject("validation_failed", next.error.issues.map((i) => i.message).join("；"));
        return;
      }
      working = next.data;
      allOps.push(...ops);
    });

    if (allOps.length) this.apply(draftId, allOps);
    return {
      result: { draft_version: rec.version, applied, rejected, notes, thin: [] },
      ops: allOps,
    };
  }
}

function describeOp(op: CanvasOp): string {
  switch (op.op) {
    case "fact.upsert":
      return `改了“${op.fact.text}”`;
    case "fact.remove":
      return `删了事实 ${op.fact_id}`;
    case "block.upsert":
      return `调整了积木 ${op.node.title ?? op.node.type}`;
    case "block.remove":
      return `删了积木 ${op.block_id}`;
    case "block.move":
      return `移动了积木 ${op.block_id}`;
    case "layout.set":
      return "改了版式";
  }
}

/** 按 JSON Pointer 写入（返回新对象） */
function setPointer(
  data: Record<string, unknown>,
  pointer: string,
  value: unknown,
): Record<string, unknown> {
  const keys = pointer
    .split("/")
    .slice(1)
    .map((k) => k.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (keys.length === 0) return value as Record<string, unknown>;
  const root: Record<string, unknown> = structuredClone(data);
  let cur: Record<string, unknown> | unknown[] = root;
  keys.forEach((k, i) => {
    const last = i === keys.length - 1;
    const container = cur as Record<string, unknown>;
    if (last) container[k] = value;
    else {
      container[k] ??= /^\d+$/.test(keys[i + 1]!) ? [] : {};
      cur = container[k] as Record<string, unknown>;
    }
  });
  return root;
}
