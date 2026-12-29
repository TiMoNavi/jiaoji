import type { AmberContact, AmberInterest } from "../types";
import {
  amberIcon,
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

const LEVEL = { learning: "在学", working: "在用", strong: "擅长" } as const;

function addCollaboration({ model, options, data }: AdapterState) {
  /* 合作方式 */
  const collab = sectionsOf(model, "collaboration")[0];
  if (collab) {
    data.collaboration = {
      ...titleOf(collab, "collaboration", options),
      items: collab.facts.map((fact): AmberInterest => {
        const item = factData<{
          title: string;
          note?: string;
          description?: string;
          icon?: string;
        }>(fact);
        return {
          title: item.title,
          note: item.note,
          description: item.description,
          icon: amberIcon(item.icon),
        };
      }),
    };
  }
}

function addSkills({ model, options, data }: AdapterState) {
  /* 技能与工具 */
  const stack = sectionsOf(model, "stack")[0];
  if (stack) {
    data.stack = {
      title: titleOf(stack, "stack", options).title,
      rows: stack.facts.map((fact) => {
        const item = factData<{
          group: string;
          items: Array<{ name: string; level?: keyof typeof LEVEL }>;
        }>(fact);
        return [
          item.group,
          item.items.map((i) => (i.level ? `${i.name}（${LEVEL[i.level]}）` : i.name)).join("、"),
        ] as [string, string];
      }),
    };
  }
}

function addTexts({ model, data }: AdapterState) {
  /* 文本 */
  const texts = sectionsOf(model, "text");
  if (texts.length) {
    data.text = texts.flatMap((section) =>
      section.facts.map((fact) => ({
        id: `text-${fact.id.slice(-6)}`,
        title: section.node.title,
        markdown: factData<{ markdown: string }>(fact).markdown,
      })),
    );
  }
}

function addStatsAndQuote({ model, data, options }: AdapterState) {
  /* 数字、引言 */
  const stats = sectionsOf(model, "stats")[0];
  if (stats) {
    data.stats = {
      ...titleOf(stats, "stats", options),
      items: stats.facts.map((fact) =>
        factData<{ value: string; label: string; basis?: string }>(fact),
      ),
    };
  }
  const quote = sectionsOf(model, "quote")[0];
  if (quote) {
    const item = factData<{ text: string; by?: string; source?: string }>(quote.facts[0]!);
    data.quote = {
      ...titleOf(quote, "quote", options),
      text: item.text,
      by: [item.by, item.source].filter(Boolean).join(" · ") || undefined,
    };
  }
}

function contactChannels(context: AdapterContext) {
  const qr: AmberContact["qrCodes"] = [];
  const contactLinks: AmberContact["links"] = [];
  for (const channel of context.channels) {
    const image = imageOf(channel.qr, context);
    if (image)
      qr.push({
        title: channel.label,
        image: { ...image, alt: image.alt || `${channel.label}二维码` },
      });
    else if (channel.href) contactLinks.push({ title: channel.label, href: channel.href });
    else if (channel.kind === "email" && channel.value)
      contactLinks.push({
        title: `${channel.label}：${channel.value}`,
        href: `mailto:${channel.value}`,
      });
    else if (channel.kind === "phone" && channel.value)
      contactLinks.push({
        title: `${channel.label}：${channel.value}`,
        href: `tel:${channel.value}`,
      });
    else if (channel.value) contactLinks.push({ title: `${channel.label}：${channel.value}` });
    else
      contactLinks.push({
        title: channel.note ? `${channel.label}（${channel.note}）` : channel.label,
      });
  }
  return { qr, contactLinks };
}

function addContact({ model, data, options, context }: AdapterState) {
  /* 联系我：渠道由调用方按访问者权限筛好 */
  const contact = sectionsOf(model, "contact")[0];
  const live = context.liveContact;
  if (contact || context.channels.length || live) {
    const props = (contact?.props ?? {}) as {
      headline?: string;
      description?: string;
      topics?: string[];
      avatar?: ImageReference;
    };
    const { qr, contactLinks } = contactChannels(context);
    const empty = qr.length === 0 && contactLinks.length === 0;
    // 本人预览不一定加载独立的联系渠道，不能据此判断本人是否已经填写。
    if (live || !empty || context.ownerView)
      data.contact = {
        ...titleOf(contact, "contact", options),
        headline: props.headline ?? (qr.length ? "想聊合作，直接扫码" : "想认识我？"),
        headlineWithoutCodes: props.headline ?? "想认识我？",
        topics: props.topics?.length ? props.topics : undefined,
        description:
          props.description ??
          (empty && !live ? "打开个人主页的「联系方式」，设置谁能看到你的联系信息。" : undefined),
        // 好友渠道独立授权，版式里可能没有这一栏。
        avatar: imageOf(props.avatar, context) ?? null,
        qrCodes: live?.qrCodes ?? qr,
        links: live?.links ?? contactLinks,
      };
  }
}

function addLife({ model, data, options, context }: AdapterState) {
  /* 生活与兴趣：照片墙 + 兴趣列表。没有照片墙时，兴趣自带的照片补进来 */
  const gallery = factsOf(model, "gallery");
  const interests = sectionsOf(model, "interests")[0];
  if (gallery.length || interests) {
    const interestFacts = interests?.facts ?? [];
    const photos = gallery.map((fact) => {
      const item = factData<{ image: ImageReference; caption?: string }>(fact);
      return { ...imageOf(item.image, context)!, caption: item.caption };
    });
    if (!gallery.length) {
      for (const fact of interestFacts) {
        const item = factData<{ title: string; photo?: ImageReference }>(fact);
        const img = imageOf(item.photo, context);
        if (img) photos.push({ ...img, caption: item.title });
      }
    }
    data.life = {
      ...titleOf(interests, "interests", options),
      photos: photos.filter((p) => p.src),
      interests: interestFacts.map((fact): AmberInterest => {
        const item = factData<{
          title: string;
          note?: string;
          description?: string;
          icon?: string;
        }>(fact);
        return {
          title: item.title,
          note: item.note,
          description: item.description ?? (item.note ? undefined : bodyOf(fact, item.title)),
          icon: amberIcon(item.icon),
        };
      }),
    };
  }
}

export function addFurtherDetails(state: AdapterState) {
  addCollaboration(state);
  addSkills(state);
  addTexts(state);
  addStatsAndQuote(state);
  addContact(state);
  addLife(state);
}
