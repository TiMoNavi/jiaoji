import type { Fact, ProfileData } from "@jiaoji/schema";
import { UNNAMED_OWNER, type ContactChannel } from "../context";
import { buildPageModel, type PageModel, type Section } from "../model";
import { DEFAULT_ORDER } from "./types";
import type {
  AmberCloud,
  AmberModule,
  AmberContact,
  AmberData,
  AmberImage,
  AmberInterest,
  AmberPreviewItem,
} from "./types";

/**
 * 我们的 profileData（事实 + 版式）→ Amber 渲染器要的数据。
 *
 * 这里是“选哪个模块、放什么内容”的全部规则，集中在 AmberOptions 里，要改不用动渲染器：
 * - 词块：3–5 个词才排成词块（cloudMin / cloudMax），否则退成标签行或列表；
 * - 作品：版式写 `case` 走“合作案例”（竖版海报），其余走“作品与产品”；
 * - 栏目默认标题和副标题（titles）可以整体替换，按镜头换语气；
 * - 栏目顺序（order）：默认是模板的顺序，按活动类型可以换（比如黑客松把“能给”“这次来”提前）。
 * 页面里出现什么内容由 buildPageModel 决定（已按访问者裁剪、草稿只在本人视图）；
 * 本文件不判断权限，也不读联系方式：联系渠道由调用方按访问者权限筛好后传进来（D23）。
 */
export interface AmberOptions {
  /** 词块的个数范围；seeking / ask_me 在范围内且词都够短时才排成词块 */
  cloudMin: number;
  cloudMax: number;
  /** 一个词最长几个字（词块的方块放不下长句） */
  cloudWordMax: number;
  /** 默认头像、联系面板插画的图片地址（不传用 DEFAULT_AVATAR_URLS） */
  avatarUrls?: AmberData["avatarUrls"];
  /** 是否在首页里放快捷入口 */
  shortcuts: boolean;
  /** 栏目顺序；没列出的栏目不显示 */
  order: readonly AmberModule[];
  /** 栏目默认标题 / 副标题（节点里写了就用节点的） */
  titles: Partial<Record<string, { title: string; subtitle?: string }>>;
}

export const DEFAULT_AMBER_OPTIONS: AmberOptions = {
  cloudMin: 3,
  cloudMax: 5,
  cloudWordMax: 12,
  shortcuts: true,
  order: DEFAULT_ORDER,
  titles: {
    about: { title: "关于我", subtitle: "About me" },
    links: { title: "常用链接", subtitle: "Find me online" },
    experience: { title: "工作经历", subtitle: "Experience" },
    education: { title: "教育经历", subtitle: "Education" },
    awards: { title: "奖项与证书" },
    languages: { title: "语言" },
    publications: { title: "论文" },
    talks: { title: "演讲与采访" },
    repos: { title: "开源仓库" },
    bookshelf: { title: "书影音" },
    places: { title: "地点" },
    cases: { title: "合作案例" },
    projects: { title: "作品与产品", subtitle: "A few things in progress" },
    featured: { title: "核心项目" },
    offers: { title: "我能帮你什么" },
    seeking: { title: "本场想找" },
    purpose: { title: "这次来", subtitle: "Why I\u2019m here" },
    ask_me: { title: "可以问我" },
    strengths: { title: "我擅长的事" },
    traits: { title: "我的特点" },
    stack: { title: "技能与工具" },
    collaboration: { title: "具体合作方式", subtitle: "How we can work together" },
    interests: { title: "生活与兴趣", subtitle: "Off the clock" },
    stats: { title: "一些数字", subtitle: "At a glance" },
    quote: { title: "一句话", subtitle: "In my words" },
    contact: { title: "联系我", subtitle: "Happy to connect" },
  },
};

