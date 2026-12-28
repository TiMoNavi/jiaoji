import type { AmberData, AmberExperienceEntry, AmberLine, AmberPreviewItem } from "../types";
import { AmberIcon, Facts, Limited, Section, SECTION_ICON } from "./elements";
import { Photo } from "./photo";
/* ------------------------------ 常用链接 / 合作案例 ------------------------------ */

export function Previews({ id, data }: { id: "social" | "cases"; data: AmberData }) {
  const p = data[id];
  if (!p) return null;
  return (
    <Section id={id} draft={data.drafts?.[id]} title={p.title} subtitle={p.subtitle}>
      <ul className={`preview-grid ${id}-grid`}>
        {p.items.map((item, i) => {
          const title = <Limited key="t" as="h3" className="preview-title" text={item.title} />;
          const detail = [item.note, item.description].filter(Boolean).join("\n");
          const note = detail ? (
            <Limited key="n" as="p" className="preview-note" text={detail} />
          ) : null;
          const image = (
            <Photo key="i" media={item.image} className="preview-image" linked={!!item.href} />
          );
          const content = id === "social" ? [title, image, note] : [image, title, note];
          return (
            <li key={`${item.title}-${i}`} className="preview-item">
              {item.href ? (
                <a
                  href={item.href}
                  className="preview-body preview-link"
                  rel="noopener noreferrer nofollow"
                >
                  {content}
                </a>
              ) : (
                <div className="preview-body">{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/* ------------------------------------ 作品与产品 ------------------------------------ */

function ProductItem({ item, featured }: { item: AmberPreviewItem; featured?: boolean }) {
  const image = item.image?.src ? <Photo media={item.image} className="product-image" /> : null;
  const Tag = featured ? "article" : "li";
  return (
    <Tag className={featured ? "product-item featured-product" : "product-item"}>
      <h3 className="product-title" title={featured ? undefined : item.title}>
        {item.href ? (
          <a href={item.href} rel="noopener noreferrer nofollow">
            {item.title}
          </a>
        ) : (
          item.title
        )}
      </h3>
      {image ? <div className="product-media">{image}</div> : null}
      <div className="product-copy">
        {item.note ? <Limited as="p" className="product-note" text={item.note} /> : null}
        {item.description ? (
          <Limited as="p" className="product-description" text={item.description} />
        ) : null}
      </div>
    </Tag>
  );
}

export function Products({ data }: { data: AmberData }) {
  const p = data.products;
  if (!p) return null;
  const featured = p.items.find((item) => item.featured);
  const others = p.items.filter((item) => item !== featured);
  return (
    <Section id="products" draft={data.drafts?.["products"]} title={p.title} subtitle={p.subtitle}>
      <div className="product-list">
        {featured ? <ProductItem item={featured} featured /> : null}
        {others.length ? (
          <ul className="preview-grid products-grid">
            {others.map((item, i) => (
              <ProductItem key={`${item.title}-${i}`} item={item} />
            ))}
          </ul>
        ) : null}
      </div>
    </Section>
  );
}

/* ------------------------------------ 经历 ------------------------------------ */

function Details({ line }: { line: AmberLine }) {
  const parts = [line].flat();
  return (
    <>
      {parts.map((part, i) =>
        typeof part === "string" ? part : <strong key={i}>{part.emphasis}</strong>,
      )}
    </>
  );
}

function TimelineCopy({ entry }: { entry: AmberExperienceEntry }) {
  const details = entry.details ?? [];
  const resources = entry.resources ? (
    <span className="timeline-resources">
      <strong>核心资源</strong>
      {entry.resources}
    </span>
  ) : null;
  return (
    <div className="timeline-copy">
      {entry.period || entry.location ? (
        <p className="timeline-meta">
          {entry.period ? <time dateTime={entry.start}>{entry.period}</time> : null}
          {entry.location ? (entry.period ? " · " : "") + entry.location : null}
        </p>
      ) : null}
      <h3>{entry.title}</h3>
      {entry.role || (!details.length && resources) ? (
        <p className="role">
          {entry.role}
          {!details.length ? resources : null}
        </p>
      ) : null}
      {details.length ? (
        <ul className="timeline-details">
          {details.map((detail, index) => (
            <li key={index}>
              <Details line={detail} />
              {index === details.length - 1 ? resources : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function Experience({
  data,
  anchor,
  which = "experience",
}: {
  data: AmberData;
  anchor?: string;
  which?: "experience" | "education";
}) {
  const e = data[which];
  if (!e) return null;
  return (
    <Section
      id={anchor ?? which}
      icon={SECTION_ICON[which]}
      draft={data.drafts?.[which]}
      title={e.title}
      subtitle={e.subtitle}
    >
      <ol className="timeline">
        {e.entries.map((entry, i) => (
          <li key={`${entry.title}-${i}`} className="timeline-node">
            <div className="timeline-entry">
              <TimelineCopy entry={entry} />
              {entry.image?.src ? (
                <div className="timeline-media">
                  <Photo media={entry.image} className="timeline-image" />
                </div>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </Section>
  );
}

/* ------------------------------------ 核心项目 ------------------------------------ */

export function FeaturedProject({ data }: { data: AmberData }) {
  const p = data.featuredProject;
  if (!p) return null;
  return (
    <Section
      id="featured-project"
      draft={data.drafts?.["featured-project"]}
      title={p.title}
      subtitle={p.subtitle}
    >
      <article className={p.image?.src ? "project has-image" : "project"}>
        <div className="project-copy">
          {p.lead ? <p className="project-lead">{p.lead.replace(/\n/g, " ")}</p> : null}
          <h3>{p.name}</h3>
          {p.role ? <p className="project-role">{p.role}</p> : null}
          {p.description ? <p className="project-description">{p.description}</p> : null}
          {p.stats?.length ? <Facts entries={p.stats} className="project-stats" /> : null}
          {p.href ? (
            <a href={p.href} className="text-link icon-link" rel="noopener noreferrer nofollow">
              {p.linkTitle ?? "查看项目"}
              <AmberIcon name="arrow" />
            </a>
          ) : null}
        </div>
        <Photo media={p.image} className="project-media" />
      </article>
    </Section>
  );
}
