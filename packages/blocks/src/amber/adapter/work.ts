import type { ProfileFact as Fact } from "@jiaoji/schema";
import type { AmberPreviewItem } from "../types";
import {
  bodyOf,
  factData,
  factsOf,
  imageOf,
  sectionsOf,
  titleOf,
  type AdapterContext,
  type AdapterState,
  type ImageReference,
} from "./shared";

// 只展示本人填过的分工与进度。团队成果、原型不能在公开版里变成个人上线作品。
const contributions = {
  individual: "个人完成",
  lead: "主导",
  core: "核心成员",
  member: "参与",
  contributor: "贡献部分",
};
const stages = {
  idea: "构想",
  prototype: "原型",
  beta: "试用版",
  launched: "已上线",
  archived: "已归档",
};
type Credit = { contribution?: keyof typeof contributions; stage?: keyof typeof stages };

function credit({ contribution, stage }: Credit, detail?: string) {
  return (
    [contribution && contributions[contribution], stage && stages[stage], detail]
      .filter(Boolean)
      .join(" · ") || undefined
  );
}

/** 一行说明里的每一段都已经在上面显示过了（“（本科）｜软件工程｜2013–2017”），就不再重复 */
function redundantLine(line: unknown, shown: string): boolean {
  if (typeof line !== "string") return false;
  const parts = line
    .split(/[｜|·,，、\s]+/u)
    .map((item) => item.replace(/[()（）]/g, ""))
    .filter(Boolean);
  return parts.length > 0 && parts.every((item) => shown.includes(item));
}

/** 经历的原文常是“2021-07 至今，某公司后端工程师，负责订单与结算方向。”：拆出时间，其余去掉和角色重复的部分 */
const PERIOD_AT_START =
  /^\s*(\d{4}(?:\s?[-./年]\s?\d{1,2}月?)?)\s*(?:[–—~～-]|至|到)\s*(\d{4}(?:\s?[-./年]\s?\d{1,2}月?)?|至今|现在|今)\s*[，,、：:;； ]*/u;
function experienceFallback(fact: Fact, title: string): { period?: string; detail?: string } {
  let t = (fact.text ?? "").trim();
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

function experienceEntry(fact: Fact, context: AdapterContext) {
  const item = factData<
    Credit & {
      period?: string;
      start?: string;
      location?: string;
      title: string;
      details?: Array<string | Array<string | { emphasis: string }>>;
      resources?: string;
      image?: ImageReference;
    }
  >(fact);
  const fallback = item.details?.length && item.period ? {} : experienceFallback(fact, item.title);
  return {
    period: item.period ?? fallback.period,
    start: item.start,
    location: item.location,
    title: item.title,
    role: credit(item),
    details: (item.details?.length
      ? item.details
      : fallback.detail
        ? [fallback.detail]
        : []
    ).filter((l) => !redundantLine(l, `${item.title} ${item.period ?? fallback.period ?? ""}`)),
    resources: item.resources,
    image: imageOf(item.image, context),
  };
}

function addExperience({ model, data, context, options }: AdapterState) {
  /* 经历 */
  const exp = sectionsOf(model, "experience")[0];
  if (exp) {
    data.experience = {
      ...titleOf(exp, "experience", options),
      entries: factsOf(model, "experience").map((fact) => experienceEntry(fact, context)),
    };
  }
}

function projectPreview(fact: Fact, context: AdapterContext): AmberPreviewItem {
  const item = factData<
    Credit & {
      title: string;
      note?: string;
      description?: string;
      href?: string;
      image?: ImageReference;
    }
  >(fact);
  return {
    title: item.title,
    note: credit(item, item.note),
    description: item.description ?? (item.note ? undefined : bodyOf(fact, item.title)),
    href: item.href,
    image: imageOf(item.image, context),
  };
}

function addProjects({ model, data, options, context }: AdapterState) {
  /* 作品：版式 case → 合作案例（竖版海报），其余 → 作品与产品 */
  for (const section of sectionsOf(model, "projects")) {
    const items = section.facts.map((fact) => projectPreview(fact, context));
    if (section.node.variant === "case") {
      data.cases = {
        title: section.node.title ?? options.titles.cases!.title,
        subtitle: section.node.subtitle,
        items: [...(data.cases?.items ?? []), ...items],
      };
    } else {
      if (
        section.node.variant === "product" &&
        items.length > 1 &&
        items[0]!.image &&
        items[0]!.description
      )
        items[0]!.featured = true;
      data.products = {
        ...titleOf(section, "projects", options),
        items: [...(data.products?.items ?? []), ...items],
      };
    }
  }
}

function educationEntry(fact: Fact) {
  const item = factData<{
    school?: string;
    major?: string;
    degree?: string;
    period?: string;
    start?: string;
    details?: string[];
  }>(fact);
  return {
    period: item.period,
    start: item.start,
    title: item.school ?? item.major ?? item.degree ?? "学习经历",
    role:
      (item.school ? [item.major, item.degree] : item.major ? [item.degree] : [])
        .filter(Boolean)
        .join(" · ") || undefined,
    details: (item.details ?? (bodyOf(fact) ? [bodyOf(fact)!] : [])).filter(
      (l) =>
        !redundantLine(
          l,
          `${item.school ?? ""} ${item.major ?? ""} ${item.degree ?? ""} ${item.period ?? ""} ${item.start ?? ""}`,
        ),
    ),
  };
}

function addEducation({ model, data, options }: AdapterState) {
  /* 教育经历：沿用工作经历的时间线 */
  const edu = sectionsOf(model, "education")[0];
  if (edu) {
    data.education = {
      ...titleOf(edu, "education", options),
      entries: factsOf(model, "education").map(educationEntry),
    };
  }
}

export function addWorkHistory(state: AdapterState) {
  addExperience(state);
  addProjects(state);
  addEducation(state);
}

/* 核心项目：模板一页只有一个，取第一条 */
export function addFeaturedProject({ model, data, context, options }: AdapterState) {
  const featured = factsOf(model, "featured")[0];
  if (featured) {
    const item = factData<
      Credit & {
        name: string;
        lead?: string;
        position?: string;
        description?: string;
        href?: string;
        image?: ImageReference;
        stats?: Array<{ value: string; label: string; basis?: string }>;
      }
    >(featured);
    data.featuredProject = {
      ...titleOf(sectionsOf(model, "featured")[0], "featured", options),
      name: item.name,
      lead: item.lead,
      role: credit(item, item.position),
      description: item.description,
      href: item.href,
      image: imageOf(item.image, context),
      stats: (item.stats ?? []).map(
        (stat) =>
          [stat.value, stat.basis ? `${stat.label} · ${stat.basis}` : stat.label] as [
            string,
            string,
          ],
      ),
    };
  }
}