/** 我们的积木图标名（lucide）→ Amber 自带的 23 个图标里最接近的一个；没有就不画图标 */
const ICON_OF: Record<string, string> = {
  Coffee: "coffee",
  CupSoda: "coffee",
  Plane: "plane",
  Mountain: "plane",
  Map: "plane",
  Camera: "camera",
  Film: "camera",
  Video: "camera",
  Music: "music",
  Disc3: "music",
  Headphones: "music",
  Guitar: "music",
  Utensils: "food",
  CookingPot: "food",
  Mic: "mic",
  Presentation: "presentation",
  Calendar: "calendar",
  Layers: "layers",
  Handshake: "handshake",
  Heart: "heart",
  Wrench: "tool",
  Store: "store",
};
export function amberIcon(name?: string): string | undefined {
  if (!name) return undefined;
  const key = name.replace(/(^|[-_ ])(\w)/g, (_, __, c: string) => c.toUpperCase());
  return ICON_OF[key] ?? ICON_OF[name];
}

export interface AdapterContext {
  owner: ProfileData["owner"];
  mediaUrl: (mediaId: string) => string;
  ownerView: boolean;
  channels: ContactChannel[];
}

type Ref =
  | { src?: string; mediaId?: string; alt?: string; position?: string; fit?: "cover" | "contain" }
  | undefined;

function imageOf(ref: Ref, ctx: AdapterContext): AmberImage | undefined {
  if (!ref) return undefined;
  const src = ref.src ?? (ref.mediaId ? ctx.mediaUrl(ref.mediaId) : undefined);
  if (!src) return undefined;
  return { src, alt: ref.alt ?? "", position: ref.position, fit: ref.fit };
}

const d = <T>(f: Fact) => f.data as T;
const sectionsOf = (model: PageModel, type: string) =>
  model.sections.filter((s) => s.node.type === type);
const factsOf = (model: PageModel, type: string) => sectionsOf(model, type).flatMap((s) => s.facts);
const titleOf = (s: Section | undefined, key: string, o: AmberOptions) => ({
  title: s?.node.title || o.titles[key]?.title || "",
  subtitle: s?.node.subtitle || o.titles[key]?.subtitle,
});

/**
 * 描述类字段没填时，用事实的原文补上，页面上不至于只剩一行标题。
 * 原文常以“标题：”开头，去掉重复的前缀；和标题一样、或只剩标点的不要。
 */
function bodyOf(f: Fact, ...titles: Array<string | undefined>): string | undefined {
  let t = (f.text ?? "").trim();
  for (const title of titles) {
    if (!title) continue;
    if (t === title) return undefined;
    if (t.startsWith(title)) t = t.slice(title.length).replace(/^[\s:：,，、;；—–-]+/u, "");
  }
  return t.length > 1 ? t : undefined;
}

/** 一行说明里的每一段都已经在上面显示过了（“（本科）｜软件工程｜2013–2017”），就不再重复 */
function redundantLine(line: unknown, shown: string): boolean {
  if (typeof line !== "string") return false;
  const parts = line
    .split(/[｜|·,，、\s]+/u)
    .map((x) => x.replace(/[()（）]/g, ""))
    .filter(Boolean);
  return parts.length > 0 && parts.every((x) => shown.includes(x));
}

/** 经历的原文常是“2021-07 至今，某公司后端工程师，负责订单与结算方向。”：拆出时间，其余去掉和角色重复的部分 */
const PERIOD_AT_START =
  /^\s*(\d{4}(?:\s?[-./年]\s?\d{1,2}月?)?)\s*(?:[–—~～-]|至|到)\s*(\d{4}(?:\s?[-./年]\s?\d{1,2}月?)?|至今|现在|今)\s*[，,、：:;； ]*/u;
function experienceFallback(f: Fact, title: string): { period?: string; detail?: string } {
  let t = (f.text ?? "").trim();
  let period: string | undefined;
  const m = PERIOD_AT_START.exec(t);
  if (m) {
    const from = m[1]!.replace(/\s/g, "");
    period = /^\d/.test(m[2]!) ? `${from}–${m[2]!.replace(/\s/g, "")}` : `${from} 至今`;
    t = t.slice(m[0].length);
  }
  t = t.replace(title, "");
  t = t.replace(/^[\s，,、：:;；。·\-—–]+|[\s，,、：:;；·\-—–]+$/gu, "");
  return { period, detail: [...t].length >= 4 ? t : undefined };
}

const updatedText = (iso?: string) => {
  if (!iso) return undefined;
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? undefined : `${t.getUTCMonth() + 1}月${t.getUTCDate()}日修改`;
};

