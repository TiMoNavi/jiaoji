import { useLayoutEffect, useRef } from "react";
import { joinOptions, waitlistEnabled, type OwnedEvent } from "@jiaoji/schema";
import { Cloud, CloudState, PropIcon } from "@jiaoji/web-kit/sky";
import { CopyButton } from "@jiaoji/web-kit/event/copy-button";
import {
  Poster,
  PosterDialog,
  invitationSource,
  useInvitationDownload,
} from "@jiaoji/web-kit/poster";
import { timeText } from "./model";
import { InvitationPreview } from "./invitation-preview";
import { useEventTime } from "../event-clock";
import { canApply, capacityHint, invitationStatus, joinLabel } from "../invitation-state";
import { invitationPoster } from "../poster";

function invitationText(event: OwnedEvent, link: string, now: number) {
  const state = invitationStatus(event, now);
  const { info, join_policy, ended } = state;
  const available = canApply(state, ended, null);
  const label = joinLabel(state, ended, null);
  const action = available ? "点这里" + label : label + "，查看活动";
  const queue = available && join_policy !== "roster" && waitlistEnabled(info);
  const hint = queue ? "，" + (state.full ? capacityHint(state) : "满了可以排候补") : "";
  const count =
    join_policy === "roster"
      ? joinOptions.roster.label
      : info.capacity
        ? "限 " + info.capacity + " 人" + hint
        : "";
  const heading = [info.title, timeText(info), info.location, count].filter(Boolean).join("\n");
  const message = [heading, info.description, action + "：" + link].filter(Boolean).join("\n\n");
  const summary = available ? "把它发出去，就有人来了" : label + "，可以分享链接查看活动信息。";
  return { message, summary };
}

export function invitation(event: OwnedEvent, link: string, now = Date.now()) {
  return invitationText(event, link, now).message;
}

type InvitationProps = { event: OwnedEvent; url: string };
function DownloadStatus({ error, started }: ReturnType<typeof useInvitationDownload>) {
  if (error)
    return (
      <CloudState compact role="alert" className="ce-download">
        {error} 请点“保存海报”重试。
      </CloudState>
    );
  if (!started) return null;
  return (
    <CloudState compact pose="cheer" role="status" className="ce-download">
      已请求下载。也可以打开“二维码海报”，长按图片保存。
    </CloudState>
  );
}

function InviteActions({ event, url }: InvitationProps) {
  const save = useInvitationDownload(event.info.title);
  const poster = { id: "issued", ...invitationPoster(event, url) };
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

function PublishedHeading({ summary }: { summary: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section className="ce-done">
      <Cloud pose="cheer" eager className="sky-float" />
      <div>
        <h1 ref={heading} tabIndex={-1}>
          发布好了
        </h1>
        <p>{summary}</p>
      </div>
    </section>
  );
}

export function Success({ event }: { event: OwnedEvent }) {
  const url = window.location.origin + "/e/" + event.code;
  const { message, summary } = invitationText(event, url, useEventTime(event));
  return (
    <div className="host-surface ce-flow ce-issued sky-motion">
      <header className="ce-head">
        <a href="/events">我的活动</a>
        <span />
        <a href={"/organizer/" + event.id}>进后台</a>
      </header>
      <div className="ce-body">
        <PublishedHeading summary={summary} />
        <div className="ce-sections ce-invite">
          <InviteActions event={event} url={url} />
          <section className="ce-message">
            <h2>
              <PropIcon name="chat" />
              发到微信群的话，已经写好
            </h2>
            <p>{message}</p>
          </section>
        </div>
      </div>
      <footer className="ce-foot">
        <CopyButton key={message} value={message} label="复制这段话" className="host-primary" />
      </footer>
    </div>
  );
}
