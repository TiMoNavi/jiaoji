/**
 * 渲染模型：把（已按访问者裁剪的）profileData 变成“栏目列表”。
 * 纯函数，无 React 依赖，方便做快照测试。
 *
 * 规则（06 第 4.1 节）：
 * - 本人隐藏的栏目不出现；
 * - 引用的事实找不到或已撤回（withdrawn）的，不出现；
 * - 挂事实的积木在没有可见事实时整块隐藏；不挂事实的积木（contact）保留；
 * - 访客视图里，草稿状态的事实不出现；本人视图保留草稿，并标出来。
 */
import type { Fact, LayoutNode, ProfileData } from "@jiaoji/schema";
import { getBlock } from "@jiaoji/schema";

export interface Section {
  node: LayoutNode;
  /** 标题：版式里写了就用版式的，否则用积木的默认名 */
  title: string;
  subtitle?: string;
  /** 目录和锚点用，同一页内唯一 */
  anchor: string;
  facts: Fact[];
  /** 经积木 props schema 解析后的展示参数（已补默认值） */
  props: Record<string, unknown>;
  /** 这个栏目里照片的情况：各积木据此自动选版式（有照片 / 照片少 / 没照片 …） */
  media: SectionMedia;
}

/**
 * 照片情况：
 * - rich：一半以上的条目有照片；
 * - some：有照片，但不到一半；
 * - none：一张都没有。
 * 版式名（mosaic、typographic……）是渲染层的选择，不进 schema；作者显式指定的变体优先。
 */
export interface SectionMedia {
  photos: number;
  total: number;
  mode: "rich" | "some" | "none";
}

/** 每种积木里“照片”在哪个字段 */
const PHOTO_FIELD: Record<string, string> = {
  experience: "image",
  projects: "image",
  featured: "image",
  interests: "photo",
  gallery: "image",
  links: "preview",
};

export function mediaOf(type: string, facts: Fact[]): SectionMedia {
  const field = PHOTO_FIELD[type];
  const total = facts.length;
  const photos = field ? facts.filter((f) => (f.data as Record<string, unknown>)[field]).length : 0;
  const mode = photos === 0 ? "none" : photos / Math.max(total, 1) >= 0.5 ? "rich" : "some";
  return { photos, total, mode };
}

export interface PageModel {
  sections: Section[];
  /** 事实 ID → 事实（供 offers 的 backedBy 等引用） */
  factIndex: Map<string, Fact>;
  /** 是不是本人视图（未裁剪） */
  ownerView: boolean;
}

/**
 * 栏目的默认标题。版式没写标题时由模板给，不由模型写（避免模板腔，也方便按镜头换语气）。
 * 积木自己的 label 是给编辑器用的（“能给”“外链”），读起来太像字段名。
 */
const DEFAULT_TITLES: Record<string, string> = {
  about: "关于我",
  experience: "经历",
  projects: "作品与案例",
  featured: "核心项目",
  offers: "我能帮你什么",
  seeking: "本场想找",
  purpose: "这次来",
  collaboration: "合作方式",
  interests: "兴趣",
  gallery: "照片",
  links: "在别处找到我",
  contact: "联系我",
  stats: "数字说话",
  ask_me: "可以问我",
  stack: "技能与工具",
  quote: "引言",
  strengths: "我擅长的事",
  traits: "我的特点",
};

export function buildPageModel(profile: ProfileData): PageModel {
  const ownerView = profile.meta.view === undefined || profile.meta.view === "owner";
  const factIndex = new Map<string, Fact>();
  for (const f of profile.facts) {
    if (f.status === "withdrawn") continue;
    if (!ownerView && f.status === "draft") continue;
    // fact.data 在存储里是原样的 JSON：这里按积木 schema 解析，补上默认值；不合格的事实不渲染，也不让页面崩
    const item = getBlock(f.block)?.item;
    if (!item) continue;
    const parsed = item.safeParse(f.data);
    if (!parsed.success) continue;
    factIndex.set(f.id, { ...f, data: parsed.data as Record<string, unknown> });
  }

  const sections: Section[] = [];
  for (const node of profile.layout.blocks) {
    if (node.hidden) continue;
    const def = getBlock(node.type);
    if (!def) continue;
    const facts = node.factIds.map((id) => factIndex.get(id)).filter((f): f is Fact => !!f);
    if (def.cardinality !== "none" && facts.length === 0) continue;
    const props = def.props.safeParse(node.props);
    sections.push({
      node,
      title: node.title ?? DEFAULT_TITLES[node.type] ?? def.label,
      subtitle: node.subtitle,
      anchor: `s-${node.id.slice(-8)}`,
      facts,
      props: (props.success ? props.data : {}) as Record<string, unknown>,
      media: mediaOf(node.type, facts),
    });
  }
  return { sections, factIndex, ownerView };
}

/** 取事实的 data，并按已知字段收窄类型。渲染器自己负责容错（缺字段不崩）。 */
export function dataOf<T>(fact: Fact): T {
  return fact.data as T;
}

/**
 * 封面图形旁悬浮的几个标签：优先本人写的标签，其次“能给”，最后经历里的组织。
 * 只取已有的事实原文（截短），不生成新内容。
 */
export function pickChips(model: PageModel, max = 3): string[] {
  const pool = (type: string) =>
    model.sections.filter((s) => s.node.type === type).flatMap((s) => s.facts);
  const tags = pool("about").flatMap((f) => {
    const d = f.data as { kind?: string; tags?: string[] };
    return d.kind === "tags" ? (d.tags ?? []) : [];
  });
  const offers = pool("offers").map((f) => String((f.data as { title?: string }).title ?? ""));
  const orgs = pool("experience").map((f) =>
    String((f.data as { organization?: string }).organization ?? ""),
  );
  const short = (t: string) => (t.length > 14 ? `${t.slice(0, 13)}…` : t);
  return [...tags, ...offers, ...orgs]
    .filter(Boolean)
    .map(short)
    .filter((t, i, a) => a.indexOf(t) === i)
    .slice(0, max);
}
