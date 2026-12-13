"use client";

/**
 * 点开一个人的简卡：头像、名字、一句话、标签、能给什么、想找什么，再给一个去完整主页的入口。
 * 内容读 GET /profiles/{handle}（本人发布过的画像，按访问者的身份裁剪）。
 * 这里不显示联系方式：交换联系方式只能由本人在界面上点击，不在活动主页上露出。
 */
import type { EventPerson, PublicProfile } from "@jiaoji/schema";
import { useEffect, useRef, useState } from "react";
import { avatarUrl } from "@/lib/me";
import { api } from "./api";
import { avatarStyle, avatarText } from "./avatar";

type Snapshot = {
  role?: string;
  tags?: string[];
  opening?: string;
  offers?: string[];
  seeking?: string;
};

type Loaded = { state: "loading" } | { state: "none" } | { state: "ready"; profile: PublicProfile };

export function PersonCard({
  person,
  onClose,
}: {
  person: EventPerson | null;
  onClose: () => void;
}) {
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
    api<PublicProfile>(`/profiles/${encodeURIComponent(person.handle)}`).then(
      (profile) => current && setLoaded({ state: "ready", profile }),
      () => current && setLoaded({ state: "none" }),
    );
    return () => {
      current = false;
    };
  }, [person]);

  const profile = loaded.state === "ready" ? loaded.profile : null;
  const snapshot = (profile?.profile ?? null) as Snapshot | null;
  const name = person?.display_name ?? "";
  const photo = profile ? avatarUrl(profile.handle, profile.avatar_version) : undefined;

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
          <header>
            {photo ? (
              <img src={photo} alt="" />
            ) : (
              <b style={avatarStyle(name)}>{avatarText(name)}</b>
            )}
            <div>
              <h3>
                {name}
                {person.role === "organizer" && <small>主办方</small>}
              </h3>
              {snapshot?.role && <p>{snapshot.role}</p>}
            </div>
          </header>

          {loaded.state === "loading" && <p className="ev-person-note">正在打开…</p>}
          {loaded.state === "none" && (
            <p className="ev-person-note">TA 还没有公开的画像主页，现在只能看到名字。</p>
          )}
          {profile && !snapshot && (
            <p className="ev-person-note">TA 还没有发布画像，现在只能看到名字。</p>
          )}

          {snapshot && (
            <div className="ev-person-body">
              {snapshot.tags && snapshot.tags.length > 0 && (
                <ul className="ev-person-tags" aria-label="标签">
                  {snapshot.tags.slice(0, 5).map((tag) => (
                    <li key={tag}>{tag}</li>
                  ))}
                </ul>
              )}
              {snapshot.opening && <p className="ev-person-opening">{snapshot.opening}</p>}
              {snapshot.offers && snapshot.offers.length > 0 && (
                <section>
                  <h4>能给</h4>
                  <ul>
                    {snapshot.offers.slice(0, 3).map((offer) => (
                      <li key={offer}>{offer}</li>
                    ))}
                  </ul>
                </section>
              )}
              {snapshot.seeking && (
                <section>
                  <h4>想找</h4>
                  <p>{snapshot.seeking}</p>
                </section>
              )}
            </div>
          )}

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
