/**
 * 实验台草稿 → ProfileData 的适配器（仅用于试跑：把 infra/librechat/profile-lab 里访谈写出的草稿渲染成真页面）。
 *
 * 实验台的草稿是简化结构（state.json 的 facts），字段和 packages/schema 的积木大体对齐，但有三处差别：
 * - 积木 `purpose`（这次来，D22）还没在 schema 注册：先转成 `seeking` 的形状，栏目标题写“这次来”。
 *   等 00 注册 `purpose` 后，改这里的映射和渲染器即可。
 * - 事实 ID 与积木 ID 格式一致（f_ + 8 位），但实验台没有积木 ID：版式由这里按固定顺序生成。
 * - 实验台没有受众和 AI 用途：全部按“本人自己的页面”处理，已确认的 = confirmed，其余 = draft。
 *
 * 不合格的事实不会让页面失败：它们被放进 `skipped`，带原因，供开发预览显示——
 * 这正是这一步的用处：看 Skill 写出的字段在真实渲染里够不够用。
 */
import {
  ProfileData,
  getBlock,
  type FactInput,
  type LayoutNode,
  type ProfileDataInput,
  type TemplateId,
} from "@jiaoji/schema";
import { UNNAMED_OWNER } from "./context";

export interface LabFact {
  id: string;
  block: string;
  value: Record<string, unknown>;
  text: string;
  origin?: string;
  confirmed?: boolean;
}

export interface LabState {
  eventId?: string;
  stage?: string;
  facts: LabFact[];
  updatedAt?: string;
}

export interface SkippedFact {
  id: string;
  block: string;
  reason: string;
}

export interface LabConversion {
  profile: ProfileData;
  skipped: SkippedFact[];
  /** 每种积木收到几条事实、渲染了几条（预览面板用） */
  counts: Record<string, { received: number; used: number }>;
}

/** 实验台里每个活动对应的镜头（与 events.json 一致）；未知活动按 pro */
export type LabLens = "pro" | "hackathon" | "academic" | "casual";

/** 版式里的积木顺序（对应 Amber 模板的信息顺序） */
const ORDER = [
  "cover",
  "about",
  "experience",
  "projects",
  "offers",
  "collaboration",
  "purpose",
  "interests",
  "links",
  "text",
] as const;

const ROLE: Record<string, FactInput["role"]> = {
  cover: "identity",
  experience: "evidence",
  projects: "evidence",
  offers: "offer",
  purpose: "seek",
  collaboration: "offer",
  interests: "interest",
  links: "link",
  text: "none",
};
const ABOUT_ROLE: Record<string, FactInput["role"]> = {
  info: "identity",
  now: "now",
  tags: "interest",
  bio: "identity",
  motto: "style",
};

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const blockId = (i: number) =>
  `b_LabB${ALPHABET[i % ALPHABET.length]}${ALPHABET[(i * 7) % ALPHABET.length]}`;

const FACT_ID = /^f_[23456789A-HJ-NP-Za-km-np-z]{8}$/;

