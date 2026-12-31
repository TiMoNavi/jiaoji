import { useLayoutEffect, useRef } from "react";
import { joinOptions, waitlistEnabled, type OwnedEvent } from "@jiaoji/schema";
import { CopyButton } from "@jiaoji/web-kit/event/copy-button";
import {
  Poster,
  PosterDialog,
  invitationSource,
  useInvitationDownload,
} from "@jiaoji/web-kit/poster";
import { timeText } from "./model";
import { InvitationPreview } from "./invitation-preview";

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
function DownloadStatus({ error, started }: ReturnType<typeof useInvitationDownload>) {
  if (error)
    return (
      <p role="alert" className="ce-download">
        {error} 请点“保存海报”重试。
      </p>
    );
  if (!started) return null;
  return (
    <p role="status" className="ce-download">
      已请求下载。也可以打开“二维码海报”，长按图片保存。
    </p>
  );
}

function InviteActions({ event, url }: InvitationProps) {
  const save = useInvitationDownload(event.info.title);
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
      <div className="ce-poster" ref={save.preview}>
        <Poster {...poster} />
      </div>
      <div className="ce-actions">
        <PosterDialog
          label="二维码海报"
          className="ce-secondary"
          title={event.info.title}
          source={invitationSource(poster)}
        />
        <button
          type="button"
          className="ce-secondary"
          disabled={save.saving}
          aria-busy={save.saving}
          onClick={save.download}
        >
          {save.saving ? "正在生成…" : "保存海报"}
        </button>
        <CopyButton label="复制链接" value={url} className="ce-secondary" />
        <InvitationPreview event={event} className="ce-view-invitation" />
      </div>
      <DownloadStatus {...save} />
    </div>
  );
}

export function Success({ event }: { event: OwnedEvent }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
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
          <h1 ref={heading} tabIndex={-1}>
            发布好了
          </h1>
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
