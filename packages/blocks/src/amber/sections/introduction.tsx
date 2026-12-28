import { CoverMesh } from "../cover-mesh";
import type { AmberData } from "../types";
import { AmberIcon, Facts, Heading, Limited, SECTION_ICON, Section } from "./elements";
import { ProfilePortrait } from "./photo";
/* ------------------------------------ 封面 ------------------------------------ */

export function Cover({ data, anchor }: { data: AmberData; anchor?: string }) {
  const { cover } = data;
  if (!cover) return null;
  return (
    <section className="cover" id={anchor ?? "cover"}>
      <div className="hero-grid" aria-hidden="true" />
      {cover.mesh ? <CoverMesh stillId={anchor} /> : null}
      <div className="cover-copy">
        <h1 className="visually-hidden">{data.name}</h1>
        <p className="greeting">{cover.greeting}</p>
        <p className="cover-intro">{cover.introduction}</p>
        {cover.motto ? <p className="cover-motto">{cover.motto}</p> : null}
      </div>
    </section>
  );
}

/* ------------------------------------ 首页 ------------------------------------ */

type OpeningProps = { data: AmberData; has: (id: string) => boolean; embedded?: boolean };

export function Opening({ data, has, embedded }: OpeningProps) {
  const o = data.opening;
  if (!o) return null;
  const shortcuts = (o.shortcuts ?? []).filter(({ id }) => has(id));
  return (
    <Section id="opening" draft={data.drafts?.["cover"]} title={o.title}>
      <div>
        {embedded && !data.about ? (
          <div className="opening-portrait">
            <ProfilePortrait media={data.logo} fallback={data.avatarUrls?.rect} />
          </div>
        ) : null}
        {o.updated ? <p className="opening-updated">{o.updated}</p> : null}
        {o.greeting || o.introduction ? (
          <div className="opening-copy">
            {o.greeting ? <p>{o.greeting}</p> : null}
            {o.introduction ? <p>{o.introduction}</p> : null}
          </div>
        ) : null}
        {shortcuts.length > 1 ? (
          <nav className="shortcut-grid" aria-label="快捷入口">
            {shortcuts.map(({ id, title, note, icon }) => (
              <a key={id} className="shortcut" href={`#${id}`}>
                <AmberIcon name={icon ?? SECTION_ICON[id]} />
                <Limited as="strong" className="shortcut-title" text={title} />
                {note ? <Limited as="small" className="shortcut-note" text={note} /> : null}
              </a>
            ))}
          </nav>
        ) : null}
      </div>
    </Section>
  );
}

/* ------------------------------------ 关于我 ------------------------------------ */

type AboutContent = NonNullable<AmberData["about"]>;

function Biography({ about }: { about: AboutContent }) {
  return (
    <>
      {about.bioTitle ? (
        <h3 className="bio-title" id="bio-intro">
          {about.bioTitle}
        </h3>
      ) : null}
      {(about.bioText ?? []).map((t, i) => (
        <p key={i} className="bio-text">
          {t}
        </p>
      ))}
      {about.facts?.length ? <Facts entries={about.facts} className="bio-facts" /> : null}
      {about.current ? (
        <div className="current-work" id="current-work">
          <h3>{about.current.title}</h3>
          {about.current.role ? <p className="role">{about.current.role}</p> : null}
          {(about.current.paragraphs ?? []).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
      ) : null}
      {about.tags?.length ? (
        <ul className="tags">
          {about.tags.map((tag, i) => (
            <li key={`${tag}-${i}`}>{tag}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

function portraitSize(about: AboutContent) {
  // 文字少时跟着缩小头像。手机让较长的正文绕过头像，回到完整行宽。
  const weight = [
    ...(about.bioText ?? []),
    about.bioTitle ?? "",
    ...(about.current?.paragraphs ?? []),
    about.current?.role ?? "",
    ...(about.facts ?? []).flat(),
    ...(about.tags ?? []),
    about.motto ?? "",
  ].join("").length;
  return weight < 70 ? "s" : weight < 180 ? "m" : "l";
}

function PortraitLayout({
  anchor = "about",
  about,
  data,
  children,
}: {
  anchor?: string;
  about: AboutContent;
  data: AmberData;
  children: React.ReactNode;
}) {
  const size = portraitSize(about);
  return (
    <section
      id={anchor}
      className="section about-portrait"
      data-portrait={size}
      aria-labelledby={anchor + "-heading"}
      data-draft={data.drafts?.["about"] || undefined}
    >
      <div className="bio-layout has-portrait">
        <ProfilePortrait media={about.portrait} fallback={data.avatarUrls?.rect} />
        <div className="bio">
          <Heading
            id={anchor}
            icon="user"
            title={about.title}
            subtitle={about.subtitle}
            draft={data.drafts?.["about"]}
          />
          {children}
        </div>
      </div>
    </section>
  );
}

export function About({ data, anchor }: { data: AmberData; anchor?: string }) {
  const about = data.about;
  if (!about) return null;
  const body = <Biography about={about} />;
  const motto = about.motto ? (
    <blockquote className="about-motto">
      <strong>Motto</strong>
      {about.motto}
    </blockquote>
  ) : null;
  // 有头像时，标题放进右列和正文一起，头像顶端和标题对齐；没有头像就走模板原来的结构
  if (about.portrait !== undefined) {
    return (
      <PortraitLayout anchor={anchor} about={about} data={data}>
        {body}
        {motto}
      </PortraitLayout>
    );
  }
  return (
    <Section
      id={anchor ?? "about"}
      icon="user"
      draft={data.drafts?.["about"]}
      title={about.title}
      subtitle={about.subtitle}
    >
      <div>
        <div className="bio-layout">
          <div className="bio">{body}</div>
        </div>
        {motto}
      </div>
    </Section>
  );
}
