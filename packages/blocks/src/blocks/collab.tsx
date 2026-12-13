import { dataOf } from "../model";
import { DraftMark, Icon, IconTile } from "../parts";
import type {
  BlockProps,
  CollaborationItem,
  ExperienceItem,
  OfferItem,
  ProjectItem,
  SeekingItem,
} from "../types";

/** 能给：编号卡片，每条标明依据来自哪段经历或作品（backedBy），让人看得出不是空话 */
export function Offers({ section, model, ctx, variant }: BlockProps) {
  const items = section.facts.map((f) => {
    const d = dataOf<OfferItem>(f);
    const basis = d.backedBy
      .map((id) => model.factIndex.get(id))
      .map((b) => {
        if (!b) return undefined;
        if (b.block === "experience") return dataOf<ExperienceItem>(b).organization;
        if (b.block === "projects") return dataOf<ProjectItem>(b).title;
        return undefined;
      })
      .filter((x): x is string => !!x);
    return { f, d, basis };
  });
  if (variant === "chips") {
    return (
      <ul className="jp-tags">
        {items.map(({ f, d }) => (
          <li key={f.id}>{d.title}</li>
        ))}
      </ul>
    );
  }
  // 三条以上：图标网格（feature-sections 的版式）；一两条：编号列表
  const features = items.length >= 3;
  return (
    <ol
      className={`jp-offers ${features ? "jp-offers-features" : ""}`}
      data-n={Math.min(items.length, 3)}
    >
      {items.map(({ f, d, basis }, i) => (
        <li key={f.id} className="jp-offer">
          {features ? (
            <span className="jp-offer-ico">
              <Icon name={d.title} size={26} />
            </span>
          ) : null}
          <h3 className="jp-offer-title">
            {features ? null : <span className="jp-offer-no">{i + 1}.</span>}
            {d.title}
            <DraftMark show={ctx.ownerView && f.status === "draft"} />
          </h3>
          <div className="jp-offer-copy">
            {d.description ? <p className="jp-offer-desc">{d.description}</p> : null}
            {basis.length > 0 ? <p className="jp-offer-basis">依据：{basis.join("、")}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

const SEEK_STATUS: Record<string, string> = { found: "已找到", paused: "暂停" };

/**
 * 本场想找 / 这次来。只有一条时是一块大面板（大字 + 话题标签）；多条是卡片。
 * detail 里用“ · ”连接的话题（实验台适配器的约定）显示成标签。
 */
export function Seeking({ section, ctx }: BlockProps) {
  const many = section.facts.length > 1;
  return (
    <ul className={`jp-seeking ${many ? "jp-seeking-many" : "jp-seeking-one"}`}>
      {section.facts.map((f) => {
        const d = dataOf<SeekingItem>(f);
        const topics = d.detail && d.detail.includes(" · ") ? d.detail.split(" · ") : null;
        return (
          <li key={f.id} className={`jp-seek jp-seek-${d.status}`}>
            <span className="jp-seek-ico">
              <Icon name="Target" size={many ? 18 : 22} />
            </span>
            <div className="jp-seek-body">
              {topics ? <p className="jp-seek-topics">{topics.join(" · ")}</p> : null}
              <p className="jp-seek-title">
                {d.title}
                <DraftMark show={ctx.ownerView && f.status === "draft"} />
              </p>
              {!topics && d.detail ? <p className="jp-seek-detail">{d.detail}</p> : null}
              {d.phase ? <p className="jp-seek-phase">{d.phase}</p> : null}
            </div>
            {d.status !== "open" ? (
              <span className="jp-seek-status">{SEEK_STATUS[d.status]}</span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** 合作方式：居中的“图标 / 标题 / 一句话”网格（Amber 的 shortcut-grid） */
export function Collaboration({ section, variant }: BlockProps) {
  return (
    <ul className={`jp-collab jp-collab-${variant}`} data-n={Math.min(section.facts.length, 4)}>
      {section.facts.map((f) => {
        const d = dataOf<CollaborationItem>(f);
        return (
          <li key={f.id} className="jp-collab-item">
            <IconTile name={d.icon ?? d.title} />
            <p className="jp-collab-title">{d.title}</p>
            <div className="jp-collab-copy">
              {d.note ? <p className="jp-collab-note">{d.note}</p> : null}
              {d.description ? <p className="jp-collab-desc">{d.description}</p> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