const SHORTCUTS = [
  { id: "about", title: "关于我", note: "我是谁", icon: "user" },
  { id: "experience", title: "工作经历", note: "我能做什么", icon: "briefcase" },
  { id: "products", title: "作品与产品", note: "正在做的事", icon: "store" },
  { id: "contact", title: "联系我", note: "选择联系入口", icon: "mail" },
];

const LEVEL = { learning: "在学", working: "在用", strong: "擅长" } as const;

export function toAmberData(
  profile: ProfileData,
  ctx: AdapterContext,
  options: Partial<AmberOptions> = {},
  model: PageModel = buildPageModel(profile),
): AmberData {
  const o: AmberOptions = {
    ...DEFAULT_AMBER_OPTIONS,
    ...options,
    titles: { ...DEFAULT_AMBER_OPTIONS.titles, ...options.titles },
  };
  const name = profile.owner.displayName === UNNAMED_OWNER ? "" : profile.owner.displayName;
  const data: AmberData = { name, avatarUrls: o.avatarUrls };

  /* 封面 + 首页 */
  const cover = factsOf(model, "cover")[0];
  if (cover) {
    const c = d<{ greeting?: string; headline: string; motto?: string; intro?: string }>(cover);
    data.cover = {
      greeting: c.greeting ?? "Hello,",
      introduction: c.headline,
      motto: c.motto,
      mesh: true,
    };
    data.opening = {
      title: name ? `我是${name}，很高兴认识你！` : "很高兴认识你！",
      updated: updatedText(profile.meta.updatedAt),
      introduction: c.intro,
      // 只有一个目标时，封面后的单格导航会重复栏目标题并占满一行。
      shortcuts: o.shortcuts
        ? SHORTCUTS.filter((shortcut) => sectionsOf(model, shortcut.id).length > 0).length > 1
          ? SHORTCUTS
          : undefined
        : undefined,
    };
  }

  /* 关于我 */
  const aboutSection = sectionsOf(model, "about")[0];
  if (aboutSection) {
    const aboutFacts = factsOf(model, "about");
    const items = aboutFacts.map((f) => d<Record<string, unknown> & { kind: string }>(f));
    const nowText = aboutFacts[items.findIndex((i) => i.kind === "now")]?.text;
    const portrait = imageOf((aboutSection.props.portrait as Ref) ?? ctx.owner.avatar, ctx);
    const bios = items.filter((i) => i.kind === "bio").map((i) => String(i.text));
    const now = items.find((i) => i.kind === "now") as
      { title?: string; position: string; paragraphs?: string[] } | undefined;
    const short = bios.length === 1 && [...bios[0]!].length <= 30;
    const t = titleOf(aboutSection, "about", o);
    data.about = {
      ...t,
      portrait: portrait ?? null,
      bioTitle: short ? bios[0] : undefined,
      bioText: short ? undefined : bios,
      facts: items
        .filter((i) => i.kind === "info")
        .map((i) => [String(i.label), String(i.value)] as [string, string]),
      current: now
        ? {
            title: now.title ?? "现在在做什么",
            role: /^\s*now\s*$/i.test(now.position) ? undefined : now.position,
            paragraphs: now.paragraphs?.length
              ? now.paragraphs
              : nowText && nowText !== now.position
                ? [nowText]
                : [],
          }
        : undefined,
      tags: items.flatMap((i) => (i.kind === "tags" ? (i.tags as string[]) : [])),
      motto: items.find((i) => i.kind === "motto")?.motto as string | undefined,
    };
  }

  /* 常用链接 */
  const links = sectionsOf(model, "links")[0];
  if (links) {
    data.social = {
      ...titleOf(links, "links", o),
      items: links.facts.map((f) => {
        const x = d<{ title: string; href: string; description?: string; preview?: Ref }>(f);
        return {
          title: x.title,
          href: x.href,
          note: x.description ?? bodyOf(f, x.title),
          image: imageOf(x.preview, ctx),
        };
      }),
    };
  }

  /* 词块与词块式的列表：strengths / traits / seeking / ask_me */
  const clouds: AmberCloud[] = [];
  const lists: NonNullable<AmberData["lists"]> = [];
  const short = (words: string[]) =>
    words.length >= o.cloudMin &&
    words.length <= o.cloudMax &&
    words.every((w) => [...w].length <= o.cloudWordMax);
  for (const [type, id, label, icon] of [
    ["strengths", "strengths", "能力关键词", "strengths"],
    ["traits", "traits", "个人特点关键词", "heart"],
  ] as const) {
    const s = sectionsOf(model, type)[0];
    if (!s) continue;
    clouds.push({
      id,
      title: titleOf(s, type, o).title,
      label,
      icon,
      words: s.facts.map((f) => ({
        text: d<{ word: string }>(f).word,
        note: d<{ note?: string }>(f).note,
      })),
    });
  }
  const seeking = sectionsOf(model, "seeking")[0];
  if (seeking) {
    const titles = seeking.facts.map((f) => d<{ title: string }>(f).title);
    const t = titleOf(seeking, "seeking", o);
    if (short(titles)) {
      clouds.push({
        id: "seeking",
        title: t.title,
        label: "本场想认识的人",
        icon: "handshake",
        words: seeking.facts.map((f) => ({
          text: d<{ title: string }>(f).title,
          note: d<{ detail?: string }>(f).detail ?? bodyOf(f, d<{ title: string }>(f).title),
        })),
      });
    } else {
      lists.push({
        id: "seeking",
        ...t,
        icon: "handshake",
        items: seeking.facts.map((f) => {
          const x = d<{ title: string; detail?: string }>(f);
          return { title: x.title, description: x.detail ?? bodyOf(f, x.title) };
        }),
      });
    }
  }
  // 这次来（D22）：一句话 + 想聊的话题；想找什么样的人属于找人模块，不写在页面上
  const purpose = sectionsOf(model, "purpose")[0];
  if (purpose) {
    lists.push({
      id: "purpose",
      ...titleOf(purpose, "purpose", o),
      icon: "handshake",
      items: purpose.facts.map((f) => {
        const x = d<{ statement: string; topics?: string[] }>(f);
        return {
          title: x.statement,
          description: x.topics?.length ? x.topics.join("、") : undefined,
        };
      }),
    });
  }
  const ask = sectionsOf(model, "ask_me")[0];
  if (ask) {
    const items = ask.facts.map((f) => d<{ question: string; hint?: string; topic?: string }>(f));
    const t = titleOf(ask, "ask_me", o);
    if (items.every((i) => i.topic) && short(items.map((i) => i.topic!))) {
      clouds.push({
        id: "ask-me",
        title: t.title,
        label: "聊天话题",
        icon: "coffee",
        words: items.map((i) => ({ text: i.topic!, note: i.question })),
      });
    } else {
      lists.push({
        id: "ask-me",
        ...t,
        icon: "coffee",
        items: items.map((i) => ({ title: i.question, description: i.hint })),
      });
    }
  }
  if (clouds.length) data.clouds = clouds;

  /* 经历 */
  const exp = sectionsOf(model, "experience")[0];
  if (exp) {
    data.experience = {
      ...titleOf(exp, "experience", o),
      entries: factsOf(model, "experience").map((f) => {
        const x = d<{
          period?: string;
          start?: string;
          location?: string;
          title: string;
          details?: Array<string | Array<string | { emphasis: string }>>;
          resources?: string;
          image?: Ref;
        }>(f);
        const fallback = x.details?.length && x.period ? {} : experienceFallback(f, x.title);
        return {
          period: x.period ?? fallback.period,
          start: x.start,
          location: x.location,
          title: x.title,
          details: (x.details?.length
            ? x.details
            : fallback.detail
              ? [fallback.detail]
              : []
          ).filter((l) => !redundantLine(l, `${x.title} ${x.period ?? fallback.period ?? ""}`)),
          resources: x.resources,
          image: imageOf(x.image, ctx),
        };
      }),
    };
  }

  /* 作品：版式 case → 合作案例（竖版海报），其余 → 作品与产品 */
  for (const s of sectionsOf(model, "projects")) {
    const items: AmberPreviewItem[] = s.facts.map((f) => {
      const x = d<{
        title: string;
        note?: string;
        description?: string;
        href?: string;
        image?: Ref;
      }>(f);
      return {
        title: x.title,
        note: x.note,
        description: x.description ?? (x.note ? undefined : bodyOf(f, x.title)),
        href: x.href,
        image: imageOf(x.image, ctx),
      };
    });
    if (s.node.variant === "case") {
      data.cases = {
        title: s.node.title ?? o.titles.cases!.title,
        subtitle: s.node.subtitle,
        items,
      };
    } else {
      if (
        s.node.variant === "product" &&
        items.length > 1 &&
        items[0]!.image &&
        items[0]!.description
      )
        items[0]!.featured = true;
      data.products = { ...titleOf(s, "projects", o), items };
    }
  }

  /* 教育经历：沿用工作经历的时间线 */
  const edu = sectionsOf(model, "education")[0];
  if (edu) {
    data.education = {
      ...titleOf(edu, "education", o),
      entries: factsOf(model, "education").map((f) => {
        const x = d<{
          school?: string;
          major?: string;
          degree?: string;
          period?: string;
          start?: string;
          details?: string[];
        }>(f);
        return {
          period: x.period,
          start: x.start,
          title: x.school ?? x.major ?? x.degree ?? "学习经历",
          role:
            (x.school ? [x.major, x.degree] : x.major ? [x.degree] : [])
              .filter(Boolean)
              .join(" · ") || undefined,
          details: (x.details ?? (bodyOf(f) ? [bodyOf(f)!] : [])).filter(
            (l) =>
              !redundantLine(
                l,
                `${x.school ?? ""} ${x.major ?? ""} ${x.degree ?? ""} ${x.period ?? ""} ${x.start ?? ""}`,
              ),
          ),
        };
      }),
    };
  }

  /* 其余小模块：论文、演讲、仓库、奖项、语言、书影音、地点，都用“具体合作方式”的列表版式（每条一个标题、一行副题、一句说明） */
  const KIND = {
    award: "奖项",
    certificate: "证书",
    talk: "演讲",
    podcast: "播客",
    interview: "采访",
    book: "书",
    film: "电影",
    music: "音乐",
    other: "",
  } as const;
  const dot = (...parts: Array<string | undefined>) =>
    parts.filter(Boolean).join(" · ") || undefined;
  const small: Array<[string, string, (f: Fact) => AmberInterest]> = [
    [
      "awards",
      "strengths",
      (f) => {
        const x = d<{
          title: string;
          kind: keyof typeof KIND;
          issuer?: string;
          date?: string;
          note?: string;
        }>(f);
        return { title: x.title, note: dot(KIND[x.kind], x.issuer, x.date), description: x.note };
      },
    ],
    [
      "publications",
      "study",
      (f) => {
        const x = d<{
          title: string;
          venue?: string;
          year?: string;
          authorship?: string;
          href?: string;
        }>(f);
        return { title: x.title, note: dot(x.venue, x.year, x.authorship), href: x.href };
      },
    ],
    [
      "talks",
      "presentation",
      (f) => {
        const x = d<{
          title: string;
          kind: keyof typeof KIND;
          event?: string;
          date?: string;
          href?: string;
        }>(f);
        return { title: x.title, note: dot(KIND[x.kind], x.event, x.date), href: x.href };
      },
    ],
    [
      "repos",
      "layers",
      (f) => {
        const x = d<{
          name: string;
          description?: string;
          language?: string;
          contribution?: string;
          href: string;
        }>(f);
        return {
          title: x.name,
          note: dot(x.language),
          description:
            [x.description, x.contribution && `我做的：${x.contribution}`]
              .filter(Boolean)
              .join(" ") || undefined,
          href: x.href,
        };
      },
    ],
    [
      "languages",
      "user",
      (f) => {
        const x = d<{ language: string; level?: string; note?: string }>(f);
        return { title: x.language, note: x.level, description: x.note };
      },
    ],
    [
      "bookshelf",
      "music",
      (f) => {
        const x = d<{ title: string; kind: keyof typeof KIND; by?: string; note?: string }>(f);
        return { title: x.title, note: dot(KIND[x.kind], x.by), description: x.note };
      },
    ],
    [
      "places",
      "plane",
      (f) => {
        const x = d<{ name: string; note?: string }>(f);
        return { title: x.name, description: x.note };
      },
    ],
  ];
  for (const [type, icon, make] of small) {
    const s = sectionsOf(model, type)[0];
    if (!s) continue;
    lists.push({ id: type, ...titleOf(s, type, o), icon, items: factsOf(model, type).map(make) });
  }

  /* 核心项目：模板一页只有一个，取第一条 */
  const featured = factsOf(model, "featured")[0];
  if (featured) {
    const x = d<{
      name: string;
      lead?: string;
      position?: string;
      description?: string;
      href?: string;
      image?: Ref;
      stats?: Array<{ value: string; label: string; basis?: string }>;
    }>(featured);
    data.featuredProject = {
      ...titleOf(sectionsOf(model, "featured")[0], "featured", o),
      name: x.name,
      lead: x.lead,
      role: x.position,
      description: x.description,
      href: x.href,
      image: imageOf(x.image, ctx),
      stats: (x.stats ?? []).map(
        (s) => [s.value, s.basis ? `${s.label} · ${s.basis}` : s.label] as [string, string],
      ),
    };
  }

  /* 能给 */
  const offers = sectionsOf(model, "offers")[0];
  if (offers) {
    lists.push({
      id: "offers",
      ...titleOf(offers, "offers", o),
      icon: "handshake",
      items: offers.facts.map((f): AmberInterest => {
        const x = d<{ title: string; description?: string; backedBy?: string[] }>(f);
        // 每条“能给”标明依据（来自哪段经历或作品），让人看得出不是空话；读者看不到的事实不会出现在这里
        const basis = (x.backedBy ?? [])
          .map((id) => model.factIndex.get(id))
          .map((b) => {
            if (!b) return undefined;
            if (b.block === "experience" || b.block === "projects")
              return d<{ title: string }>(b).title;
            return undefined;
          })
          .filter((t): t is string => !!t);
        return {
          title: x.title,
          description: x.description ?? bodyOf(f, x.title),
          note: basis.length ? `依据：${basis.join("、")}` : undefined,
        };
      }),
    });
  }
  if (lists.length) data.lists = lists;

  /* 合作方式 */
  const collab = sectionsOf(model, "collaboration")[0];
  if (collab) {
    data.collaboration = {
      ...titleOf(collab, "collaboration", o),
      items: collab.facts.map((f): AmberInterest => {
        const x = d<{ title: string; note?: string; description?: string; icon?: string }>(f);
        return {
          title: x.title,
          note: x.note,
          description: x.description,
          icon: amberIcon(x.icon),
        };
      }),
    };
  }

  /* 技能与工具 */
  const stack = sectionsOf(model, "stack")[0];
  if (stack) {
    data.stack = {
      title: titleOf(stack, "stack", o).title,
      rows: stack.facts.map((f) => {
        const x = d<{ group: string; items: Array<{ name: string; level?: keyof typeof LEVEL }> }>(
          f,
        );
        return [
          x.group,
          x.items.map((i) => (i.level ? `${i.name}（${LEVEL[i.level]}）` : i.name)).join("、"),
        ] as [string, string];
      }),
    };
  }

  /* 文本 */
  const texts = sectionsOf(model, "text");
  if (texts.length) {
    data.text = texts.flatMap((s) =>
      s.facts.map((f) => ({
        id: `text-${f.id.slice(-6)}`,
        title: s.node.title,
        markdown: d<{ markdown: string }>(f).markdown,
      })),
    );
  }

  /* 数字、引言 */
  const stats = sectionsOf(model, "stats")[0];
  if (stats) {
    data.stats = {
      ...titleOf(stats, "stats", o),
      items: stats.facts.map((f) => d<{ value: string; label: string; basis?: string }>(f)),
    };
  }
  const quote = sectionsOf(model, "quote")[0];
  if (quote) {
    const x = d<{ text: string; by?: string; source?: string }>(quote.facts[0]!);
    data.quote = {
      ...titleOf(quote, "quote", o),
      text: x.text,
      by: [x.by, x.source].filter(Boolean).join(" · ") || undefined,
    };
  }

  /* 联系我：渠道由调用方按访问者权限筛好 */
  const contact = sectionsOf(model, "contact")[0];
  if (contact) {
    const p = contact.props as {
      headline?: string;
      description?: string;
      topics?: string[];
      avatar?: Ref;
    };
    const qr: AmberContact["qrCodes"] = [];
    const contactLinks: AmberContact["links"] = [];
    for (const ch of ctx.channels) {
      const image = imageOf(ch.qr, ctx);
      if (image)
        qr.push({ title: ch.label, image: { ...image, alt: image.alt || `${ch.label}二维码` } });
      else if (ch.href) contactLinks.push({ title: ch.label, href: ch.href });
      else if (ch.kind === "email" && ch.value)
        contactLinks.push({ title: `${ch.label}：${ch.value}`, href: `mailto:${ch.value}` });
      else if (ch.kind === "phone" && ch.value)
        contactLinks.push({ title: `${ch.label}：${ch.value}`, href: `tel:${ch.value}` });
      else if (ch.value) contactLinks.push({ title: `${ch.label}：${ch.value}` });
      else contactLinks.push({ title: ch.note ? `${ch.label}（${ch.note}）` : ch.label });
    }
    const empty = qr.length === 0 && contactLinks.length === 0;
    // 访客看到的页面里，没有联系方式就没有这一栏；本人视图里留着，提示去哪里填
    if (!empty || ctx.ownerView)
      data.contact = {
        ...titleOf(contact, "contact", o),
        headline: p.headline ?? (qr.length ? "想聊合作，直接扫码" : "想认识我？"),
        headlineWithoutCodes: p.headline ?? "想认识我？",
        topics: p.topics?.length ? p.topics : undefined,
        description:
          p.description ??
          (empty
            ? ctx.ownerView
              ? "还没有设置联系方式。在联系方式面板里添加后，这里会按你设的范围显示。"
              : "联系方式由本人决定对谁可见。"
            : undefined),
        // 联系面板的插画：本人在版式里指定了就用，否则用统一的“Hi!”插画（不拿本人照片顶替）
        avatar: imageOf(p.avatar, ctx) ?? null,
        qrCodes: qr,
        links: contactLinks,
      };
  }

  /* 生活与兴趣：照片墙 + 兴趣列表。没有照片墙时，兴趣自带的照片补进来 */
  const gallery = factsOf(model, "gallery");
  const interests = sectionsOf(model, "interests")[0];
  if (gallery.length || interests) {
    const interestFacts = interests?.facts ?? [];
    const photos = gallery.map((f) => {
      const x = d<{ image: Ref; caption?: string }>(f);
      return { ...imageOf(x.image, ctx)!, caption: x.caption };
    });
    if (!gallery.length) {
      for (const f of interestFacts) {
        const x = d<{ title: string; photo?: Ref }>(f);
        const img = imageOf(x.photo, ctx);
        if (img) photos.push({ ...img, caption: x.title });
      }
    }
    data.life = {
      ...titleOf(interests, "interests", o),
      photos: photos.filter((p) => p.src),
      interests: interestFacts.map((f): AmberInterest => {
        const x = d<{ title: string; note?: string; description?: string; icon?: string }>(f);
        return {
          title: x.title,
          note: x.note,
          description: x.description ?? (x.note ? undefined : bodyOf(f, x.title)),
          icon: amberIcon(x.icon),
        };
      }),
    };
  }

  /* 草稿：本人视图里，每个栏目标出还有几条没确认（访客视图的事实里本来就没有草稿） */
  if (model.ownerView) {
    const drafts: Record<string, number> = {};
    const add = (key: string, s: Section) => {
      const n = s.facts.filter((f) => f.status === "draft").length;
      if (n) drafts[key] = (drafts[key] ?? 0) + n;
    };
    for (const s of model.sections) {
      switch (s.node.type) {
        case "cover":
          add("cover", s);
          break;
        case "links":
          add("social", s);
          break;
        case "projects":
          add(s.node.variant === "case" ? "cases" : "products", s);
          break;
        case "featured":
          add("featured-project", s);
          break;
        case "interests":
        case "gallery":
          add("life", s);
          break;
        case "ask_me":
          add("ask-me", s);
          break;
        case "text":
          for (const f of s.facts) if (f.status === "draft") drafts[`text-${f.id.slice(-6)}`] = 1;
          break;
        default:
          add(s.node.type, s);
      }
    }
    for (const c of data.clouds ?? []) {
      c.draft = drafts[c.id];
      delete drafts[c.id];
    }
    if (Object.keys(drafts).length) data.drafts = drafts;
  }
  return data;
}
