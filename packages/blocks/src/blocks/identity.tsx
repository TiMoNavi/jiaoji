import { PixelAvatar } from "../avatar-art";
import { dataOf } from "../model";
import { DraftMark, Icon, Img, Mesh } from "../parts";
import type { AboutItem, AboutProps, BlockProps, CoverItem, CoverProps } from "../types";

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

/**
 * 封面（版式参考 references/profile-template 的首屏）：左边是 Georgia 大字问候或名字、
 * 一句话定位、开场段、斜体座右铭；右边有照片用照片，没有就是“星座”图形。
 */
export function Cover({ section, ctx, variant, props }: BlockProps) {
  const fact = section.facts[0];
  if (!fact) return null;
  const d = dataOf<CoverItem>(fact);
  const p = props as CoverProps;
  const photo = p.image ?? ctx.owner.avatar;
  const compact = variant === "compact";
  const parts = splitHeadline(d.headline);
  const big = d.greeting
    ? ctx.unnamed
      ? d.greeting
      : `${d.greeting} ${ctx.owner.displayName}`
    : ctx.unnamed
      ? "Hello,"
      : ctx.owner.displayName;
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
            d.headline
          )}
          <DraftMark show={ctx.ownerView && fact.status === "draft"} />
        </h1>
        {d.intro ? <p className="jp-intro">{d.intro}</p> : null}
        {d.motto ? <p className="jp-motto">{d.motto}</p> : null}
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

/**
 * 关于我（版式参考模板的“关于”）：有照片时左边是照片、右边是文字；
 * 基本信息是“标签：内容”的圆点列表，“现在在做”用斜体职位，标签是淡紫底，座右铭是淡紫提示框。
 * 没有头像照片时用默认头像（像素风小人）占位，版式不变。
 */
export function About({ section, ctx, props }: BlockProps) {
  const p = props as AboutProps;
  const items = section.facts.map((f) => ({ f, d: dataOf<AboutItem>(f) }));
  const infos = items.filter((x) => x.d.kind === "info");
  const nows = items.filter((x) => x.d.kind === "now");
  const tags = items.flatMap((x) => (x.d.kind === "tags" ? x.d.tags : []));
  const bios = items.filter((x) => x.d.kind === "bio");
  const mottos = items.filter((x) => x.d.kind === "motto");
  const portrait = p.portrait ?? ctx.owner.avatar;
  return (
    <div className="jp-bio-layout jp-has-portrait">
      {portrait ? (
        <figure className="jp-bio-portrait">
          <Img image={portrait} ctx={ctx} />
        </figure>
      ) : (
        <figure className="jp-bio-portrait jp-bio-portrait-art" data-placeholder="avatar" aria-hidden="true">
          <PixelAvatar crop="tall" />
        </figure>
      )}
      <div className="jp-bio">
        {bios.map(({ f, d }) =>
          d.kind === "bio" ? (
            <p key={f.id} className="jp-bio-text">
              {d.text}
              <DraftMark show={ctx.ownerView && f.status === "draft"} />
            </p>
          ) : null,
        )}
        {infos.length > 0 ? (
          <dl className="jp-bio-facts">
            {infos.map(({ f, d }) =>
              d.kind === "info" ? (
                <div key={f.id}>
                  <dt>{d.label}</dt>
                  <dd>
                    {d.value}
                    <DraftMark show={ctx.ownerView && f.status === "draft"} />
                  </dd>
                </div>
              ) : null,
            )}
          </dl>
        ) : null}
        {nows.map(({ f, d }) =>
          d.kind === "now" ? (
            <div key={f.id} className="jp-current">
              <p className="jp-role">
                {d.title ? `${d.title}：` : ""}
                {d.position}
              </p>
              {d.paragraphs.map((t, i) => (
                <p key={i} className="jp-current-line">
                  {t}
                </p>
              ))}
            </div>
          ) : null,
        )}
        {tags.length > 0 ? (
          <ul className="jp-tags">
            {tags.map((t, i) => (
              <li key={`${t}-${i}`}>{t}</li>
            ))}
          </ul>
        ) : null}
        {mottos.map(({ f, d }) =>
          d.kind === "motto" ? (
            <p key={f.id} className="jp-callout">
              <strong>Motto</strong>
              {d.motto}
            </p>
          ) : null,
        )}
      </div>
    </div>
  );
}

export { Icon };
