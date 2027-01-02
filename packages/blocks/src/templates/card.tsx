import { dataOf } from "../model";
import type { RenderContext } from "../context";
import type { PageModel } from "../model";
import { Chip, Icon, Portrait, hostOf } from "../parts";
import type {
  AboutItem,
  CoverItem,
  Fact,
  ExperienceItem,
  LinkItem,
  OfferItem,
  SeekingItem,
} from "../types";

function cardDetails(model: PageModel) {
  const factsOf = (type: string) =>
    model.sections.filter((s) => s.node.type === type).flatMap((s) => s.facts);

  const cover = factsOf("cover")[0];
  const abouts = factsOf("about").map((f) => dataOf<AboutItem>(f));
  const now = abouts.find((a) => a.kind === "now");
  const exp = factsOf("experience")[0];
  const headline =
    (cover ? dataOf<CoverItem>(cover).headline : undefined) ??
    (now && now.kind === "now" ? now.position : undefined) ??
    (exp ? dataOf<ExperienceItem>(exp).title : undefined);

  // 标签只取本人写的标签；“能给”单独占一行，不在两处重复
  const tags = abouts.flatMap((a) => (a.kind === "tags" ? a.tags : [])).slice(0, 3);

  const offer = factsOf("offers")[0];
  const offerText = offer
    ? dataOf<OfferItem>(offer).title
    : exp
      ? dataOf<ExperienceItem>(exp).resources
      : undefined;
  const seek = factsOf("seeking").find((f) => dataOf<SeekingItem>(f).status !== "found");
  const links = factsOf("links").slice(0, 4);
  const hasContact = model.sections.some((s) => s.node.type === "contact");
  return { headline, tags, offerText, seek, links, hasContact };
}

function CardLines({ offerText, seek }: { offerText?: string; seek?: Fact }) {
  if (!offerText && !seek) return null;
  return (
    <dl className="jp-card-lines">
      {offerText ? (
        <div>
          <dt>能给</dt>
          <dd>{offerText}</dd>
        </div>
      ) : null}
      {seek ? (
        <div>
          <dt>这次来</dt>
          <dd>{dataOf<SeekingItem>(seek).title}</dd>
        </div>
      ) : null}
    </dl>
  );
}

function CardLinks({ links }: { links: Fact[] }) {
  if (!links.length) return null;
  return (
    <ul className="jp-card-links">
      {links.map((fact) => {
        const link = dataOf<LinkItem>(fact);
        return (
          <li key={fact.id}>
            <a
              href={link.href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              title={link.title}
            >
              <Icon name={link.platform ?? "link"} size={16} />
              <span>{hostOf(link.href)}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * card（单屏名片）：头像、定位、最多 3 个标签、能给和“这次来”各一条、联系入口。
 * 内容很少也要好看：缺哪块就不出哪块，不留空框。
 */
export function CardTemplate({ model, ctx }: { model: PageModel; ctx: RenderContext }) {
  const { headline, tags, offerText, seek, links, hasContact } = cardDetails(model);
  return (
    <main className="jp-cardpage">
      <article className="jp-cardface">
        <Portrait
          image={ctx.owner.avatar}
          name={ctx.owner.displayName}
          ctx={ctx}
          className="jp-card-portrait"
        />
        <h1 className="jp-card-name">{ctx.unnamed ? "Hello," : ctx.owner.displayName}</h1>
        {headline ? <p className="jp-card-headline">{headline}</p> : null}
        {tags.length > 0 ? (
          <ul className="jp-tags jp-tags-center">
            {tags.map((t, i) => (
              <li key={`${t}-${i}`}>
                <Chip>{t}</Chip>
              </li>
            ))}
          </ul>
        ) : null}
        <CardLines offerText={offerText} seek={seek} />
        <CardLinks links={links} />
        {hasContact ? (
          <button type="button" className="jp-cta" data-action="connect">
            想认识 TA
          </button>
        ) : null}
      </article>
    </main>
  );
}
