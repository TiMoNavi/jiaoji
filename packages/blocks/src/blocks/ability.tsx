import { dataOf } from "../model";
import { DraftMark, Img, Rich, Scene, hostOf } from "../parts";
import type {
  BlockProps,
  Fact,
  ExperienceItem,
  ExperienceProps,
  FeaturedItem,
  ProjectItem,
} from "../types";

/*
 * 版式参考 references/profile-template（Amber）：时间轴经历、案例网格、核心项目。
 * 文档式排版：靠字号、留白、细线和对齐，不用卡片和边框。
 */

const CONTRIBUTION: Record<string, string> = {
  individual: "个人完成",
  lead: "主导",
  core: "核心成员",
  member: "参与",
  contributor: "部分贡献",
};
const STAGE: Record<string, string> = {
  idea: "想法阶段",
  prototype: "原型",
  beta: "测试中",
  launched: "已上线",
  archived: "已归档",
};

function ExperienceHeading({ item, draft }: { item: ExperienceItem; draft: boolean }) {
  const when = item.period ?? [item.start, item.end].filter(Boolean).join(" – ");
  return (
    <>
      {when || item.location ? (
        <p className="jp-xp-meta">
          {when ? <time>{when}</time> : null}
          {when && item.location ? " · " : null}
          {item.location}
        </p>
      ) : null}
      <h3 className="jp-xp-title">
        {item.title}
        {item.contribution ? (
          <span className="jp-xp-contrib">{CONTRIBUTION[item.contribution]}</span>
        ) : null}
        <DraftMark show={draft} />
      </h3>
    </>
  );
}

function ExperienceDetails({ item, label }: { item: ExperienceItem; label: string }) {
  return (
    <>
      {item.details.length > 0 ? (
        <ul className="jp-xp-details">
          {item.details.map((line, i) => (
            <li key={i}>
              <Rich line={line} />
            </li>
          ))}
        </ul>
      ) : null}
      {item.resources ? (
        <p className="jp-resources">
          <strong>{label}</strong>
          {item.resources}
        </p>
      ) : null}
    </>
  );
}

/**
 * 经历：时间轴。每段是“时间地点 / 角色 / 要点 / 核心资源”，有配图时图在右侧（占 40%），
 * 没有配图文字占满整行——时间轴本身就是结构，不需要图来撑。
 * 变体：timeline（默认）、compact（只留角色和时间地点）、cards（两列）。
 */
