import { dataOf } from "../model";
import { DraftMark, Icon, Img, Portrait, QrPlaceholder, Scene, hostOf } from "../parts";
import { Markdown } from "../markdown";
import type { BlockProps, ContactProps, LinkItem, TextItem } from "../types";

const VERIFIED: Record<string, string> = {
  oauth_verified: "已验证归属",
  backlink_verified: "已验证归属",
};

function LinkHost({ link }: { link: LinkItem }) {
  const verified = VERIFIED[link.verification];
  return (
    <span className="jp-host">
      {hostOf(link.href)}
      {verified ? <span className="jp-verified">{verified}</span> : null}
    </span>
  );
}

function LinkCard({
  link,
  draft,
  ctx,
}: {
  link: LinkItem;
  draft: boolean;
  ctx: BlockProps["ctx"];
}) {
  return (
    <>
      <span className="jp-link-title">
        {link.title}
        <DraftMark show={draft} />
      </span>
      {link.preview ? (
        <figure className="jp-link-preview">
          <Img image={link.preview} ctx={ctx} />
        </figure>
      ) : (
        <figure className="jp-link-preview">
          <Scene seed={link.title} icon={link.platform ?? link.title} />
        </figure>
      )}
      <LinkHost link={link} />
    </>
  );
}

function LinkRow({ link, draft }: { link: LinkItem; draft: boolean }) {
  return (
    <>
      <span className="jp-link-ico">
        <Icon name={link.platform ?? "link"} size={18} />
      </span>
      <span className="jp-link-text">
        <span className="jp-link-title">
          {link.title}
          <DraftMark show={draft} />
        </span>
        {link.description ? <span className="jp-link-desc">{link.description}</span> : null}
      </span>
      <LinkHost link={link} />
    </>
  );
}

/**
 * 外链。previews：有预览图用图；没有就是“平台图标 + 域名”的行卡，不放空画面。
 * 只有一两条时用行卡（比空的大卡好看），三条以上且大多有图才用图卡。
 */
export function Links({ section, ctx, variant }: BlockProps) {
  const items = section.facts.map((fact) => ({ fact, link: dataOf<LinkItem>(fact) }));
  const imageCards = variant === "previews" && section.media.photos >= 2;
  return (
    <ul
      className={`jp-links ${imageCards ? "jp-links-cards" : "jp-links-rows"}`}
      data-n={Math.min(items.length, 5)}
    >
      {items.map(({ fact, link }) => {
        const draft = ctx.ownerView && fact.status === "draft";
        return (
          <li key={fact.id}>
            <a
              className="jp-link"
              href={link.href}
              target="_blank"
              rel="noopener noreferrer nofollow"
            >
              {imageCards ? (
                <LinkCard link={link} draft={draft} ctx={ctx} />
              ) : (
                <LinkRow link={link} draft={draft} />
              )}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

const CHANNEL_ICON: Record<string, string> = {
  wechat: "MessageCircle",
  feishu: "Send",
  community: "Users",
  email: "Mail",
  phone: "Phone",
  link: "Link2",
  other: "Link2",
};

type Channels = BlockProps["ctx"]["channels"];

function ContactCodes({ qrs, ctx }: { qrs: Channels; ctx: BlockProps["ctx"] }) {
  if (!qrs.length) return null;
  return (
    <ul className="jp-qr-list" data-n={Math.min(qrs.length, 3)}>
      {qrs.map((channel) => (
        <li key={channel.id} className="jp-qr">
          <span className="jp-qr-label">
            <Icon name={CHANNEL_ICON[channel.kind]} size={16} />
            {channel.label}
          </span>
          <figure className="jp-qr-frame">
            {channel.qr ? (
              <Img image={channel.qr} ctx={ctx} />
            ) : (
              <QrPlaceholder seed={channel.id} />
            )}
          </figure>
          {channel.note ? <span className="jp-qr-note">{channel.note}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function ContactLinks({ lines }: { lines: Channels }) {
  if (!lines.length) return null;
  return (
    <ul className="jp-contact-links">
      {lines.map((channel) => (
        <li key={channel.id}>
          {channel.href ? (
            <a href={channel.href} target="_blank" rel="noopener noreferrer nofollow">
              {channel.label}
            </a>
          ) : (
            <span>
              {channel.label}：{channel.value}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function ContactDescription({ details, ctx }: { details: ContactProps; ctx: BlockProps["ctx"] }) {
  return (
    <div className="jp-contact-text">
      {details.topics.length > 0 ? (
        <p className="jp-contact-topics">{details.topics.join(" · ")}</p>
      ) : null}
      <p className="jp-contact-headline">{details.headline ?? "想认识我，可以从这里开始"}</p>
      {details.description ? <p className="jp-contact-desc">{details.description}</p> : null}
      {ctx.channels.length === 0 ? (
        <>
          <button type="button" className="jp-cta" data-action="connect">
            想认识 TA →
          </button>
          <p className="jp-contact-note">
            联系渠道由本人决定对谁可见。
            {ctx.ownerView ? "（在联系方式面板里设置）" : ""}
          </p>
        </>
      ) : null}
    </div>
  );
}

/**
 * 联系入口（版式参考 Amber 的“联系我”）：左边话题 + 大标题 + 说明，右边头像；
 * 下面是二维码行（微信 / 飞书 / 社群，图标 + 名称 + 二维码），再下面是一行竖线分隔的链接和邮箱。
 *
 * 联系渠道**不在 profileData 里**：由联系方式服务按访问者权限筛好，经 `channels` 传进来。
 * 没有渠道（权限不够 / 本人没填）时只显示“想认识 TA”入口，由对方发起交换请求。
 */
export function Contact({ ctx, props }: BlockProps) {
  const p = props as ContactProps;
  const qrs = ctx.channels.filter(
    (c) => c.kind === "wechat" || c.kind === "feishu" || c.kind === "community",
  );
  const lines = ctx.channels.filter((c) => !qrs.includes(c));
  return (
    <div className="jp-contact-wrap">
      <div className={`jp-contact ${ctx.owner.avatar ? "jp-contact-photo" : ""}`}>
        <ContactDescription details={p} ctx={ctx} />
        {ctx.owner.avatar ? (
          <Portrait
            image={ctx.owner.avatar}
            name={ctx.owner.displayName}
            ctx={ctx}
            className="jp-contact-portrait"
          />
        ) : null}
      </div>
      <ContactCodes qrs={qrs} ctx={ctx} />
      <ContactLinks lines={lines} />
    </div>
  );
}

/** 文本：Markdown 子集，plain / callout */
export function Text({ section, variant }: BlockProps) {
  return (
    <div className="jp-text-list">
      {section.facts.map((f) => (
        <div
          key={f.id}
          className={variant === "callout" ? "jp-callout jp-callout-block" : "jp-text"}
        >
          <Markdown source={dataOf<TextItem>(f).markdown} />
        </div>
      ))}
    </div>
  );
}
