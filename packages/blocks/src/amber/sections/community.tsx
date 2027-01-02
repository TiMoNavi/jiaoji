import { QrList } from "../qr";
import type { AmberData, AmberContact, AmberInterest } from "../types";
import { AmberIcon, Heading, Limited, Section } from "./elements";
import { Photo } from "./photo";
/* ------------------------------ 合作方式 / 兴趣（图标 + 一句话的列表） ------------------------------ */

export function InterestList({ items }: { items: AmberInterest[] }) {
  return (
    <ul className="interest-list">
      {items.map(({ title, note, description, icon, href }, i) => (
        <li key={`${title}-${i}`}>
          <h3 className="item-with-icon">
            <AmberIcon name={icon} />
            {href ? (
              <a href={href} className="text-link" rel="noopener noreferrer nofollow">
                <Limited as="span" className="interest-title" text={title} />
              </a>
            ) : (
              <Limited as="span" className="interest-title" text={title} />
            )}
          </h3>
          {note ? <Limited as="p" className="role" text={note} /> : null}
          {description ? (
            <Limited as="p" className="interest-description" text={description} />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function Collaboration({ data }: { data: AmberData }) {
  const c = data.collaboration;
  if (!c) return null;
  return (
    <Section
      id="collaboration"
      draft={data.drafts?.["collaboration"]}
      title={c.title}
      subtitle={c.subtitle}
    >
      <InterestList items={c.items} />
    </Section>
  );
}

/** “我能帮你什么”“本场想找”“可以问我”：不是模板里的模块，沿用“具体合作方式”的版式 */
export function Lists({ data }: { data: AmberData }) {
  return (
    <>
      {(data.lists ?? []).map((l) => (
        <Section
          key={l.id}
          id={l.id}
          draft={data.drafts?.[l.id]}
          title={l.title}
          subtitle={l.subtitle}
          icon={l.icon}
        >
          <InterestList items={l.items} />
        </Section>
      ))}
    </>
  );
}
/* ------------------------------------ 联系我 ------------------------------------ */
function ContactBody({
  contact,
  avatarUrls,
}: {
  contact: AmberContact;
  avatarUrls: AmberData["avatarUrls"];
}) {
  const hasCodes = contact.qrCodes.length > 0;
  const headline =
    !hasCodes && contact.headlineWithoutCodes ? contact.headlineWithoutCodes : contact.headline;
  return (
    <div className="contact-card-body">
      <div className="contact-intro has-avatar">
        <div>
          {contact.topics?.length ? (
            <p className="contact-topics">{contact.topics.join(" · ")}</p>
          ) : null}
          {headline ? <h3 className="contact-headline">{headline}</h3> : null}
          {contact.description ? <p>{contact.description}</p> : null}
        </div>
        <div className="contact-portrait">
          <Photo portrait="contact" media={contact.avatar} fallback={avatarUrls?.contact} />
        </div>
      </div>
      {hasCodes ? <QrList codes={contact.qrCodes} /> : null}
    </div>
  );
}

function ContactLink({ item }: { item: AmberContact["links"][number] }) {
  if (item.choose)
    return (
      <button
        className="text-link"
        type="button"
        onClick={item.choose}
        data-locked={item.locked || undefined}
        title={item.title}
      >
        {item.title}
      </button>
    );
  return item.href ? (
    <a href={item.href} className="text-link" rel="noopener noreferrer nofollow">
      {item.title}
    </a>
  ) : (
    <span className="text-link">{item.title}</span>
  );
}

export function Contact({ data }: { data: AmberData }) {
  const contact = data.contact;
  if (!contact) return null;
  return (
    <section className="section" id="contact" aria-labelledby="contact-heading">
      <div className="contact-card">
        <Heading
          id="contact"
          title={contact.title}
          subtitle={contact.subtitle}
          icon="mail"
          draft={data.drafts?.["contact"]}
        />
        <ContactBody contact={contact} avatarUrls={data.avatarUrls} />
      </div>
      {contact.links.length ? (
        <ul className="contact-links">
          {contact.links.map((item, index) => (
            <li key={index}>
              <ContactLink item={item} />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
/* ------------------------------------ 生活与兴趣 ------------------------------------ */

export function Life({ data }: { data: AmberData }) {
  const l = data.life;
  if (!l) return null;
  return (
    <Section id="life" draft={data.drafts?.["life"]} title={l.title} subtitle={l.subtitle}>
      <div className="life-content">
        {l.photos.length ? (
          <div className="life-gallery">
            {l.photos.map((p, i) => {
              const long = p.caption && ([...p.caption].length > 24 || p.caption.includes("\n"));
              return (
                <figure key={`${p.src}-${i}`} className={long ? "long-caption" : undefined}>
                  <Photo media={p} />
                  {p.caption ? <figcaption>{p.caption}</figcaption> : null}
                </figure>
              );
            })}
          </div>
        ) : null}
        {l.interests.length ? <InterestList items={l.interests} /> : null}
      </div>
    </Section>
  );
}
