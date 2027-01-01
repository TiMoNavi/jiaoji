import { artworkFor } from "@jiaoji/schema";
import { invitationBackground, posterPreview } from "@jiaoji/web-kit/poster";
import { Island, PropIcon, SkyEdge, SkyImage } from "@jiaoji/web-kit/sky";
import { invitationPoster, Poster } from "../poster";
import { PosterDialog } from "../poster-dialog";
import { textWidth } from "../text-layout";
import { eventDate } from "./time";
import type { EntranceProps, HomeProps } from "./types";
import { Icon } from "./visuals";

type EventHeader = EntranceProps & Pick<HomeProps, "home">;

export function memberArtwork({ home, event }: EventHeader) {
  return home.poster.artwork ?? event.settings.artwork ?? artworkFor(home.template_id);
}

function PosterBar({ home, open }: HomeProps) {
  const count = home.notifications?.unread_count;
  const label = count == null ? "通知，加载失败" : `通知，${count} 条未读`;
  return (
    <div className="mh-poster-bar">
      <a href="/events" className="mh-glass mh-switch sky-press">
        切换活动
      </a>
      <button
        type="button"
        className="mh-glass mh-bell sky-press"
        aria-label={label}
        onClick={() => open("news")}
      >
        <PropIcon name="bell" eager />
        <Icon name="bell" size={22} />
        {!!count && <b>{count > 99 ? "99+" : count}</b>}
      </button>
    </div>
  );
}

function FullPoster({ home, event, url }: EventHeader) {
  // 头图可按类型补场景，完整海报只用发布时保存的美术。
  const artwork = home.poster.artwork ?? event.settings.artwork;
  const settings = { ...event.settings, artwork };
  return (
    <PosterDialog title={home.poster.title} label="完整海报" className="mh-full sky-press">
      <Poster
        {...invitationPoster({ ...event, settings }, url)}
        posterId={home.poster.poster_id ?? undefined}
        id="member"
        info={{ ...event.info, ...home.poster }}
      />
    </PosterDialog>
  );
}

export function Hero(props: EntranceProps & HomeProps) {
  const { home, event } = props;
  const { title, location, poster_id } = home.poster;
  const background = invitationBackground({ code: event.code, posterId: poster_id ?? undefined });
  const image = posterPreview(background, "screen");
  return (
    <header className="mh-poster sky-surface" data-upload={!!image}>
      {image ? (
        <img alt="" className="mh-poster-bg" src={image} />
      ) : (
        <>
          <SkyImage name="extra-puff" className="mh-puff-top sky-float" eager />
          <SkyImage name="extra-puff" className="mh-puff-left sky-float" eager />
          <Island art={memberArtwork(props)} eager className="mh-landscape sky-float" />
        </>
      )}
      <SkyEdge />
      <PosterBar {...props} />
      <div className="mh-poster-text">
        <h1 data-long={textWidth(title, 1) > 18}>{title}</h1>
        {event.info.subtitle && <p className="mh-sub">{event.info.subtitle}</p>}
        <div className="mh-when">
          <a href="#intro" aria-label="活动详情">
            {eventDate(home)}
            <br />
            {location || "地点待定"}
          </a>
          <FullPoster {...props} />
        </div>
      </div>
    </header>
  );
}
