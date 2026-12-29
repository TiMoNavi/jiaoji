"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronRight, X } from "lucide-react";
import type { SkillChart, SkillChartRef, SkillEvidence } from "@jiaoji/schema";
import { readSkillChart } from "@jiaoji/api-client";
import { reviewVisible } from "@jiaoji/web-kit/lib/visible-review";
import "./skill-chart.css";

type Row = SkillChart["rows"][number];
type Selection = { skill?: string };
type Reading = { data: SkillChart; selection: Selection; current?: boolean };

// 标记只判断当前这次读图是否与回答时完全相同。身份和查看权限始终由服务端检查。
export async function matchesConclusion(data: SkillChart, stamp: string) {
  const [salt, expected] = stamp.split(".");
  if (!salt || !expected || !globalThis.crypto?.subtle) return false;
  const bytes = new TextEncoder().encode(salt + JSON.stringify(data));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return (
    Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("") === expected
  );
}

async function readReviewedChart(chart: SkillChartRef, signal: AbortSignal, stamp?: string) {
  const data = await readSkillChart(chart, signal);
  const current = stamp ? await matchesConclusion(data, stamp).catch(() => false) : false;
  return { data, current };
}

function useChart(chart: SkillChartRef, userId: string, stamp?: string) {
  const [selection, select] = useState<Selection>({});
  const [visible, show] = useState(false);
  const [reading, set] = useState<Reading | null>();
  useEffect(() => {
    function clear(value: null | undefined) {
      show(false);
      set(value);
    }
    return reviewVisible({
      read: (signal) => readReviewedChart(chart, signal, stamp),
      accept({ data, current }) {
        if (data.people.some((person) => person.self !== (person.id === userId))) {
          clear(null);
          return false;
        }
        set({ data, current, selection });
        return true;
      },
      conceal: () => clear(undefined),
      fail: () => clear(null),
    });
  }, [chart, userId, selection, stamp]);
  function retry() {
    set(undefined);
    select({});
  }
  function open(skill: string) {
    select({ skill });
    show(true);
  }
  return {
    reading,
    current: reading?.current && reading.selection === selection,
    open,
    retry,
    close: () => show(false),
    active: visible ? selection : undefined,
  };
}

// 同一行重开也要重新核对。关闭只改变本地可见性，不能等待下一次读取。
export function evidenceStatus(
  reading: Reading,
  active?: Selection,
): { pending?: boolean; selected?: Row; missing?: boolean } {
  if (!active?.skill) return {};
  if (reading.selection !== active) return { pending: true };
  const selected = reading.data.rows.find((row) => row.skill === active.skill);
  return selected ? { selected } : { missing: true };
}

type ChartProps = { chart: SkillChartRef; userId: string; stamp?: string; conclusion?: string };
export function SkillChartCard({ chart, userId, stamp, conclusion }: ChartProps) {
  const state = useChart(chart, userId, stamp);
  return <ReviewedChart {...state} conclusion={conclusion} />;
}

type ReviewProps = ReturnType<typeof useChart> & Pick<ChartProps, "conclusion">;
export function ReviewedChart(props: ReviewProps) {
  const { reading, open, close, retry, active, current, conclusion } = props;
  if (!reading)
    return (
      <div className="pp-skills pp-skills-state" role="status">
        {reading === null ? (
          <>
            <span>暂时无法核对资料，图表已收起。</span>
            <button type="button" className="pp-btn" onClick={retry}>
              重新核对
            </button>
          </>
        ) : (
          "正在核对本场可见的资料…"
        )}
      </div>
    );
  const { data } = reading;
  const { pending, selected, missing } = evidenceStatus(reading, active);
  return (
    <>
      <SkillChartView data={data} open={open} />
      {conclusion && !pending && (
        <p className="tp-say tp-say-plain">
          {current ? conclusion : "暂时无法核对上次的结论，请重新提问。"}
        </p>
      )}
      {pending && (
        <p className="pp-skills-state" role="status">
          正在核对原话…
        </p>
      )}
      {selected && <EvidenceDialog row={selected} people={data.people} close={close} />}
      {missing && <p role="status">这项资料已变化，请查看更新后的图表。</p>}
    </>
  );
}