export function Experience({ section, ctx, variant, props }: BlockProps) {
  const p = props as ExperienceProps;
  const label = p.resourcesLabel ?? "核心资源";
  const compact = variant === "compact";
  return (
    <ol
      className={`jp-xp-list jp-xp-${variant}`}
      data-n={section.facts.length}
      data-media={section.media.mode}
    >
      {section.facts.map((f) => {
        const item = dataOf<ExperienceItem>(f);
        const image = compact ? undefined : item.image;
        return (
          <li key={f.id} className={`jp-xp ${image ? "jp-xp-with-image" : ""}`}>
            <div className="jp-xp-copy">
              <ExperienceHeading item={item} draft={ctx.ownerView && f.status === "draft"} />
              {!compact ? <ExperienceDetails item={item} label={label} /> : null}
            </div>
            {image ? (
              <figure className="jp-xp-image">
                <Img image={image} ctx={ctx} />
              </figure>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function Wrap({
  href,
  children,
  className,
}: {
  href?: string;
  children: React.ReactNode;
  className: string;
}) {
  return href ? (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer nofollow">
      {children}
    </a>
  ) : (
    <div className={className}>{children}</div>
  );
}

type Project = { fact: Fact; item: ProjectItem };

function ProjectList({ items }: { items: Project[] }) {
  return (
    <ul className="jp-plist">
      {items.map(({ fact, item }) => (
        <li key={fact.id}>
          <Wrap href={item.href} className="jp-plist-row">
            <span className="jp-plist-title">{item.title}</span>
            {item.note ? <span className="jp-plist-note">{item.note}</span> : null}
          </Wrap>
        </li>
      ))}
    </ul>
  );
}

function ProjectDescription({ item, variant }: { item: ProjectItem; variant: string }) {
  const meta = [
    item.stage ? STAGE[item.stage] : null,
    item.contribution ? CONTRIBUTION[item.contribution] : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="jp-pj-copy">
      {item.note ? <p className="jp-pj-note">{item.note}</p> : null}
      {meta ? <p className="jp-pj-meta">{meta}</p> : null}
      {variant !== "product" && item.description ? (
        <p className="jp-pj-desc">{item.description}</p>
      ) : null}
      {item.stack && item.stack.length > 0 ? (
        <ul className="jp-tags">
          {item.stack.map((t, k) => (
            <li key={`${t}-${k}`}>{t}</li>
          ))}
        </ul>
      ) : null}
      {item.href ? <p className="jp-pj-host">{hostOf(item.href)} ↗</p> : null}
    </div>
  );
}

function ProjectTile({
  project,
  ctx,
  variant,
}: {
  project: Project;
  ctx: BlockProps["ctx"];
  variant: string;
}) {
  const { fact, item } = project;
  return (
    <li className="jp-pj">
      <Wrap href={item.href} className="jp-pj-link">
        <figure className="jp-pj-image">
          {item.image ? (
            <Img image={item.image} ctx={ctx} />
          ) : (
            <Scene seed={item.title} icon={item.title} />
          )}
        </figure>
        <h3 className="jp-pj-title">
          {item.title}
          <DraftMark show={ctx.ownerView && fact.status === "draft"} />
        </h3>
        <ProjectDescription item={item} variant={variant} />
      </Wrap>
    </li>
  );
}

/**
 * 作品与案例。按条数和照片情况换版式：
 * - 有照片：图在上（案例用竖图比例，缩略图用 5:4），标题、一句话、说明在下，居中对齐；
 * - 没照片：文字栏——大号 Georgia 斜体序号 + 细线 + 标题与说明，靠层次撑起来；
 * - 只有 1 条：左图右文（没图就整行文字）。
 * 变体：cards（默认）、case（竖图案例）、product（缩略图墙）、list（列表）。
 */
export function Projects({ section, ctx, variant }: BlockProps) {
  const items = section.facts.map((fact) => ({ fact, item: dataOf<ProjectItem>(fact) }));
  if (variant === "list") return <ProjectList items={items} />;
  const one = items.length === 1;
  // 文字长的时候改成“左图右文”的行式排法，避免窄栏把文字压得又细又长
  const long = items.some(
    ({ item }) => (item.description?.length ?? 0) > 46 || (item.note?.length ?? 0) > 30,
  );
  const layout = one || long ? "rows" : "cols";
  return (
    <ul
      className={`jp-projects jp-projects-${variant} jp-projects-${layout}`}
      data-n={Math.min(items.length, 3)}
      data-media={section.media.mode}
    >
      {items.map((project) => (
        <ProjectTile key={project.fact.id} project={project} ctx={ctx} variant={variant} />
      ))}
    </ul>
  );
}

function FeaturedStats({ item }: { item: FeaturedItem }) {
  return item.stats.length > 0 ? (
    <dl className="jp-stats">
      {item.stats.map((s, i) => (
        <div key={i} className="jp-stat">
          <dt className="jp-stat-value">{s.value}</dt>
          <dd className="jp-stat-label">{s.label}</dd>
          {s.basis ? <dd className="jp-stat-basis">{s.basis}</dd> : null}
        </div>
      ))}
    </dl>
  ) : null;
}

function FeaturedDescription({ item, draft }: { item: FeaturedItem; draft: boolean }) {
  return (
    <div className="jp-featured-copy">
      <h3 className="jp-featured-name">
        {item.name}
        <DraftMark show={draft} />
      </h3>
      {item.lead ? <p className="jp-featured-lead">{item.lead}</p> : null}
      <p className="jp-featured-role">
        {[item.position, item.stage ? STAGE[item.stage] : null].filter(Boolean).join(" · ")}
      </p>
      <p className="jp-featured-desc">{item.description}</p>
      <FeaturedStats item={item} />
      {item.resources ? (
        <p className="jp-resources">
          <strong>核心资源</strong>
          {item.resources}
        </p>
      ) : null}
      {item.href ? (
        <a
          className="jp-link-out"
          href={item.href}
          target="_blank"
          rel="noopener noreferrer nofollow"
        >
          {hostOf(item.href)} ↗
        </a>
      ) : null}
    </div>
  );
}

/**
 * 核心项目：Georgia 大标题 + 斜体副题 + 个人角色 + 说明，数据（每个数字带口径）排成两列大数字。
 * 有图时图在右侧；没图时数据放进右栏，左右各有重量。
 */
export function Featured({ section, ctx, variant }: BlockProps) {
  return (
    <div className="jp-featured-list">
      {section.facts.map((f) => {
        const item = dataOf<FeaturedItem>(f);
        return (
          <article key={f.id} className={`jp-featured jp-featured-${variant} jp-featured-photo`}>
            <FeaturedDescription item={item} draft={ctx.ownerView && f.status === "draft"} />
            <figure className="jp-featured-image">
              {item.image ? (
                <Img image={item.image} ctx={ctx} />
              ) : (
                <Scene seed={item.name} icon={item.name} />
              )}
            </figure>
          </article>
        );
      })}
    </div>
  );
}
