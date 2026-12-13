import { getBlock } from "@jiaoji/schema";
import { RENDERERS } from "../blocks";
import { SectionHead } from "../parts";
import type { RenderContext } from "../context";
import type { PageModel, Section } from "../model";

/** 栏目标题前的图标（模板里每个栏目标题前都有一个紫色小图标） */
const HEAD_ICON: Record<string, string> = {
  about: "UserRound",
  experience: "Briefcase",
  projects: "Layers",
  featured: "Layers",
  offers: "Handshake",
  seeking: "Target",
  collaboration: "Handshake",
  interests: "Heart",
  gallery: "Camera",
  links: "Globe",
  contact: "Mail",
  stats: "TrendingUp",
  ask_me: "MessageCircleQuestionMark",
  stack: "Wrench",
  strengths: "ChartNoAxesColumn",
  traits: "Heart",
};

/** 没有栏目标题的积木：封面；没写标题的照片墙和文本，直接接在上一栏后面 */
function headless(s: Section): boolean {
  const t = s.node.type;
  return t === "cover" || t === "quote" || ((t === "gallery" || t === "text") && !s.node.title);
}

export function variantOf(s: Section): string {
  const def = getBlock(s.node.type);
  return s.node.variant ?? def?.variants[0] ?? "default";
}

/** 渲染一个栏目；没有渲染器的类型（还没实现的积木）直接跳过，不让整页崩 */
export function SectionView({
  section,
  model,
  ctx,
}: {
  section: Section;
  model: PageModel;
  ctx: RenderContext;
}) {
  const Render = RENDERERS[section.node.type];
  if (!Render) return null;
  const body = (
    <Render
      section={section}
      model={model}
      ctx={ctx}
      variant={variantOf(section)}
      auto={section.node.variant === undefined}
      props={section.props}
    />
  );
  if (section.node.type === "cover") return <div className="jp-s-cover">{body}</div>;
  return (
    <section
      id={section.anchor}
      className={`jp-section jp-s-${section.node.type}`}
      aria-labelledby={headless(section) ? undefined : `${section.anchor}-h`}
    >
      {headless(section) ? null : (
        <SectionHead
          title={section.title}
          subtitle={section.subtitle}
          id={`${section.anchor}-h`}
          icon={HEAD_ICON[section.node.type]}
        />
      )}
      {body}
    </section>
  );
}
