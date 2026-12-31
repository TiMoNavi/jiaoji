import { useRef } from "react";
import { JOIN_POLICIES, joinOptions, type CreationCard } from "@jiaoji/schema";
import { groups, pickTemplate, templateGroup, type Fields } from "./model";

const shapes = {
  circles: (
    <>
      <circle cx="11" cy="20" r="8" />
      <circle cx="22" cy="14" r="8" fill="currentColor" opacity=".85" />
    </>
  ),
  cup: (
    <>
      <path d="M7 5h18v9a9 9 0 0 1-18 0z" />
      <path d="M14 22h4v4h-4zM9 26h14v3H9z" fill="currentColor" />
    </>
  ),
  screen: (
    <>
      <rect x="4" y="6" width="24" height="15" rx="3" />
      <path d="M14 21h4l3 7H11z" fill="currentColor" />
    </>
  ),
  columns: (
    <>
      <rect x="4" y="12" width="10" height="16" rx="2" />
      <rect x="16" y="4" width="12" height="24" rx="2" fill="currentColor" />
    </>
  ),
  cap: (
    <>
      <path d="M3 9l13-5 13 5-13 6z" fill="currentColor" />
      <path d="M8 14v8c4 4 12 4 16 0v-8l-8 4z" />
    </>
  ),
  plus: (
    <>
      <rect x="5" y="5" width="22" height="22" rx="7" opacity=".15" />
      <path d="M16 10v12M10 16h12" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </>
  ),
};

export function Mark({ card }: { card: CreationCard }) {
  return (
    <svg
      viewBox="0 0 32 32"
      width="32"
      height="32"
      aria-hidden="true"
      fill={card.colors[0]}
      color={card.colors[1]}
    >
      {shapes[card.mark]}
    </svg>
  );
}

export function JoinOptions({ form, edit }: Fields) {
  return (
    <div className="ce-who" role="group" aria-label="谁能来">
      {JOIN_POLICIES.map((key) => (
        <button
          type="button"
          key={key}
          aria-pressed={form.join === key}
          onClick={() => edit({ join: key, joinChosen: true })}
        >
          <i aria-hidden="true" />
          <span>
            <b>{joinOptions[key].label}</b>
            <small>{joinOptions[key].hint}</small>
          </span>
        </button>
      ))}
    </div>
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
          {groups.map(({ card, templates }) => (
            <button
              type="button"
              key={card.group}
              aria-pressed={current?.card.group === card.group}
              onClick={(event) => {
                if (current?.card.group === card.group) return;
                edit(pickTemplate(templates[0], form));
                if (!current && event.detail) who.current?.scrollIntoView({ block: "nearest" });
              }}
            >
              <Mark card={card} />
              <b>{card.label}</b>
              <small>{card.hint}</small>
            </button>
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
  return (
    <form
      className="ce-idea"
      onSubmit={(event) => {
        event.preventDefault();
        fill();
      }}
    >
      <input
        placeholder="周六下午桌游局，20 人"
        aria-label="说一句话让 AI 填"
        maxLength={500}
        value={form.idea}
        onChange={(event) => edit({ idea: event.target.value })}
      />
      <button disabled={busy} type="submit">
        {busy ? "正在填…" : "AI 帮我填"}
      </button>
    </form>
  );
}
