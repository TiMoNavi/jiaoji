import { DefaultAvatar } from "../avatar-art";
import { dataOf } from "../model";
import { DraftMark, Icon, Img, Mesh } from "../parts";
import type { AboutItem, AboutProps, BlockProps, Fact, CoverItem, CoverProps } from "../types";

/**
 * 一句话定位拆成两段：在逗号、分号或破折号处断开，第二段用深紫。
 * 只是排版：文字不改，找不到合适的断点就整句一段。
 */
export function splitHeadline(text: string): [string, string] | null {
  if (text.length < 16) return null;
  const mid = text.length / 2;
  let best = -1;
  for (let i = 4; i < text.length - 4; i++) {
    if (!"，,；;—–".includes(text[i]!)) continue;
    if (best < 0 || Math.abs(i - mid) < Math.abs(best - mid)) best = i;
  }
  if (best < 0) return null;
  const at = text[best] === "—" || text[best] === "–" ? best : best + 1;
  return [
    text.slice(0, at).trim(),
    text
      .slice(at)
      .replace(/^[—–\s]+/, "")
      .trim(),
  ];
}

function coverGreeting(item: CoverItem, ctx: BlockProps["ctx"]) {
  return item.greeting
    ? ctx.unnamed
      ? item.greeting
      : `${item.greeting} ${ctx.owner.displayName}`
    : ctx.unnamed
      ? "Hello,"
      : ctx.owner.displayName;
}

/**
 * 封面（版式参考 references/profile-template 的首屏）：左边是 Georgia 大字问候或名字、
 * 一句话定位、开场段、斜体座右铭；右边有照片用照片，没有就是“星座”图形。
 */
export function Cover({ section, ctx, variant, props }: BlockProps) {
  const fact = section.facts[0];
  if (!fact) return null;
  const item = dataOf<CoverItem>(fact);
  const p = props as CoverProps;
  const photo = p.image ?? ctx.owner.avatar;
  const compact = variant === "compact";
  const parts = splitHeadline(item.headline);
  const big = coverGreeting(item, ctx);
  return (
    <header className={`jp-cover ${compact || !photo ? "jp-cover-compact" : ""}`}>
      <div className="jp-cover-copy">
        <p className="jp-greeting">{big}</p>
        <h1 className="jp-headline">
          {parts ? (
            <>
              {parts[0]} <span className="jp-headline-2">{parts[1]}</span>
            </>
          ) : (
            item.headline
          )}
          <DraftMark show={ctx.ownerView && fact.status === "draft"} />
        </h1>
        {item.intro ? <p className="jp-intro">{item.intro}</p> : null}
        {item.motto ? <p className="jp-motto">{item.motto}</p> : null}
      </div>
      {compact ? null : photo ? (
        <figure className="jp-cover-photo">
          <Img image={photo} ctx={ctx} eager />
        </figure>
      ) : (
        <Mesh />
      )}
    </header>
  );
}

type AboutRow = { fact: Fact; item: AboutItem };
type AboutRows = { items: AboutRow[]; ownerView: boolean };

function BiographicalFacts({ items, ownerView }: AboutRows) {
  const infos = items.filter((x) => x.item.kind === "info");
  const bios = items.filter((x) => x.item.kind === "bio");
  return (
    <>
      {bios.map(({ fact, item }) =>
        item.kind === "bio" ? (
          <p key={fact.id} className="jp-bio-text">
            {item.text}
            <DraftMark show={ownerView && fact.status === "draft"} />
          </p>
        ) : null,
      )}
      {infos.length > 0 ? (
        <dl className="jp-bio-facts">
          {infos.map(({ fact, item }) =>
            item.kind === "info" ? (
              <div key={fact.id}>
                <dt>{item.label}</dt>
                <dd>
                  {item.value}
                  <DraftMark show={ownerView && fact.status === "draft"} />
                </dd>
              </div>
            ) : null,
          )}
        </dl>
      ) : null}
    </>
  );
}

function CurrentWork({ items }: { items: AboutRow[] }) {
  const nows = items.filter((x) => x.item.kind === "now");
  return (
    <>
      {nows.map(({ fact, item }) =>
        item.kind === "now" ? (
          <div key={fact.id} className="jp-current">
            <p className="jp-role">
              {item.title ? `${item.title}：` : ""}
              {item.position}
            </p>
            {item.paragraphs.map((t, i) => (
              <p key={i} className="jp-current-line">
                {t}
              </p>
            ))}
          </div>
        ) : null,
      )}
    </>
  );
}

function TagsAndMottos({ items }: { items: AboutRow[] }) {
  const tags = items.flatMap((x) => (x.item.kind === "tags" ? x.item.tags : []));
  const mottos = items.filter((x) => x.item.kind === "motto");
  return (
    <>
      {tags.length > 0 ? (
        <ul className="jp-tags">
          {tags.map((t, i) => (
            <li key={`${t}-${i}`}>{t}</li>
          ))}
        </ul>
      ) : null}
      {mottos.map(({ fact, item }) =>
        item.kind === "motto" ? (
          <p key={fact.id} className="jp-callout">
            <strong>Motto</strong>
            {item.motto}
          </p>
        ) : null,
      )}
    </>
  );
}

/**
 * 关于我（版式参考模板的“关于”）：有照片时左边是照片、右边是文字；
 * 基本信息是“标签：内容”的圆点列表，“现在在做”用斜体职位，标签是淡紫底，座右铭是淡紫提示框。
 * 没有头像照片时用长方形卡通默认图占位，版式不变。
 */
export function About({ section, ctx, props }: BlockProps) {
  const p = props as AboutProps;
  const items = section.facts.map((fact) => ({ fact, item: dataOf<AboutItem>(fact) }));
  const portrait = p.portrait ?? ctx.owner.avatar;
  return (
    <div className="jp-bio-layout jp-has-portrait">
      {portrait ? (
        <figure className="jp-bio-portrait">
          <Img image={portrait} ctx={ctx} />
        </figure>
      ) : (
        <figure className="jp-bio-portrait">
          <DefaultAvatar shape="rect" />
        </figure>
      )}
      <div className="jp-bio">
        <BiographicalFacts items={items} ownerView={ctx.ownerView} />
        <CurrentWork items={items} />
        <TagsAndMottos items={items} />
      </div>
    </div>
  );
}

export { Icon };
