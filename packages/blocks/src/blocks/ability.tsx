import { dataOf } from "../model";
import { DraftMark, Img, Rich, Scene, hostOf } from "../parts";
import type {
  BlockProps,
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

/**
 * 经历：时间轴。每段是“时间地点 / 组织 / 角色 / 要点 / 核心资源”，有配图时图在右侧（占 40%），
 * 没有配图文字占满整行——时间轴本身就是结构，不需要图来撑。
 * 变体：timeline（默认）、compact（只留组织和角色）、cards（两列）。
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
        const d = dataOf<ExperienceItem>(f);
        const when = d.period ?? [d.start, d.end].filter(Boolean).join(" – ");
        const image = compact ? undefined : d.image;
        return (
          <li key={f.id} className={`jp-xp ${image ? "jp-xp-with-image" : ""}`}>
            <div className="jp-xp-copy">
              {when || d.location ? (
                <p className="jp-xp-meta">
                  {when ? <time>{when}</time> : null}
                  {when && d.location ? " · " : null}
                  {d.location}
                </p>
              ) : null}
              <h3 className="jp-xp-org">
                {d.organization}
                <DraftMark show={ctx.ownerView && f.status === "draft"} />
              </h3>
              <p className="jp-xp-role">
                {d.title}
                {d.contribution ? (
                  <span className="jp-xp-contrib">{CONTRIBUTION[d.contribution]}</span>
                ) : null}
              </p>
              {!compact && d.details.length > 0 ? (
                <ul className="jp-xp-details">
                  {d.details.map((line, i) => (
                    <li key={i}>
                      <Rich line={line} />
                    </li>
                  ))}
                </ul>
              ) : null}
              {!compact && d.resources ? (
                <p className="jp-resources">
                  <strong>{label}</strong>
                  {d.resources}
                </p>
              ) : null}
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

/**
 * 作品与案例。按条数和照片情况换版式：
 * - 有照片：图在上（案例用竖图比例，缩略图用 5:4），标题、一句话、说明在下，居中对齐；
 * - 没照片：文字栏——大号 Georgia 斜体序号 + 细线 + 标题与说明，靠层次撑起来；
 * - 只有 1 条：左图右文（没图就整行文字）。
 * 变体：cards（默认）、case（竖图案例）、product（缩略图墙）、list（列表）。
 */
export function Projects({ section, ctx, variant }: BlockProps) {
  const items = section.facts.map((f) => ({ f, d: dataOf<ProjectItem>(f) }));
  if (variant === "list") {
    return (
      <ul className="jp-plist">
        {items.map(({ f, d }) => (
          <li key={f.id}>
            <Wrap href={d.href} className="jp-plist-row">
              <span className="jp-plist-title">{d.title}</span>
              {d.note ? <span className="jp-plist-note">{d.note}</span> : null}
            </Wrap>
          </li>
        ))}
      </ul>
    );
  }
  const one = items.length === 1;
  // 文字长的时候改成“左图右文”的行式排法，避免窄栏把文字压得又细又长
  const long = items.some(
    ({ d }) => (d.description?.length ?? 0) > 46 || (d.note?.length ?? 0) > 30,
  );
  const layout = one || long ? "rows" : "cols";
  return (
    <ul
      className={`jp-projects jp-projects-${variant} jp-projects-${layout}`}
      data-n={Math.min(items.length, 3)}
      data-media={section.media.mode}
    >
      {items.map(({ f, d }) => {
        const meta = [
          d.stage ? STAGE[d.stage] : null,
          d.contribution ? CONTRIBUTION[d.contribution] : null,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <li key={f.id} className="jp-pj">
            <Wrap href={d.href} className="jp-pj-link">
              <figure className="jp-pj-image">
                {d.image ? (
                  <Img image={d.image} ctx={ctx} />
                ) : (
                  <Scene seed={d.title} icon={d.title} />
                )}
              </figure>
              <h3 className="jp-pj-title">
                {d.title}
                <DraftMark show={ctx.ownerView && f.status === "draft"} />
              </h3>
              <div className="jp-pj-copy">
                {d.note ? <p className="jp-pj-note">{d.note}</p> : null}
                {meta ? <p className="jp-pj-meta">{meta}</p> : null}
                {variant !== "product" && d.description ? (
                  <p className="jp-pj-desc">{d.description}</p>
                ) : null}
                {d.stack && d.stack.length > 0 ? (
                  <ul className="jp-tags">
                    {d.stack.map((t, k) => (
                      <li key={`${t}-${k}`}>{t}</li>
                    ))}
                  </ul>
                ) : null}
                {d.href ? <p className="jp-pj-host">{hostOf(d.href)} ↗</p> : null}
              </div>
            </Wrap>
          </li>
        );
      })}
    </ul>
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
        const d = dataOf<FeaturedItem>(f);
        const stats =
          d.stats.length > 0 ? (
            <dl className="jp-stats">
              {d.stats.map((s, i) => (
                <div key={i} className="jp-stat">
                  <dt className="jp-stat-value">{s.value}</dt>
                  <dd className="jp-stat-label">{s.label}</dd>
                  {s.basis ? <dd className="jp-stat-basis">{s.basis}</dd> : null}
                </div>
              ))}
            </dl>
          ) : null;
        return (
          <article key={f.id} className={`jp-featured jp-featured-${variant} jp-featured-photo`}>
            <div className="jp-featured-copy">
              <h3 className="jp-featured-name">
                {d.name}
                <DraftMark show={ctx.ownerView && f.status === "draft"} />
              </h3>
              {d.lead ? <p className="jp-featured-lead">{d.lead}</p> : null}
              <p className="jp-featured-role">
                {[d.position, d.stage ? STAGE[d.stage] : null].filter(Boolean).join(" · ")}
              </p>
              <p className="jp-featured-desc">{d.description}</p>
              {stats}
              {d.resources ? (
                <p className="jp-resources">
                  <strong>核心资源</strong>
                  {d.resources}
                </p>
              ) : null}
              {d.href ? (
                <a
                  className="jp-link-out"
                  href={d.href}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                >
                  {hostOf(d.href)} ↗
                </a>
              ) : null}
            </div>
            <figure className="jp-featured-image">
              {d.image ? <Img image={d.image} ctx={ctx} /> : <Scene seed={d.name} icon={d.name} />}
            </figure>
          </article>
        );
      })}
    </div>
  );
}