/** 旧版实验台的 ID 字母表多了 o：不合 schema 的 ID 按内容确定性地换成合法的，引用（backedBy）一并换 */
function legacyIdMap(facts: LabFact[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const f of facts) {
    if (FACT_ID.test(f.id)) continue;
    let h = 2166136261;
    let out = "f_";
    for (let i = 0; i < 8; i++) {
      for (const ch of `${f.id}:${i}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
      out += ALPHABET[h % ALPHABET.length];
    }
    map.set(f.id, out);
  }
  return map;
}

const NAME_LABELS = new Set(["怎么叫我", "名字", "姓名", "称呼", "昵称"]);

/** purpose（这次来）暂用 seeking 的形状承载 */
function toSchemaShape(f: LabFact): { block: string; data: Record<string, unknown> } {
  if (f.block !== "purpose") return { block: f.block, data: f.value };
  const statement = String(f.value.statement ?? "").slice(0, 100);
  const topics = Array.isArray(f.value.topics) ? (f.value.topics as string[]) : [];
  return {
    block: "seeking",
    data: {
      title: statement,
      ...(topics.length > 0 ? { detail: topics.join(" · ") } : {}),
      status: "open",
    },
  };
}

export function labDraftToProfile(
  state: LabState,
  opts: { lens?: LabLens; displayName?: string } = {},
): LabConversion {
  const lens = opts.lens ?? "pro";
  const skipped: SkippedFact[] = [];
  const counts: LabConversion["counts"] = {};
  const bump = (block: string, used: boolean) => {
    const c = (counts[block] ??= { received: 0, used: 0 });
    c.received += 1;
    if (used) c.used += 1;
  };

  const idMap = legacyIdMap(state.facts ?? []);
  const fixId = (id: string) => idMap.get(id) ?? id;

  const facts: FactInput[] = [];
  const byBlock = new Map<string, string[]>();
  let coverTaken = false;

  for (const f of state.facts ?? []) {
    const shaped = toSchemaShape(f);
    const block = shaped.block;
    const data = Array.isArray(shaped.data.backedBy)
      ? { ...shaped.data, backedBy: (shaped.data.backedBy as string[]).map(fixId) }
      : shaped.data;
    const def = getBlock(block);
    const item = def?.item;
    if (!item) {
      skipped.push({ id: f.id, block: f.block, reason: `schema 里没有积木 ${block}` });
      bump(f.block, false);
      continue;
    }
    const parsed = item.safeParse(data);
    if (!parsed.success) {
      const why = parsed.error.issues
        .map((i) => `${i.path.join(".") || "(根)"}：${i.message}`)
        .join("；");
      skipped.push({ id: f.id, block: f.block, reason: why });
      bump(f.block, false);
      continue;
    }
    if (block === "cover") {
      // cover 只挂一条：优先已确认的，后来的丢掉
      if (coverTaken) {
        skipped.push({ id: f.id, block: f.block, reason: "封面只能有一条，已有更早的" });
        bump(f.block, false);
        continue;
      }
      coverTaken = true;
    }
    const role =
      block === "about"
        ? (ABOUT_ROLE[String((data as { kind?: string }).kind)] ?? "identity")
        : (ROLE[f.block] ?? "none");
    facts.push({
      id: fixId(f.id),
      role,
      block,
      text: f.text.slice(0, 500) || block,
      data: data,
      source: { kind: "interview" },
      status: f.confirmed ? "confirmed" : "draft",
    });
    const key = f.block;
    byBlock.set(key, [...(byBlock.get(key) ?? []), fixId(f.id)]);
    bump(f.block, true);
  }

  // 名字：取自“怎么叫我”一类的基本信息；没有就用占位
  let displayName = opts.displayName;
  if (!displayName) {
    for (const f of state.facts ?? []) {
      const v = f.value as { kind?: string; label?: string; value?: string };
      if (
        f.block === "about" &&
        v.kind === "info" &&
        v.label &&
        NAME_LABELS.has(v.label) &&
        v.value
      ) {
        displayName = v.value.slice(0, 40);
        break;
      }
    }
  }

  const blocks: LayoutNode[] = [];
  let i = 0;
  for (const type of ORDER) {
    const ids = byBlock.get(type);
    if (!ids || ids.length === 0) continue;
    const schemaType = type === "purpose" ? "seeking" : type;
    const node: Partial<LayoutNode> & Pick<LayoutNode, "id" | "type"> = {
      id: blockId(i++) as LayoutNode["id"],
      type: schemaType,
      factIds: ids as LayoutNode["factIds"],
    };
    if (type === "purpose") node.title = "这次来";
    if (type === "cover") node.props = { style: lens === "casual" ? "gradient" : "grid" };
    if (type === "experience") node.variant = "timeline";
    blocks.push(node as LayoutNode);
  }
  blocks.push({
    id: blockId(i++) as LayoutNode["id"],
    type: "contact",
    factIds: [],
    props: {},
  } as unknown as LayoutNode);

  const template: TemplateId = lens === "casual" ? "card" : "manual";
  const input: ProfileDataInput = {
    schemaVersion: 2,
    owner: { displayName: displayName ?? UNNAMED_OWNER },
    scope: "global",
    lens,
    layout: {
      template,
      theme: { name: "default", accent: "#6830db", cover: lens === "casual" ? "gradient" : "grid" },
      blocks,
    },
    facts,
  };
  return { profile: ProfileData.parse(input), skipped, counts };
}
