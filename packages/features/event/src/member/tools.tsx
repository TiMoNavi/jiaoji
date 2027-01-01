import { useId, useRef, useState } from "react";
import { blockDefinition, type MemberHomeSlot } from "@jiaoji/schema";
import { blockProp, PropIcon } from "@jiaoji/web-kit/sky";
import type { HomeProps } from "./types";
import { slotId, visibleSlot } from "./entries";
import { Icon } from "./visuals";
import { openingTime } from "./time";

function slotState({ status, focus }: MemberHomeSlot) {
  if (status === "upcoming" || status === "blocked" || status === "readonly") return "mh-later";
  return focus ? "mh-hot" : "";
}

function slotClass(state: string) {
  return ["mh-slot", state, "sky-press"].filter(Boolean).join(" ");
}

export function splitSlots(slots: MemberHomeSlot[]) {
  const active = slots.filter(visibleSlot);
  return active.length > 8
    ? { primary: active.slice(0, 7), rest: active.slice(7) }
    : { primary: active, rest: [] };
}

function Slot({ slot, home, open }: HomeProps & { slot: MemberHomeSlot }) {
  const upcoming = slot.status === "upcoming";
  const customIcon = slot.icon && slot.icon !== blockDefinition(slot.kind).icon;
  return (
    <button
      type="button"
      data-kind={slot.kind}
      data-status={slot.status}
      title={upcoming ? slot.detail : undefined}
      aria-label={upcoming ? slot.label + "，" + slot.detail : undefined}
      className={slotClass(slotState(slot))}
      onClick={() => open(slot.kind, slotId(slot))}
    >
      {customIcon ? (
        <i>
          <Icon name={slot.kind} path={slot.icon} size={34} />
        </i>
      ) : (
        <PropIcon name={blockProp(slot.kind)} />
      )}
      <b>{slot.label}</b>
      <span>{upcoming ? openingTime(slot.activity?.opens_at, home) : slot.detail}</span>
    </button>
  );
}

function MoreButton({ rest, show }: { rest: MemberHomeSlot[]; show: () => void }) {
  return (
    <button
      type="button"
      className={slotClass(rest.some((slot) => slot.focus) ? "mh-hot" : "")}
      aria-haspopup="dialog"
      onClick={show}
    >
      <PropIcon name="map" />
      <b>更多</b>
      <span>还有 {rest.length} 个</span>
    </button>
  );
}

function MoreSlots({ home, open, rest }: HomeProps & { rest: MemberHomeSlot[] }) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState(false);
  const show = () => {
    setOpened(true);
    dialog.current?.showModal();
  };
  const choose: HomeProps["open"] = (kind, id) => {
    dialog.current?.close();
    open(kind, id);
  };
  return (
    <>
      <MoreButton rest={rest} show={show} />
      <dialog
        ref={dialog}
        className="mh-extra"
        aria-labelledby={title}
        onClose={() => setOpened(false)}
      >
        <header>
          <h2 id={title}>更多活动入口</h2>
          <button type="button" onClick={() => dialog.current?.close()}>
            关闭
          </button>
        </header>
        {opened && (
          <div className="mh-extra-list">
            {rest.map((slot) => (
              <Slot key={slotId(slot) ?? slot.kind} slot={slot} home={home} open={choose} />
            ))}
          </div>
        )}
      </dialog>
    </>
  );
}

export function Tools({ home, open }: HomeProps) {
  const { primary, rest } = splitSlots(home.slots);
  if (!primary.length) return null;
  return (
    <nav
      className="mh-tools mh-card"
      aria-label="活动入口"
      data-count={primary.length + Number(rest.length > 0)}
    >
      {primary.map((slot) => (
        <Slot key={slotId(slot) ?? slot.kind} slot={slot} home={home} open={open} />
      ))}
      {rest.length > 0 && <MoreSlots rest={rest} home={home} open={open} />}
    </nav>
  );
}
