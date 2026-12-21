import type { CSSProperties, ReactNode } from "react";
import { DEFAULT_AVATAR_URLS, DefaultAvatar } from "../avatar-art";
import { Markdown } from "../markdown";
import { CoverMesh } from "./cover-mesh";
import { AMBER_ICONS } from "./icons";
import { QrList } from "./qr";
import type {
  AmberCloud,
  AmberData,
  AmberImage,
  AmberInterest,
  AmberLine,
  AmberPreviewItem,
} from "./types";

/*
 * Amber 模板 template.js 的 React 版：同样的元素、同样的类名和 id，所以模板的 CSS（amber.css）原样生效。
 * 每个函数对应 template.js 里的一个函数，顺序也一样。和原版不同的只有这几处（都是因为这里是服务端渲染）：
 * - 图标直接内联，不再从 window.profileIcons 取；
 * - 不做图片加载失败后移除、照片按比例自动选 cover/contain（这两件靠浏览器脚本）；
 * - 封面网格动画、二维码弹窗是客户端组件（cover-mesh.tsx、qr.tsx）。
 */

/** 栏目标题前的图标（template.js 的 sectionIcons） */
const SECTION_ICON: Record<string, string> = {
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

function Photo({ media, className }: { media?: AmberImage | null; className?: string }) {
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

function Heading({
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
function Draft({ n }: { n?: number }) {
  return n ? <span className="draft-badge">草稿 · {n} 条未确认</span> : null;
}

function Section({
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
function Limited({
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

function Facts({ entries, className }: { entries: Array<[string, string]>; className: string }) {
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

/* ------------------------------------ 封面 ------------------------------------ */

export function Cover({ data }: { data: AmberData }) {
  const { cover } = data;
  if (!cover) return null;
  return (
    <section className="cover" id="cover">
      <div className="hero-grid" aria-hidden="true" />
      {cover.mesh ? <CoverMesh /> : null}
      <div className="cover-copy">
        <h1 className="visually-hidden">{data.name}</h1>
        <p className="greeting">{cover.greeting}</p>
        <p className="cover-intro">{cover.introduction}</p>
        {cover.motto ? <p className="cover-motto">{cover.motto}</p> : null}
      </div>
    </section>
  );
}

/* ------------------------------------ 首页 ------------------------------------ */

export function Opening({ data, has }: { data: AmberData; has: (id: string) => boolean }) {
  const o = data.opening;
  if (!o) return null;
  const shortcuts = (o.shortcuts ?? []).filter(({ id }) => has(id));
  return (
    <Section id="opening" draft={data.drafts?.["cover"]} title={o.title}>
      <div>
        {o.updated ? <p className="opening-updated">{o.updated}</p> : null}
        {o.greeting || o.introduction ? (
          <div className="opening-copy">
            {o.greeting ? <p>{o.greeting}</p> : null}
            {o.introduction ? <p>{o.introduction}</p> : null}
          </div>
        ) : null}
        {shortcuts.length ? (
          <nav className="shortcut-grid" aria-label="快捷入口">
            {shortcuts.map(({ id, title, note, icon }) => (
              <a key={id} className="shortcut" href={`#${id}`}>
                <AmberIcon name={icon ?? SECTION_ICON[id]} />
                <Limited as="strong" className="shortcut-title" text={title} />
                {note ? <Limited as="small" className="shortcut-note" text={note} /> : null}
              </a>
            ))}
          </nav>
        ) : null}
      </div>
    </Section>
  );
}

/* ------------------------------------ 关于我 ------------------------------------ */

export function About({ data }: { data: AmberData }) {
  const a = data.about;
  if (!a) return null;
  const hasPortrait = a.portrait !== undefined;
  const heading = (
    <Heading id="about" title={a.title} subtitle={a.subtitle} draft={data.drafts?.["about"]} />
  );
  const body = (
    <>
      {a.bioTitle ? (
        <h3 className="bio-title" id="bio-intro">
          {a.bioTitle}
        </h3>
      ) : null}
      {(a.bioText ?? []).map((t, i) => (
        <p key={i} className="bio-text">
          {t}
        </p>
      ))}
      {a.facts?.length ? <Facts entries={a.facts} className="bio-facts" /> : null}
      {a.current ? (
        <div className="current-work" id="current-work">
          <h3>{a.current.title}</h3>
          {a.current.role ? <p className="role">{a.current.role}</p> : null}
          {(a.current.paragraphs ?? []).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
      ) : null}
      {a.tags?.length ? (
        <ul className="tags">
          {a.tags.map((tag, i) => (
            <li key={`${tag}-${i}`}>{tag}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
  const motto = a.motto ? (
    <blockquote className="about-motto">
      <strong>Motto</strong>
      {a.motto}
    </blockquote>
  ) : null;
  // 有头像时，标题放进右列和正文一起，头像顶端和标题对齐；没有头像就走模板原来的结构
  if (hasPortrait) {
    // 文字少的时候头像跟着缩小，左右布局不变：按正文的字数分三档
    const weight = [
      ...(a.bioText ?? []),
      a.bioTitle ?? "",
      ...(a.current?.paragraphs ?? []),
      a.current?.role ?? "",
      ...(a.facts ?? []).flat(),
      ...(a.tags ?? []),
      a.motto ?? "",
    ].join("").length;
    const size = weight < 70 ? "s" : weight < 180 ? "m" : "l";
    return (
      <section
        id="about"
        className="section about-portrait"
        data-portrait={size}
        aria-labelledby="about-heading"
        data-draft={data.drafts?.["about"] || undefined}
      >
        <div className="bio-layout has-portrait">
          {a.portrait ? (
            <Photo media={a.portrait} className="portrait" />
          ) : (
            <DefaultAvatar shape="rect" className="portrait" src={data.avatarUrls?.rect} />
          )}
          <div className="bio">
            {heading}
            {body}
            {motto}
          </div>
        </div>
      </section>
    );
  }
  return (
    <Section id="about" draft={data.drafts?.["about"]} title={a.title} subtitle={a.subtitle}>
      <div>
        <div className="bio-layout">
          <div className="bio">{body}</div>
        </div>
        {motto}
      </div>
    </Section>
  );
}

/* ------------------------------ 常用链接 / 合作案例 ------------------------------ */

export function Previews({ id, data }: { id: "social" | "cases"; data: AmberData }) {
  const p = data[id];
  if (!p) return null;
  return (
    <Section id={id} draft={data.drafts?.[id]} title={p.title} subtitle={p.subtitle}>
      <ul className={`preview-grid ${id}-grid`}>
        {p.items.map((item, i) => {
          const title = <Limited key="t" as="h3" className="preview-title" text={item.title} />;
          const note = item.note ? (
            <Limited key="n" as="p" className="preview-note" text={item.note} />
          ) : null;
          const image = <Photo key="i" media={item.image} className="preview-image" />;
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

export function Experience({
  data,
  which = "experience",
}: {
  data: AmberData;
  which?: "experience" | "education";
}) {
  const e = data[which];
  if (!e) return null;
  return (
    <Section id={which} draft={data.drafts?.[which]} title={e.title} subtitle={e.subtitle}>
      <ol className="timeline">
        {e.entries.map((entry, i) => {
          const details = entry.details ?? [];
          const resources = entry.resources ? (
            <span className="timeline-resources">
              <strong>核心资源</strong>
              {entry.resources}
            </span>
          ) : null;
          return (
            <li key={`${entry.title}-${i}`} className="timeline-node">
              <div className="timeline-entry">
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
                {entry.image?.src ? (
                  <div className="timeline-media">
                    <Photo media={entry.image} className="timeline-image" />
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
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

/* ------------------------------ 合作方式 / 兴趣（图标 + 一句话的列表） ------------------------------ */

export function InterestList({ items }: { items: AmberInterest[] }) {
  return (
    <ul className="interest-list">
      {items.map(({ title, note, description, icon, href }, i) => (
        <li key={`${title}-${i}`}>
          <h3 className="item-with-icon">
            <AmberIcon name={icon} />
            {href ? (
              <a href={href} className="text-link" rel="noopener noreferrer nofollow">
                <Limited as="span" className="interest-title" text={title} />
              </a>
            ) : (
              <Limited as="span" className="interest-title" text={title} />
            )}
          </h3>
          {note ? <Limited as="p" className="role" text={note} /> : null}
          {description ? (
            <Limited as="p" className="interest-description" text={description} />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function Collaboration({ data }: { data: AmberData }) {
  const c = data.collaboration;
  if (!c) return null;
  return (
    <Section
      id="collaboration"
      draft={data.drafts?.["collaboration"]}
      title={c.title}
      subtitle={c.subtitle}
    >
      <InterestList items={c.items} />
    </Section>
  );
}

/** “我能帮你什么”“本场想找”“可以问我”：不是模板里的模块，沿用“具体合作方式”的版式 */
export function Lists({ data }: { data: AmberData }) {
  return (
    <>
      {(data.lists ?? []).map((l) => (
        <Section
          key={l.id}
          id={l.id}
          draft={data.drafts?.[l.id]}
          title={l.title}
          subtitle={l.subtitle}
          icon={l.icon}
        >
          <InterestList items={l.items} />
        </Section>
      ))}
    </>
  );
}

export function Stack({ data }: { data: AmberData }) {
  const s = data.stack;
  if (!s) return null;
  return (
    <Section id="stack" draft={data.drafts?.["stack"]} title={s.title}>
      <Facts entries={s.rows} className="bio-facts" />
    </Section>
  );
}

export function TextBlocks({ data }: { data: AmberData }) {
  return (
    <>
      {(data.text ?? []).map((t) => (
        <section key={t.id} id={t.id} className="section text-block" aria-label={t.title}>
          {t.title ? (
            <div className="section-heading">
              <h2 className="heading-with-icon" id={`${t.id}-heading`}>
                <span>{t.title}</span>
              </h2>
              <Draft n={data.drafts?.[t.id]} />
            </div>
          ) : null}
          <Markdown source={t.markdown} />
        </section>
      ))}
    </>
  );
}

/* ------------------------------------ 词块（原型新增） ------------------------------------ */

const PATTERNS: Record<number, string[]> = {
  5: ["product", "design", "engineering", "operations"],
  4: ["person", "people", "topics", "research"],
  3: ["trio"],
};

/** 按词的个数和积木 ID 选一套拼法：同一个积木永远是同一套，不随机 */
export function cloudPattern(count: number, seed: string): string | null {
  const options = PATTERNS[count];
  if (!options) return null;
  const sum = [...seed].reduce((n, ch) => n + ch.charCodeAt(0), 0);
  return options[sum % options.length]!;
}

export function Cloud({ cloud }: { cloud: AmberCloud }) {
  const words = cloud.words.slice(0, 5);
  const pattern = cloudPattern(words.length, cloud.id);
  if (!pattern) return null;
  return (
    <section
      className="cloud-block cloud-sample"
      id={cloud.id}
      aria-labelledby={`${cloud.id}-heading`}
    >
      <h2 id={`${cloud.id}-heading`}>
        <AmberIcon name={cloud.icon} />
        {cloud.title}
        <Draft n={cloud.draft} />
      </h2>
      <ul className={`word-cloud mosaic-${pattern}`} aria-label={cloud.label}>
        {words.map((w, i) => (
          <li key={`${w.text}-${i}`} className={`tile tile-${"abcde"[i]}`} title={w.note}>
            {w.text}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 词少于 3 个时不硬凑方块：退成模板里的标签行 */
export function CloudFallback({ cloud }: { cloud: AmberCloud }) {
  return (
    <Section id={cloud.id} title={cloud.title} icon={cloud.icon}>
      <ul className="tags">
        {cloud.words.map((w, i) => (
          <li key={`${w.text}-${i}`} title={w.note}>
            {w.text}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function Clouds({ data, min }: { data: AmberData; min: number }) {
  return (
    <>
      {(data.clouds ?? []).map((c) =>
        c.words.length >= min ? (
          <Cloud key={c.id} cloud={c} />
        ) : (
          <CloudFallback key={c.id} cloud={c} />
        ),
      )}
    </>
  );
}

/* ------------------------------ 一句话 / 一些数字（原型新增） ------------------------------ */

export function Quote({ data }: { data: AmberData }) {
  const q = data.quote;
  if (!q) return null;
  return (
    <section className="section block" id="quote">
      <div className="heading">
        <span className="ico">❝</span>
        <h2>{q.title}</h2>
        {q.subtitle ? <em>{q.subtitle}</em> : null}
        <Draft n={data.drafts?.["quote"]} />
      </div>
      <blockquote className="quote">
        “{q.text}”{q.by ? <small>{q.by}</small> : null}
      </blockquote>
    </section>
  );
}

export function Stats({ data }: { data: AmberData }) {
  const s = data.stats;
  if (!s) return null;
  return (
    <section className="section block" id="stats">
      <div className="heading">
        <span className="ico">⌁</span>
        <h2>{s.title}</h2>
        {s.subtitle ? <em>{s.subtitle}</em> : null}
        <Draft n={data.drafts?.["stats"]} />
      </div>
      <div className="stats">
        {s.items.map((item, i) => (
          <div className="stat" key={`${item.value}-${i}`}>
            <b>{item.value}</b>
            <span>{item.label}</span>
            {item.basis ? <span className="stat-basis">{item.basis}</span> : null}
          </div>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------ 联系我 ------------------------------------ */

export function Contact({ data }: { data: AmberData }) {
  const c = data.contact;
  if (!c) return null;
  const hasCodes = c.qrCodes.length > 0;
  const headline = !hasCodes && c.headlineWithoutCodes ? c.headlineWithoutCodes : c.headline;
  return (
    <section className="section" id="contact" aria-labelledby="contact-heading">
      <div className="contact-card">
        <Heading
          id="contact"
          title={c.title}
          subtitle={c.subtitle}
          icon="mail"
          draft={data.drafts?.["contact"]}
        />
        <div className="contact-card-body">
          <div className="contact-intro has-avatar">
            <div>
              {c.topics?.length ? <p className="contact-topics">{c.topics.join(" · ")}</p> : null}
              {headline ? <h3 className="contact-headline">{headline}</h3> : null}
              {c.description ? <p>{c.description}</p> : null}
            </div>
            <div className="contact-portrait">
              {c.avatar ? (
                <Photo media={c.avatar} />
              ) : (
                <DefaultAvatar
                  shape="square"
                  src={data.avatarUrls?.contact ?? DEFAULT_AVATAR_URLS.contact}
                />
              )}
            </div>
          </div>
          {hasCodes ? <QrList codes={c.qrCodes} /> : null}
        </div>
      </div>
      {c.links.length ? (
        <ul className="contact-links">
          {c.links.map((l, i) => (
            <li key={`${l.title}-${i}`}>
              {l.href ? (
                <a href={l.href} className="text-link" rel="noopener noreferrer nofollow">
                  {l.title}
                </a>
              ) : (
                <span className="text-link">{l.title}</span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/* ------------------------------------ 生活与兴趣 ------------------------------------ */

export function Life({ data }: { data: AmberData }) {
  const l = data.life;
  if (!l) return null;
  return (
    <Section id="life" draft={data.drafts?.["life"]} title={l.title} subtitle={l.subtitle}>
      <div className="life-content">
        {l.photos.length ? (
          <div className="life-gallery">
            {l.photos.map((p, i) => {
              const long = p.caption && ([...p.caption].length > 24 || p.caption.includes("\n"));
              return (
                <figure key={`${p.src}-${i}`} className={long ? "long-caption" : undefined}>
                  <Photo media={p} />
                  {p.caption ? <figcaption>{p.caption}</figcaption> : null}
                </figure>
              );
            })}
          </div>
        ) : null}
        {l.interests.length ? <InterestList items={l.interests} /> : null}
      </div>
    </Section>
  );
}
