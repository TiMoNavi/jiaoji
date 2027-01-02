import { matchCardText, type MatchPersonCard } from "@jiaoji/schema";
import type { AmberCloud, AmberData } from "../amber/types";
import { contentTitle } from "../amber/adapter/shared";

type Story = NonNullable<MatchPersonCard["timeline"]>[number];

// 先核对整段，再考虑是否能选其中完整的一句。姓名、标签、数据口径不拆分。
export function whole(value: string | undefined, limit: number) {
  const text = matchCardText(value);
  return [...text].length <= limit ? text : "";
}

export function sentence(value: string | undefined, limit: number) {
  const text = matchCardText(value);
  if ([...text].length <= limit) return text;
  const first = whole(text.match(/^[^。！？!?]+[。！？!?]+[”’」』）】"]*/u)?.[0], limit);
  for (const [open, close] of [
    ["“", "”"],
    ["「", "」"],
    ["『", "』"],
    ["（", "）"],
  ] as const) {
    if (first.includes(open) !== first.includes(close)) return "";
  }
  return first;
}

export function labels(tags: string[] = []) {
  const visible = new Set<string>();
  let room = 20;
  for (const value of tags) {
    const tag = whole(value, room);
    if (!tag || visible.has(tag)) continue;
    visible.add(tag);
    room -= [...tag].length;
    if (visible.size === 3) break;
  }
  return [...visible];
}

function facts(name: string, card?: MatchPersonCard) {
  const rows: Array<[string, string]> = [["叫我", name]];
  const identities = card?.identity.map((line) => whole(line, 18)).filter(Boolean) ?? [];
  const identity = whole(identities.slice(0, 2).join("，"), 18) || identities[0];
  if (identity) rows.push(["身份", identity]);
  return rows;
}

export function front(name: string, avatar?: string, card?: MatchPersonCard): AmberData {
  return {
    name,
    cover: {
      greeting: "Hello,",
      introduction: sentence(card?.tagline, 42),
      mesh: true,
    },
    about: {
      title: "关于我",
      subtitle: "About me",
      portrait: avatar ? { src: avatar } : null,
      facts: facts(name, card),
      tags: labels(card?.tags),
    },
  };
}

function cloud(values: string[], interest: boolean): AmberCloud | undefined {
  const short = [...new Set(values.map((value) => whole(value, 6)).filter(Boolean))];
  if (!short.length) return;
  const title = interest ? "我喜欢" : "我擅长";
  return {
    id: interest ? "traits" : "strengths",
    title,
    label: title,
    words: short.slice(0, 5).map((text) => ({ text })),
    icon: interest ? "heart" : "store",
  };
}

function story(card: MatchPersonCard) {
  for (const row of card.timeline ?? []) {
    const original = whole(row.title, 120);
    if (!original) continue;
    const detail = whole(row.detail, 500);
    const title = contentTitle(original, detail);
    if (title) return { ...row, title, detail: detail === title ? undefined : detail };
  }
  const title = contentTitle(...card.work.map((line) => whole(line, 42)));
  if (title) return { title };
}

function experience(item?: Story): AmberData["experience"] {
  if (!item) return;
  return {
    title: "做过的事",
    subtitle: "Experience",
    entries: [
      {
        title: item.title,
        period: whole(item.period, 18),
        location: whole(item.location, 12),
        role: item.detail,
      },
    ],
  };
}

function statistics(card: MatchPersonCard) {
  const items = card.stats
    ?.filter(({ value, label, basis }) => whole(value, 12) && whole(label, 24) && whole(basis, 32))
    .slice(0, 3);
  if (items?.length) return { title: "一些数字", items };
}

function list(id: string, title: string, icon: string, lines: string[], subtitle?: string) {
  const text = lines.map((line) => sentence(line, 48)).find(Boolean);
  if (!text) return [];
  const split = text.indexOf("：");
  const item =
    subtitle && split > 0 && split < text.length - 1
      ? { title: text.slice(0, split), description: text.slice(split + 1) }
      : { title: text };
  return [{ id, title, subtitle, icon, items: [item] }];
}

function interestList(id: string, card: MatchPersonCard) {
  const items = (card.interests ?? [])
    .flatMap((row) => {
      const title = sentence(row.title, 48);
      const description = sentence(row.detail, 36);
      return title ? [{ title, description }] : [];
    })
    .slice(0, 2);
  return items.length ? [{ id: id + "-likes", title: "我喜欢", icon: "heart", items }] : [];
}

function interestCloud(card: MatchPersonCard) {
  const rows = card.interests ?? [];
  const words = cloud(
    rows.map((row) => row.title),
    true,
  );
  if ((words?.words.length ?? 0) >= 3) return words;
  if (rows.some((row) => row.detail || !whole(row.title, 6))) return;
  return words;
}

function lists(id: string, card: MatchPersonCard, strengths?: AmberCloud, interests?: AmberCloud) {
  const offers = card.offers.filter((item) => !strengths?.words.some((w) => w.text === item));
  return [
    ...list(id + "-needs", "这场想找", "coffee", card.needs),
    ...list(id + "-offers", "我能帮你", "handshake", offers, "What I offer"),
    ...(interests ? [] : interestList(id, card)),
  ];
}

export function contents(id: string, name: string, card: MatchPersonCard) {
  const strengths = cloud(card.strengths ?? [], false);
  const interests = interestCloud(card);
  const data: AmberData = {
    name,
    stats: statistics(card),
    experience: experience(story(card)),
    lists: lists(id, card, strengths, interests),
  };
  const count = [data.experience, strengths, data.stats, ...(data.lists ?? []), interests].filter(
    Boolean,
  ).length;
  const density = count < 2 ? "few" : count > 2 || (strengths && data.experience) ? "rich" : "mid";
  return { data, strengths, interests, density };
}
