import { dataOf } from "../model";
import type { PageModel } from "../model";
import { IconTile } from "../parts";
import type { AboutItem, ExperienceItem, OfferItem, SeekingItem } from "../types";

function summaryItems(model: PageModel) {
  const pool = (type: string) =>
    model.sections.filter((s) => s.node.type === type).flatMap((s) => s.facts);
  const now = pool("about")
    .map((f) => dataOf<AboutItem>(f))
    .find((d) => d.kind === "now");
  const offers = pool("offers").map((f) => dataOf<OfferItem>(f).title);
  const resources = pool("experience")
    .map((f) => dataOf<ExperienceItem>(f).resources)
    .filter((x): x is string => !!x);
  const seek = pool("seeking")
    .map((f) => dataOf<SeekingItem>(f))
    .find((d) => d.status !== "found");
  return { now, offers, resources, seek };
}

function summaryColumns(model: PageModel) {
  const { now, offers, resources, seek } = summaryItems(model);
  const columns: { icon: string; label: string; body: React.ReactNode }[] = [];
  if (now && now.kind === "now") {
    columns.push({
      icon: "now",
      label: "现在在做",
      body: <p className="jp-glance-main">{now.position}</p>,
    });
  }
  const bring = offers.length > 0 ? offers : resources;
  if (bring.length > 0) {
    columns.push({
      icon: "offer",
      label: "我能带来",
      body: (
        <p className="jp-glance-main">
          {offers.length > 0 ? offers.slice(0, 3).join(" · ") : bring[0]}
        </p>
      ),
    });
  }
  if (seek) {
    columns.push({
      icon: "purpose",
      label: "这次来",
      body: <p className="jp-glance-main">{seek.title}</p>,
    });
  }
  return columns;
}

/**
 * 摘要条：首屏下面一眼扫完“现在在做 / 能带来 / 这次来”（首页“我的画像”卡的做法）。
 * 内容全部取自已有的事实原文；缺哪一列就不出哪一列，不足两列时整条不出。
 */
export function Glance({ model }: { model: PageModel }) {
  const columns = summaryColumns(model);
  if (columns.length < 2) return null;
  return (
    <section className="jp-glance" data-n={columns.length} aria-label="一眼看懂">
      {columns.map((c) => (
        <div key={c.label} className="jp-glance-col">
          <IconTile name={c.icon} />
          <p className="jp-glance-label">{c.label}</p>
          {c.body}
        </div>
      ))}
    </section>
  );
}
