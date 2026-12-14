import { dataOf } from "../model";
import { DraftMark, Icon, Img, Portrait, QrPlaceholder, Scene, hostOf } from "../parts";
import { Markdown } from "../markdown";
import type { BlockProps, ContactProps, LinkItem, TextItem } from "../types";

const VERIFIED: Record<string, string> = {
  oauth_verified: "已验证归属",
  backlink_verified: "已验证归属",
};

/**
 * 外链。previews：有预览图用图；没有就是“平台图标 + 域名”的行卡，不放空画面。
 * 只有一两条时用行卡（比空的大卡好看），三条以上且大多有图才用图卡。
 */
export function Links({ section, ctx, variant }: BlockProps) {
  const items = section.facts.map((f) => ({ f, d: dataOf<LinkItem>(f) }));
  const imageCards = variant === "previews" && section.media.photos >= 2;
  return (
    <ul
      className={`jp-links ${imageCards ? "jp-links-cards" : "jp-links-rows"}`}
      data-n={Math.min(items.length, 5)}
    >
      {items.map(({ f, d }) => {
        const verified = VERIFIED[d.verification];
        return (
          <li key={f.id}>
            <a className="jp-link" href={d.href} target="_blank" rel="noopener noreferrer nofollow">
              {imageCards ? (
                <>
                  <span className="jp-link-title">
                    {d.title}
                    <DraftMark show={ctx.ownerView && f.status === "draft"} />
                  </span>
                  {d.preview ? (
                    <figure className="jp-link-preview">
                      <Img image={d.preview} ctx={ctx} />
                    </figure>
                  ) : (
                    <figure className="jp-link-preview">
                      <Scene seed={d.title} icon={d.platform ?? d.title} />
                    </figure>
                  )}
                  <span className="jp-host">
                    {hostOf(d.href)}
                    {verified ? <span className="jp-verified">{verified}</span> : null}
                  </span>
                </>
              ) : (
                <>
                  <span className="jp-link-ico">
                    <Icon name={d.platform ?? "link"} size={18} />
                  </span>
                  <span className="jp-link-text">
                    <span className="jp-link-title">
                      {d.title}
                      <DraftMark show={ctx.ownerView && f.status === "draft"} />
                    </span>
                    {d.description ? <span className="jp-link-desc">{d.description}</span> : null}
                  </span>
                  <span className="jp-host">
                    {hostOf(d.href)}
                    {verified ? <span className="jp-verified">{verified}</span> : null}
                  </span>
                </>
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
        <div className="jp-contact-text">
          {p.topics.length > 0 ? <p className="jp-contact-topics">{p.topics.join(" · ")}</p> : null}
          <p className="jp-contact-headline">{p.headline ?? "想认识我，可以从这里开始"}</p>
          {p.description ? <p className="jp-contact-desc">{p.description}</p> : null}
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
        {ctx.owner.avatar ? (
          <Portrait
            image={ctx.owner.avatar}
            name={ctx.owner.displayName}
            ctx={ctx}
            className="jp-contact-portrait"
          />
        ) : null}
      </div>
      {qrs.length > 0 ? (
        <ul className="jp-qr-list" data-n={Math.min(qrs.length, 3)}>
          {qrs.map((c) => (
            <li key={c.id} className="jp-qr">
              <span className="jp-qr-label">
                <Icon name={CHANNEL_ICON[c.kind]} size={16} />
                {c.label}
              </span>
              <figure className="jp-qr-frame">
                {c.qr ? <Img image={c.qr} ctx={ctx} /> : <QrPlaceholder seed={c.id} />}
              </figure>
              {c.note ? <span className="jp-qr-note">{c.note}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {lines.length > 0 ? (
        <ul className="jp-contact-links">
          {lines.map((c) => (
            <li key={c.id}>
              {c.href ? (
                <a href={c.href} target="_blank" rel="noopener noreferrer nofollow">
                  {c.label}
                </a>
              ) : (
                <span>
                  {c.label}：{c.value}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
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
