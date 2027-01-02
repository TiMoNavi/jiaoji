import type { ProfileFact as Fact } from "@jiaoji/schema";
import type { AmberInterest } from "../types";
import {
  bodyOf,
  contentTitle,
  factData,
  factsOf,
  sectionsOf,
  titleOf,
  type AdapterState,
} from "./shared";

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
const dot = (...parts: Array<string | undefined>) => parts.filter(Boolean).join(" · ") || undefined;
const SMALL_LISTS: Array<[string, string, (fact: Fact) => AmberInterest]> = [
  [
    "awards",
    "strengths",
    (fact) => {
      const item = factData<{
        title: string;
        kind: keyof typeof KIND;
        issuer?: string;
        date?: string;
        note?: string;
      }>(fact);
      return {
        title: item.title,
        note: dot(KIND[item.kind], item.issuer, item.date),
        description: item.note,
      };
    },
  ],
  [
    "publications",
    "study",
    (fact) => {
      const item = factData<{
        title: string;
        venue?: string;
        year?: string;
        authorship?: string;
        href?: string;
      }>(fact);
      return {
        title: item.title,
        note: dot(item.venue, item.year, item.authorship),
        href: item.href,
      };
    },
  ],
  [
    "talks",
    "presentation",
    (fact) => {
      const item = factData<{
        title: string;
        kind: keyof typeof KIND;
        event?: string;
        date?: string;
        href?: string;
      }>(fact);
      return {
        title: item.title,
        note: dot(KIND[item.kind], item.event, item.date),
        href: item.href,
      };
    },
  ],
  [
    "repos",
    "layers",
    (fact) => {
      const item = factData<{
        name: string;
        description?: string;
        language?: string;
        contribution?: string;
        href: string;
      }>(fact);
      return {
        title: item.name,
        note: dot(item.language),
        description:
          [item.description, item.contribution && `我做的：${item.contribution}`]
            .filter(Boolean)
            .join(" ") || undefined,
        href: item.href,
      };
    },
  ],
  [
    "languages",
    "user",
    (fact) => {
      const item = factData<{ language: string; level?: string; note?: string }>(fact);
      return { title: item.language, note: item.level, description: item.note };
    },
  ],
  [
    "bookshelf",
    "music",
    (fact) => {
      const item = factData<{ title: string; kind: keyof typeof KIND; by?: string; note?: string }>(
        fact,
      );
      return { title: item.title, note: dot(KIND[item.kind], item.by), description: item.note };
    },
  ],
  [
    "places",
    "plane",
    (fact) => {
      const item = factData<{ name: string; note?: string }>(fact);
      return { title: item.name, description: item.note };
    },
  ],
];

export function addSmallLists({ model, options, lists }: AdapterState) {
  for (const [type, icon, make] of SMALL_LISTS) {
    const section = sectionsOf(model, type)[0];
    if (!section) continue;
    lists.push({
      id: type,
      ...titleOf(section, type, options),
      icon,
      items: factsOf(model, type).map(make),
    });
  }
}

/* 能给 */
export function addOffers({ model, options, lists }: AdapterState) {
  const offers = sectionsOf(model, "offers")[0];
  if (offers) {
    lists.push({
      id: "offers",
      ...titleOf(offers, "offers", options),
      icon: "handshake",
      items: offers.facts.map((fact): AmberInterest => {
        const item = factData<{ title: string; description?: string; backedBy?: string[] }>(fact);
        // 每条“能给”标明依据（来自哪段经历或作品），让人看得出不是空话；读者看不到的事实不会出现在这里
        const basis = (item.backedBy ?? [])
          .map((id) => model.factIndex.get(id))
          .map((b) => {
            if (!b) return undefined;
            if (b.block === "experience" || b.block === "projects")
              return contentTitle(factData<{ title: string }>(b).title, b.text);
            return undefined;
          })
          .filter((t): t is string => !!t);
        return {
          title: item.title,
          description: item.description ?? bodyOf(fact, item.title),
          note: basis.length ? `依据：${basis.join("、")}` : undefined,
        };
      }),
    });
  }
}
