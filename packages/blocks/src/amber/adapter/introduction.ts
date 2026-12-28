import {
  bodyOf,
  factData,
  factsOf,
  imageOf,
  sectionsOf,
  titleOf,
  type AdapterState,
  type ImageReference,
} from "./shared";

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

function addCover({ data, model, profile, options }: AdapterState) {
  const { name } = data;
  /* 封面 + 首页 */
  const cover = factsOf(model, "cover")[0];
  if (cover) {
    const coverText = factData<{
      greeting?: string;
      headline: string;
      motto?: string;
      intro?: string;
    }>(cover);
    data.cover = {
      greeting: coverText.greeting ?? "Hello,",
      introduction: coverText.headline,
      motto: coverText.motto,
      mesh: true,
    };
    data.opening = {
      title: name ? `我是${name}，很高兴认识你！` : "很高兴认识你！",
      updated: updatedText(profile.meta.updatedAt),
      introduction: coverText.intro,
      // 只有一个目标时，封面后的单格导航会重复栏目标题并占满一行。
      shortcuts:
        options.shortcuts &&
        SHORTCUTS.some(
          ({ id }) =>
            id !== "about" && sectionsOf(model, id === "products" ? "projects" : id).length > 0,
        )
          ? SHORTCUTS
          : undefined,
    };
  }
}

type AboutItem = Record<string, unknown> & { kind: string };
function currentWork(items: AboutItem[], nowText?: string) {
  const now = items.find((i) => i.kind === "now") as
    { title?: string; position: string; paragraphs?: string[] } | undefined;
  if (!now) return undefined;
  return {
    title: now.title ?? "现在在做什么",
    role: /^\s*now\s*$/i.test(now.position) ? undefined : now.position,
    paragraphs: now.paragraphs?.length
      ? now.paragraphs
      : nowText && nowText !== now.position
        ? [nowText]
        : [],
  };
}

function addAbout({ data, model, options, context }: AdapterState) {
  /* 关于我 */
  const aboutSection = sectionsOf(model, "about")[0];
  if (aboutSection) {
    const aboutFacts = factsOf(model, "about");
    const items = aboutFacts.map((fact) => factData<AboutItem>(fact));
    const nowText = aboutFacts[items.findIndex((i) => i.kind === "now")]?.text;
    const portrait = imageOf(
      (aboutSection.props.portrait as ImageReference) ?? context.owner.avatar,
      context,
    );
    const bios = items.filter((i) => i.kind === "bio").map((i) => String(i.text));
    const short = bios.length === 1 && [...bios[0]!].length <= 30;
    const title = titleOf(aboutSection, "about", options);
    data.about = {
      ...title,
      portrait: portrait ?? null,
      bioTitle: short ? bios[0] : undefined,
      bioText: short ? undefined : bios,
      facts: items
        .filter((i) => i.kind === "info")
        .map((i) => [String(i.label), String(i.value)] as [string, string]),
      current: currentWork(items, nowText),
      tags: items.flatMap((i) => (i.kind === "tags" ? (i.tags as string[]) : [])),
      motto: items.find((i) => i.kind === "motto")?.motto as string | undefined,
    };
  }
}

function addLinks({ data, model, options, context }: AdapterState) {
  /* 常用链接 */
  const links = sectionsOf(model, "links")[0];
  if (links) {
    data.social = {
      ...titleOf(links, "links", options),
      items: links.facts.map((fact) => {
        const item = factData<{
          title: string;
          href: string;
          description?: string;
          preview?: ImageReference;
        }>(fact);
        return {
          title: item.title,
          href: item.href,
          note: item.description ?? bodyOf(fact, item.title),
          image: imageOf(item.preview, context),
        };
      }),
    };
  }
}

export function addIntroduction(state: AdapterState) {
  addCover(state);
  addAbout(state);
  if (!state.data.about) state.data.logo = imageOf(state.context.owner.avatar, state.context);
  addLinks(state);
}
