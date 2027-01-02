import type { CSSProperties } from "react";
import { invitationPoster, Poster } from "../poster";
import { PosterDialog } from "../poster-dialog";
import { fitTitle, textWidth } from "../text-layout";
import { eventDate } from "./time";
import type { EntranceProps, HomeProps } from "./types";
import { HeroArt, Icon } from "./visuals";

function PosterTitle({ title }: { title: string }) {
  const width = textWidth(title, 1);
  const { lines, size } =
    width > 4 && width <= 5 ? { lines: [title], size: 42 } : fitTitle(title, 216, 52);
  const style = { "--mh-size": `${size}px` } as CSSProperties;
  return (
    <h1 aria-label={title} style={style}>
      {lines.map((line, index) =>
        index === lines.length - 1 ? (
          <span key={index}>{line}</span>
        ) : (
          <strong key={index}>{line}</strong>
        ),
      )}
    </h1>
  );
}

function PosterBar({ home, open }: HomeProps) {
  const count = home.notifications?.unread_count;
  const label = count == null ? "通知，加载失败" : `通知，${count} 条未读`;
  return (
    <div className="mh-poster-bar">
      <a href="/events" className="mh-glass mh-switch">
        切换活动 <Icon name="down" size={14} />
      </a>
      <button
        type="button"
        className="mh-glass mh-bell"
        aria-label={label}
        onClick={() => open("news")}
      >
        <Icon name="bell" size={22} />
        {!!count && <b>{count > 99 ? "99+" : count}</b>}
      </button>
    </div>
  );
}

export function Hero({ home, open, event, url }: EntranceProps & HomeProps) {
  const { title, location, poster_id: image } = home.poster;
  return (
    <header className="mh-poster">
      {image ? (
        <img alt="" className="mh-poster-bg" src={`/api/invites/${event.code}/poster/${image}`} />
      ) : (
        <HeroArt />
      )}
      <PosterBar home={home} open={open} />
      <div className="mh-poster-text">
        <PosterTitle title={title} />
        {event.info.subtitle && <p className="mh-sub">{event.info.subtitle}</p>}
        <div className="mh-when">
          <a href="#intro" aria-label="活动详情">
            <span>{eventDate(home)}</span>
            <br />
            <span>{location || "地点待定"}</span>
          </a>
          <PosterDialog title={title} label="完整海报" className="mh-full">
            <Poster
              {...invitationPoster(event, url)}
              posterId={image ?? undefined}
              id="member"
              info={{ ...event.info, ...home.poster }}
            />
          </PosterDialog>
        </div>
      </div>
    </header>
  );
}
