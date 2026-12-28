"use client";

import { useId } from "react";
import type { MatchPersonCard } from "@jiaoji/schema";
import { About, Cloud, CloudFallback, Cover, Experience, Lists, Stats } from "../amber/sections";
import { ProfilePortrait } from "../amber/sections/photo";
import type { AmberCloud } from "../amber/types";
import { DEFAULT_AVATAR_URLS } from "../avatar-art";
import { contents, front, labels, sentence, whole } from "./content";
import { useWholeRows } from "./whole-rows";

type Sheet = {
  name: string;
  avatar?: string;
  card?: MatchPersonCard;
  reason?: string;
  reasonTitle?: string;
};

function Words({ cloud, anchor }: { cloud?: AmberCloud; anchor: string }) {
  if (!cloud) return null;
  const Group = cloud.words.length >= 3 ? Cloud : CloudFallback;
  return <Group cloud={cloud} anchor={anchor} />;
}

function Highlights({ id, name, card }: { id: string; name: string; card: MatchPersonCard }) {
  const { data, strengths, interests } = contents(id, name, card);
  const slot = useWholeRows<HTMLDivElement>();
  return (
    <div className="sheet-highlights" ref={slot}>
      <Words cloud={strengths} anchor={id + "-strengths"} />
      <Stats data={data} anchor={id + "-stats"} />
      <Experience data={data} anchor={id + "-experience"} />
      <Lists data={data} />
      <Words cloud={interests} anchor={id + "-interests"} />
    </div>
  );
}

// 卡片、回顾列表和完整说明书可能同屏。每张只给自己的栏目和 SVG 使用独立锚点。
export function PersonSheet({ name, avatar, card, reason, reasonTitle }: Sheet) {
  const id = useId();
  const person = whole(name, 40) || "本场成员";
  const data = front(person, avatar, card);
  const why = sentence(reason, 50);
  const short = (data.cover?.introduction?.length ?? 0) <= 20;
  return (
    <div className="person-sheet">
      <div className="amber" data-mode="embedded" data-short={short || undefined}>
        <Cover data={data} anchor={id + "-cover"} />
        <div className="jd-photo">
          <About data={data} anchor={id + "-about"} />
        </div>
        {card && <Highlights id={id} name={person} card={card} />}
        {why && (
          <blockquote className="about-motto jd-reason">
            <b>
              为什么是 TA{reasonTitle && <span className="visually-hidden"> · {reasonTitle}</span>}
            </b>
            {why}
          </blockquote>
        )}
      </div>
    </div>
  );
}

type Brief = Pick<Sheet, "name" | "avatar"> & { tagline?: string; tags?: string[] };

export function PersonSlip({ name, tagline, avatar, tags }: Brief) {
  const slot = useWholeRows<HTMLSpanElement>();
  const person = whole(name, 40) || "本场成员";
  const intro = sentence(tagline, 48);
  const shown = labels(tags);
  return (
    <span className="person-slip">
      <span className="amber" data-mode="embedded">
        <span className="hero-grid" aria-hidden="true" />
        <span className="slip-copy" ref={slot}>
          <b data-long={[...person].length > 12 || undefined}>{person}</b>
          {intro && <span className="slip-intro">{intro}</span>}
          {!!shown.length && (
            <span className="slip-tags">
              {shown.map((text) => (
                <span key={text}>{text}</span>
              ))}
            </span>
          )}
        </span>
        <ProfilePortrait
          media={avatar ? { src: avatar } : null}
          fallback={DEFAULT_AVATAR_URLS.circle}
        />
      </span>
    </span>
  );
}