function ChartHeading({ data }: { data: SkillChart }) {
  if (data.kind === "event")
    return (
      <>
        <h3>全场写了这项的有几人</h3>
        <p>只统计本场可见、写了这些能力的成员。每人每项只算一次。</p>
      </>
    );
  const name = data.people.at(-1)?.name;
  return (
    <>
      <h3>
        {data.kind === "pair" ? <>你和{name}，各有几条依据</> : <>{name}会什么，依据有几条</>}
      </h3>
      <p className="pp-skills-key">
        <span>一格一条</span>
        <span>
          <i data-fact="practice" />
          做过的事
        </span>
        <span>
          <i data-fact="statement" />
          本人自述
        </span>
      </p>
      {data.kind === "pair" && (
        <div className="pp-skills-pair pp-skills-names">
          <span>你</span>
          <span>能力</span>
          <span>{name}</span>
        </div>
      )}
    </>
  );
}

function Marks({ evidence }: { evidence: SkillEvidence[] }) {
  if (!evidence.length) return <span className="pp-skills-blank">没写</span>;
  const done = evidence.filter((item) => item.kind === "practice").length;
  return (
    <span
      className="pp-skills-marks"
      aria-label={"做过的事 " + done + " 条，本人自述 " + (evidence.length - done) + " 条"}
    >
      {evidence.map(({ person_id, fact_id, kind }) => (
        <i key={person_id + fact_id} data-fact={kind} aria-hidden="true" />
      ))}
    </span>
  );
}

function ChartRow({ data, row, max }: { data: SkillChart; row: Row; max: number }) {
  const { skill, evidence, count } = row;
  if (data.kind === "pair") {
    const side = (id: string) => (
      <Marks evidence={evidence.filter((item) => item.person_id === id)} />
    );
    return (
      <span className="pp-skills-pair">
        {side(data.people[0]!.id)}
        <b>{skill}</b>
        {side(data.people[1]!.id)}
      </span>
    );
  }
  return (
    <>
      <b>{skill}</b>
      {data.kind === "person" ? (
        <Marks evidence={evidence} />
      ) : (
        <span className="pp-skills-track">
          <span style={{ width: (100 * count) / max + "%" }} />
        </span>
      )}
      <span className="pp-skills-count">
        {count} {data.kind === "person" ? "条" : "人"}
      </span>
      <ChevronRight size={14} aria-hidden="true" />
    </>
  );
}

export function SkillChartView({
  data,
  open,
}: {
  data: SkillChart;
  open: (skill: string) => void;
}) {
  const max = Math.max(1, ...data.rows.map((row) => row.count));
  return (
    <section className="pp-skills">
      <ChartHeading data={data} />
      {data.rows.length ? (
        <>
          <div className="pp-skills-rows">
            {data.rows.map((row) => (
              <button
                key={row.skill}
                type="button"
                aria-haspopup="dialog"
                className="pp-skills-row"
                onClick={() => open(row.skill)}
              >
                <ChartRow data={data} row={row} max={max} />
              </button>
            ))}
          </div>
          <p>最多展示 60 项，点开看原话和出处。</p>
        </>
      ) : (
        <p>这部分没写，暂时没有可引用的原话。</p>
      )}
    </section>
  );
}

export function EvidenceList({ row, people }: { row: Row; people: SkillChart["people"] }) {
  const byPerson = new Map<string, SkillEvidence[]>();
  for (const fact of row.evidence) {
    const quotes = byPerson.get(fact.person_id) ?? [];
    quotes.push(fact);
    byPerson.set(fact.person_id, quotes);
  }
  return (
    <ol>
      {people
        .filter((person) => byPerson.has(person.id))
        .map(({ id, name }) => (
          <li key={id}>
            <b>{name}</b>
            {byPerson.get(id)!.map((item) => (
              <div key={item.fact_id}>
                <blockquote>{item.quote}</blockquote>
                <p>
                  {item.kind === "practice" ? "做过的事" : "本人自述"} · {item.source}
                </p>
              </div>
            ))}
          </li>
        ))}
    </ol>
  );
}

function EvidenceDialog({
  row,
  people,
  close,
}: {
  row: Row;
  people: SkillChart["people"];
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  return (
    <dialog
      className="pp-skills pp-skills-dialog"
      ref={dialog}
      aria-labelledby={heading}
      onCancel={close}
    >
      <header>
        <h3 id={heading}>{row.skill}的依据</h3>
        <button type="button" aria-label="关闭原话" onClick={close}>
          <X size={19} />
        </button>
      </header>
      <EvidenceList row={row} people={people} />
    </dialog>
  );
}
