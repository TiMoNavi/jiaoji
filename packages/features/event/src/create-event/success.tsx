import { joinOptions, waitlistEnabled, type OwnedEvent } from "@jiaoji/schema";
import { CopyButton } from "@jiaoji/web-kit/event/copy-button";
import { Poster, PosterDialog, invitationSource } from "@jiaoji/web-kit/poster";
import { timeText } from "./model";

export function invitation(event: OwnedEvent, link: string) {
  const { info, join_policy } = event;
  const limited = info.capacity && join_policy !== "roster";
  const count = limited
    ? "限 " + info.capacity + " 人" + (waitlistEnabled(info) ? "，满了可以排候补" : "")
    : "";
  const heading = [info.title, timeText(info), info.location, count].filter(Boolean).join("\n");
  return [heading, info.description, "点这里" + joinOptions[join_policy].button + "：" + link]
    .filter(Boolean)
    .join("\n\n");
}

type InvitationProps = { event: OwnedEvent; url: string };
function InviteActions({ event, url }: InvitationProps) {
  const poster = {
    id: "issued",
    eventId: event.id,
    posterId: event.settings.poster_id,
    code: event.code,
    info: event.info,
    url,
  };
  return (
    <div className="ce-mini">
      <div className="ce-poster">
        <Poster {...poster} />
      </div>
      <div className="ce-actions">
        <PosterDialog
          label="二维码海报"
          className="ce-secondary"
          title={event.info.title}
          source={invitationSource(poster)}
        />
        <CopyButton label="复制链接" value={url} className="ce-secondary" />
        <a href={"/e/" + event.code} className="ce-secondary">
          看邀请页
        </a>
      </div>
    </div>
  );
}

export function Success({ event }: { event: OwnedEvent }) {
  const url = window.location.origin + "/e/" + event.code;
  const message = invitation(event, url);
  return (
    <div className="host-surface ce-flow">
      <header className="ce-head">
        <a href="/events">我的活动</a>
        <span />
        <a href={"/organizer/" + event.id}>进后台</a>
      </header>
      <div className="ce-body">
        <section className="ce-done">
          <h1>发布好了</h1>
          <p>把它发出去，就有人来了</p>
        </section>
        <div className="ce-sections ce-invite">
          <InviteActions event={event} url={url} />
          <section className="ce-message">
            <h2>发到微信群的话，已经写好</h2>
            <p>{message}</p>
          </section>
        </div>
      </div>
      <footer className="ce-foot">
        <CopyButton value={message} label="复制这段话" className="host-primary" />
      </footer>
    </div>
  );
}
