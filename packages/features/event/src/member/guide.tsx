import { useRef, useState, useEffect, type CSSProperties } from "react";
import type { MemberHome } from "@jiaoji/schema";
import type { HomeProps } from "./types";
import { countdown, localTime } from "./time";
import { Icon } from "./visuals";

function Dot() {
  return (
    <span className="mh-dot">
      <Icon name="tick" size={12} />
    </span>
  );
}

function PhaseInfo({ home, index }: { home: MemberHome; index: number }) {
  const phase = home.phases[index];
  if (!phase) return null;
  const dates = [phase.starts_at, phase.until].map(
    (stamp) => stamp && localTime(stamp, home.time_zone, true),
  );
  return (
    <form method="dialog">
      <h2 id="mh-phase-name">
        {phase.label} · 第 {index + 1} 阶段
      </h2>
      {dates[0] && <p>{dates[0]} 开始</p>}
      {dates[1] && <p>{dates[1]} 结束</p>}
      {phase.goal && <p>{phase.goal}</p>}
      <p>{phase.id === home.current_phase ? "正在这个阶段" : "活动进度由主办方安排"}</p>
      <button type="submit">知道了</button>
    </form>
  );
}

function Phases({ home }: { home: MemberHome }) {
  const [selected, select] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const current = home.phases.findIndex((item) => item.id === home.current_phase);
  const strip = usePhaseStrip(current);
  if (home.phases.length === 1) return null;
  const style = { "--mh-count": home.phases.length } as CSSProperties;
  return (
    <>
      <ol className="mh-phases" ref={strip} style={style} aria-label="活动阶段">
        {home.phases.map((phase, index) => {
          const state = index === current ? "mh-here" : index < current ? "mh-past" : "";
          return (
            <li key={phase.id}>
              <button
                type="button"
                className={state}
                aria-current={current === index ? "step" : undefined}
                onClick={() => {
                  select(index);
                  dialog.current?.showModal();
                }}
              >
                <Dot />
                {phase.label}
              </button>
            </li>
          );
        })}
      </ol>
      <dialog className="mh-phase-info" ref={dialog} aria-labelledby="mh-phase-name">
        <PhaseInfo home={home} index={selected} />
      </dialog>
    </>
  );
}

function usePhaseStrip(current: number) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const bar = list.current;
    const item = bar?.children[current];
    if (!bar || !item || bar.scrollWidth <= bar.clientWidth) return;
    const box = item.getBoundingClientRect(),
      area = bar.getBoundingClientRect();
    bar.scrollLeft += box.left - area.left - (bar.clientWidth - box.width) / 2;
  }, [current]);
  return list;
}

function Steps({ home, open }: HomeProps) {
  const steps = home.main.steps.filter((item) => item.progress !== "closed");
  if (!steps.length) return null;
  const active = steps.findIndex(
    (item) => item.progress === "pending" || item.progress === "suggested",
  );
  return (
    <ol className="mh-steps">
      {steps.map(({ label, target, progress, activity_id }, index) => {
        const done = progress === "done";
        const retry = progress === "unavailable";
        return (
          <li key={index} className={done ? "mh-past" : index === active ? "mh-here" : ""}>
            <button type="button" onClick={() => open(retry ? "retry" : target, activity_id)}>
              <Dot />
              {done && <span className="mh-sr">已完成，</span>}
              {label}
              {retry && " · 重试"}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function Guide({ home, open }: HomeProps) {
  const { headline, button } = home.main;
  return (
    <section className="mh-card mh-guide" aria-labelledby="member-quest">
      <Phases home={home} />
      <div className="mh-quest-top">
        <b>本阶段主线</b>
        <span>{countdown(home)}</span>
      </div>
      <h2 id="member-quest">{headline}</h2>
      <Steps home={home} open={open} />
      <button
        className="mh-action"
        type="button"
        onClick={() => open(button.target, button.activity_id)}
      >
        {button.label}
      </button>
    </section>
  );
}
