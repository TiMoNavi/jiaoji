import type { CSSProperties, ReactNode } from "react";
import { AMBER_ICONS } from "../icons";
import type { AmberImage } from "../types";
/** 栏目标题前的图标（template.js 的 sectionIcons） */
export const SECTION_ICON: Record<string, string> = {
  opening: "globe",
  about: "user",
  social: "globe",
  experience: "briefcase",
  cases: "layers",
  "featured-project": "layers",
  products: "store",
  collaboration: "handshake",
  contact: "mail",
  life: "heart",
  stack: "tool",
  education: "study",
};

export function AmberIcon({ name }: { name?: string }) {
  const icon = name ? AMBER_ICONS[name] : undefined;
  if (!icon) return null;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox={icon.viewBox}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={icon.className}
      aria-hidden="true"
      focusable="false"
      dangerouslySetInnerHTML={{ __html: icon.inner }}
    />
  );
}

export function Photo({ media, className }: { media?: AmberImage | null; className?: string }) {
  if (!media?.src) return null;
  const style: CSSProperties = {};
  if (media.position) style.objectPosition = media.position;
  if (media.fit === "cover" || media.fit === "contain") style.objectFit = media.fit;
  return (
    <img
      className={className}
      src={media.src}
      alt={media.alt ?? ""}
      loading="lazy"
      decoding="async"
      style={Object.keys(style).length ? style : undefined}
    />
  );
}

export function Heading({
  id,
  title,
  subtitle,
  icon,
  draft,
}: {
  id: string;
  title: string;
  subtitle?: string;
  icon?: string;
  draft?: number;
}) {
  return (
    <div className="section-heading">
      <h2 className="heading-with-icon" id={`${id}-heading`}>
        <AmberIcon name={icon ?? SECTION_ICON[id]} />
        <span>{title}</span>
      </h2>
      {subtitle ? <p className="section-subtitle">{subtitle}</p> : null}
      <Draft n={draft} />
    </div>
  );
}

/** 草稿标记（模板没有）：只有本人视图的数据里才带 drafts，访客看不到 */
export function Draft({ n }: { n?: number }) {
  return n ? <span className="draft-badge">草稿 · {n} 条未确认</span> : null;
}

export function Section({
  id,
  title,
  subtitle,
  icon,
  className = "",
  draft,
  children,
}: {
  id: string;
  title: string;
  subtitle?: string;
  icon?: string;
  className?: string;
  draft?: number;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className={`section ${className}`.trim()}
      aria-labelledby={`${id}-heading`}
      data-draft={draft || undefined}
    >
      <Heading id={id} title={title} subtitle={subtitle} icon={icon} draft={draft} />
      {children}
    </section>
  );
}

/** 有字数限制的文字：超出两行省略，完整文字放在 title 里（template.js 的 limitedText） */
export function Limited({
  as: Tag,
  className,
  text,
}: {
  as: "h3" | "p" | "strong" | "small" | "span";
  className: string;
  text: string;
}) {
  return (
    <Tag className={className} title={text}>
      {text}
    </Tag>
  );
}

export function Facts({
  entries,
  className,
}: {
  entries: Array<[string, string]>;
  className: string;
}) {
  return (
    <dl className={className}>
      {entries.map(([label, value], i) => (
        <div key={`${label}-${i}`}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
