"use client";

/**
 * 点开一个人的简卡：头像、名字、一句话、标签、能给什么、想找什么，再给一个去完整主页的入口。
 * 内容读 GET /profiles/{handle}/page（本人发布过的画像，按访问者的身份裁剪）。
 * 这里不显示联系方式：交换联系方式只能由本人在界面上点击，不在活动主页上露出。
 */
import type { EventPerson, ProfileData } from "@jiaoji/schema";
import { useEffect, useRef, useState } from "react";
import { api } from "@jiaoji/api-client";
import { avatarStyle, avatarText } from "@jiaoji/web-kit/event/avatar";

type Loaded = { state: "loading" } | { state: "none" } | { state: "ready"; page: ProfileData };

/** 从发布页的事实里取简卡要显示的几项 */
function summarize(page: ProfileData) {
  const of = (block: string) => page.facts.filter((f) => f.block === block).map((f) => f.text);
  return {
    tagline: of("cover")[0],
    tags: page.facts.flatMap((f) => {
      const data = f.data as { kind?: string; tags?: unknown };
      return data.kind === "tags" && Array.isArray(data.tags)
        ? data.tags.filter((t): t is string => typeof t === "string")
        : [];
    }),
    offers: of("offers"),
    seeking: of("seeking")[0],
  };
}

type PersonCardProps = {
  person: EventPerson | null;
  onClose: () => void;
};

function usePersonCard(person: EventPerson | null) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!person) {
      if (element.open) element.close();
      return;
    }
    if (!element.open) element.showModal();
    if (!person.handle) {
      setLoaded({ state: "none" });
      return;
    }
    setLoaded({ state: "loading" });
    let current = true;
    api<{ profile: ProfileData }>(`/profiles/${encodeURIComponent(person.handle)}/page`).then(
      ({ profile }) => current && setLoaded({ state: "ready", page: profile }),
      () => current && setLoaded({ state: "none" }),
    );
    return () => {
      current = false;
    };
  }, [person]);
  return { dialog, loaded };
}

type Summary = ReturnType<typeof summarize>;

function PersonHeading({
  name,
  photo,
  person,
  summary,
}: {
  name: string;
  photo?: string;
  person: EventPerson;
  summary: Summary | null;
}) {
  return (
    <header>
      {photo ? <img src={photo} alt="" /> : <b style={avatarStyle(name)}>{avatarText(name)}</b>}
      <div>
        <h3>
          {name}
          {person.role === "organizer" && <small>主办方</small>}
        </h3>
        {summary?.tagline && <p>{summary.tagline}</p>}
      </div>
    </header>
  );
}

function PersonSummary({ summary }: { summary: Summary }) {
  return (
    <div className="ev-person-body">
      {summary.tags.length > 0 && (
        <ul className="ev-person-tags" aria-label="标签">
          {summary.tags.slice(0, 5).map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      )}
      {summary.offers.length > 0 && (
        <section>
          <h4>能给</h4>
          <ul>
            {summary.offers.slice(0, 3).map((offer) => (
              <li key={offer}>{offer}</li>
            ))}
          </ul>
        </section>
      )}
      {summary.seeking && (
        <section>
          <h4>想找</h4>
          <p>{summary.seeking}</p>
        </section>
      )}
    </div>
  );
}

function ProfileStatus({ loaded }: { loaded: Loaded }) {
  return (
    <>
      {loaded.state === "loading" && <p className="ev-person-note">正在打开…</p>}
      {loaded.state === "none" && (
        <p className="ev-person-note">TA 还没有公开的画像主页，现在只能看到名字。</p>
      )}
    </>
  );
}

export function PersonCard({ person, onClose }: PersonCardProps) {
  const { dialog, loaded } = usePersonCard(person);
  const page = loaded.state === "ready" ? loaded.page : null;
  const summary = page ? summarize(page) : null;
  const name = person?.display_name ?? "";
  const photo = page?.owner.avatar?.src;

  return (
    <dialog
      ref={dialog}
      className="ev-person-dialog"
      aria-label={name ? `${name} 的简卡` : "简卡"}
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current?.close()}
    >
      {person && (
        <div className="ev-person">
          <button
            type="button"
            className="ev-person-close"
            aria-label="关闭"
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
          <PersonHeading name={name} photo={photo} person={person} summary={summary} />
          <ProfileStatus loaded={loaded} />
          {summary && <PersonSummary summary={summary} />}
          {person.handle && (
            <a className="ev-primary" href={`/p/${encodeURIComponent(person.handle)}`}>
              看完整主页
            </a>
          )}
        </div>
      )}
    </dialog>
  );
}
