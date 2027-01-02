import { dataOf } from "../model";
import { DraftMark, Icon, Img, Scene, hostOf } from "../parts";
import type { BlockProps, GalleryItem, InterestItem } from "../types";

function InterestVisual({
  item,
  ctx,
  withImage,
}: {
  item: InterestItem;
  ctx: BlockProps["ctx"];
  withImage: boolean;
}) {
  return withImage ? (
    <figure className="jp-interest-cover">
      {item.photo ? (
        <Img image={item.photo} ctx={ctx} />
      ) : (
        <Scene seed={item.title} icon={item.icon ?? item.title} />
      )}
    </figure>
  ) : (
    <span className="jp-interest-mark" aria-hidden="true">
      <Icon name={item.icon ?? item.title} size={30} />
    </span>
  );
}

function InterestCopy({ item }: { item: InterestItem }) {
  return (
    <div className="jp-interest-copy">
      {item.note ? <p className="jp-interest-note">{item.note}</p> : null}
      {item.description ? <p className="jp-interest-desc">{item.description}</p> : null}
      {item.links.length > 0 ? (
        <p className="jp-interest-links">
          {item.links.map((l, i) => (
            <a key={i} href={l.href} target="_blank" rel="noopener noreferrer nofollow">
              {l.title} <span className="jp-host">{hostOf(l.href)}</span>
            </a>
          ))}
        </p>
      ) : null}
    </div>
  );
}

/**
 * 兴趣——按照片情况自动换三套版式（版式里显式指定了 list 时用 list）。都是居中的文字栏，不加卡片：
 * - rich（照片多）：每项上面一张照片（4:3 圆角），下面标题、一句话、说明；
 * - some（照片少）：有照片的带照片，没有的只有文字，同一行按标题对齐（subgrid）；
 * - none（没照片）：每项上面一个 Georgia 斜体大字母 + 一小段紫色横线，靠字号层次撑起来。
 */
export function Interests({ section, ctx, variant, auto }: BlockProps) {
  const items = section.facts.map((f) => ({ f, item: dataOf<InterestItem>(f) }));
  const mode = auto || variant !== "list" ? section.media.mode : "none";
  const style = variant === "list" && !auto ? "list" : mode;
  // 有图位（照片或默认配图）的版式；没照片时用图标位
  const withImage = style === "rich" || style === "some";
  const long = items.some(
    ({ item }) => (item.description?.length ?? 0) > 40 || (item.note?.length ?? 0) > 24,
  );
  const layout = style === "list" ? "list" : long || items.length === 1 ? "rows" : "cols";
  return (
    <ul
      className={`jp-interests jp-interests-${style} jp-interests-${layout}`}
      data-n={Math.min(items.length, 4)}
      data-media={mode}
    >
      {items.map(({ f, item }) => (
        <li key={f.id} className="jp-interest">
          <InterestVisual item={item} ctx={ctx} withImage={withImage} />
          <h3 className="jp-interest-title">
            {item.title}
            <DraftMark show={ctx.ownerView && f.status === "draft"} />
          </h3>
          <InterestCopy item={item} />
        </li>
      ))}
    </ul>
  );
}

/**
 * 照片墙——按张数自动换版式（显式指定了 grid / masonry / row 时用指定的）：
 * 1 张 → 大幅单图；2 张 → 并排两张；3–4 张 → 马赛克（第一张占两格）；5 张以上 → 瀑布流。
 * 没有照片就不出现这一栏。
 */
export function Gallery({ section, ctx, variant, auto }: BlockProps) {
  const n = section.facts.length;
  const style = !auto
    ? variant
    : n === 1
      ? "single"
      : n === 2
        ? "pair"
        : n <= 4
          ? "mosaic"
          : "masonry";
  return (
    <ul className={`jp-gallery jp-gallery-${style}`} data-n={n}>
      {section.facts.map((f) => {
        const d = dataOf<GalleryItem>(f);
        return (
          <li key={f.id}>
            <figure className="jp-gallery-item">
              <Img image={d.image} ctx={ctx} />
              {d.caption ? <figcaption>{d.caption}</figcaption> : null}
            </figure>
          </li>
        );
      })}
    </ul>
  );
}
