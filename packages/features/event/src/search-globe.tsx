"use client";
import type { ReactNode } from "react";
import { visitorFallback, visitorPhoto } from "@jiaoji/api-client";
import type { PlanetPerson } from "@jiaoji/schema";
import { SMALL_DEFAULT_AVATAR } from "@jiaoji/web-kit/lib/me";
import { ProfileStatusMark } from "@jiaoji/web-kit/event/profile-status";
import { MemberPortrait, restorePortrait } from "./member-portrait";
import { dragOrb, useOrbAnimation, type OrbMember } from "./orb-animation";

type OrbState<T extends OrbMember = OrbMember> = ReturnType<typeof useOrbAnimation<T>>;

export function OrbFrame({ orb, children }: { orb: OrbState; children: ReactNode }) {
  const { box, spin } = orb;
  return (
    <div
      ref={box}
      className="ev-orb"
      onFocusCapture={() => (spin.current.focused = true)}
      onBlurCapture={() => (spin.current.focused = false)}
      onPointerEnter={() => (spin.current.hover = true)}
      onPointerLeave={() => Object.assign(spin.current, { hover: false, dragging: false })}
      onPointerDown={(e) =>
        Object.assign(spin.current, { dragging: true, moved: 0, px: e.clientX, py: e.clientY })
      }
      onPointerUp={() => (spin.current.dragging = false)}
      onPointerCancel={() => Object.assign(spin.current, { dragging: false, hover: false })}
      onPointerMove={(event) => dragOrb(spin, event)}
    >
      <span className="ev-orb-core" aria-hidden="true">
        <i />
      </span>
      <span className="ev-orb-ring" aria-hidden="true" />
      <span className="ev-orb-ring ev-orb-ring-2" aria-hidden="true" />
      {children}
    </div>
  );
}

export function OrbDots({ orb, dots }: { orb: OrbState; dots: number }) {
  return Array.from({ length: dots }, (_, i) => (
    <span
      key={i}
      ref={(node) => {
        orb.nodes.current[i] = node;
      }}
      className="ev-orb-dot"
      aria-hidden="true"
    />
  ));
}

function photo(person: PlanetPerson, eventId?: string) {
  const src = person.avatar?.src;
  if (!src || !eventId) return visitorFallback;
  const path = src.split("?event_id=")[0];
  const image = path && visitorPhoto(path);
  if (!image) return visitorFallback;
  const expected = image.mediaId ? path + "?event_id=" + eventId : path;
  return src === expected ? src : visitorFallback;
}

function Portrait({ person, eventId }: { person: OrbMember; eventId?: string }) {
  if (!("id" in person)) return <MemberPortrait size={24} />;
  const src = photo(person, eventId);
  return (
    <img
      key={src}
      srcSet={src === visitorFallback ? SMALL_DEFAULT_AVATAR : undefined}
      src={src}
      alt=""
      width={30}
      height={30}
      draggable={false}
      onError={(event) => restorePortrait(event.currentTarget)}
    />
  );
}

type OrbPeopleProps<T extends OrbMember> = {
  orb: OrbState<T>;
  eventId?: string;
  onSelect?: (person: T) => void;
};

export function OrbPeople<T extends OrbMember>({ orb, onSelect, eventId }: OrbPeopleProps<T>) {
  const { shown, nodes, spot, spin } = orb;
  return shown.map((person, i) => {
    const member = "id" in person;
    const organizer = !member && person.role === "organizer";
    const name = person.display_name;
    return (
      <button
        type="button"
        role="button"
        style={{ border: "none" }}
        key={member ? person.recommendation_id : (person.handle ?? i)}
        ref={(node) => {
          nodes.current[i] = node;
        }}
        className={member ? "ev-orb-person find-star" : "ev-orb-person"}
        aria-label={member ? "查看" + name + "的主页" : undefined}
        disabled={!onSelect}
        onClick={(event) => {
          if (!event.detail || spin.current.moved < 8) onSelect?.(person);
        }}
        data-spot={spot === i || undefined}
        data-organizer={organizer || undefined}
        title={organizer ? name + "（主办方）" : name}
      >
        <Portrait person={person} eventId={eventId} />
        <span style={{ maxWidth: "min(12em,38vw)", overflow: "hidden", textOverflow: "ellipsis" }}>
          {name}
        </span>
        {!member && !person.has_profile && <ProfileStatusMark inline />}
      </button>
    );
  });
}

type SearchProps = {
  eventId?: string;
  people: PlanetPerson[];
  onSelect?: (person: PlanetPerson) => void;
  hiddenList?: boolean;
};

/** 找人与报名共用成员球，但找人只接收按当前读者和推荐资格裁过的成员。 */
export function SearchGlobe({ people, eventId, onSelect, hiddenList }: SearchProps) {
  const dots = hiddenList ? 24 : 0;
  const orb = useOrbAnimation(hiddenList ? [] : people.slice(0, 24), dots);
  return (
    <OrbFrame orb={orb}>
      {hiddenList ? (
        <OrbDots orb={orb} dots={dots} />
      ) : (
        <OrbPeople orb={orb} eventId={eventId} onSelect={onSelect} />
      )}
    </OrbFrame>
  );
}
