import { useId, useRef } from "react";
import { artworkFor, JOIN_POLICIES, joinOptions, type JoinPolicy } from "@jiaoji/schema";
import { Cloud, Island, PropIcon, SkyButton, skyStyle } from "@jiaoji/web-kit/sky";
import { groups, pickTemplate, templateGroup, type Fields } from "./model";

const joinIcons: Record<JoinPolicy, string> = {
  open: "flagGoal",
  approval: "form",
  roster: "card",
};

export function JoinOptions({ form, edit }: Fields) {
  return (
    <div className="ce-who" role="group" aria-label="谁能来">
      {JOIN_POLICIES.map((key) => (
        <button
          type="button"
          className="sky-press"
          key={key}
          aria-pressed={form.join === key}
          onClick={() => edit({ join: key, joinChosen: true })}
        >
          <PropIcon name={joinIcons[key]} />
          <span>
            <b>{joinOptions[key].label}</b>
            <small>{joinOptions[key].hint}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

type Choice = {
  group: (typeof groups)[number];
  active: boolean;
  select: (clicked: boolean) => void;
};
function TemplateChoice({ group, active, select }: Choice) {
  const { card } = group;
  const art = card.artwork ?? artworkFor();
  return (
    <button
      type="button"
      className="sky-surface sky-press"
      style={skyStyle(art)}
      aria-pressed={active}
      onClick={(event) => select(!!event.detail)}
    >
      <b>{card.label}</b>
      <small>{card.hint}</small>
      <Island art={art} />
    </button>
  );
}

export function TemplatePicker(props: Fields) {
  const { form, edit } = props;
  const current = templateGroup(form);
  const who = useRef<HTMLElement>(null);
  return (
    <div className="ce-sections ce-choices">
      <section>
        <h2>办什么活动？</h2>
        <div className="ce-types" role="group" aria-label="办什么活动">
          {groups.map((group) => (
            <TemplateChoice
              key={group.card.group}
              group={group}
              active={current?.card.group === group.card.group}
              select={(clicked) => {
                if (current?.card.group === group.card.group) return;
                edit(pickTemplate(group.templates[0], form));
                if (!current && clicked) who.current?.scrollIntoView({ block: "nearest" });
              }}
            />
          ))}
        </div>
      </section>
      <section ref={who}>
        <h2>谁能来？</h2>
        <JoinOptions {...props} />
      </section>
    </div>
  );
}

export function Idea({ form, edit, fill, busy }: Fields & { fill: () => void; busy: boolean }) {
  const id = useId();
  return (
    <form
      className="ce-idea"
      onSubmit={(event) => {
        event.preventDefault();
        fill();
      }}
    >
      <Cloud pose="write" className="sky-float" eager />
      <label htmlFor={id}>说一句话让 AI 填</label>
      <div>
        <input
          id={id}
          placeholder="周六下午桌游局，20 人"
          maxLength={500}
          value={form.idea}
          onChange={(event) => edit({ idea: event.target.value })}
        />
        <SkyButton className="sky-bright" disabled={busy} type="submit">
          {busy ? "正在填…" : "AI 帮我填"}
        </SkyButton>
      </div>
    </form>
  );
}
