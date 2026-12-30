import { useState, type PointerEvent, type ReactNode } from "react";
import type { EntryChoice } from "./entries-model";
import { earlyStep, type PeriodInput } from "./timeline-model";
import { focusTitles } from "./timeline-options";

type RowProps = {
  fields: PeriodInput[];
  now: string | null;
  selected?: string;
  entries: EntryChoice[];
  move: (from: number, to: number) => void;
  select: (id: string) => void;
  children: (index: number) => ReactNode;
};

const adjacent = (key: string) => (key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : 0);

function dragDestination(event: PointerEvent<HTMLButtonElement>) {
  const { currentTarget, clientX, clientY } = event;
  const node = document
    .elementFromPoint(clientX, clientY)
    ?.closest<HTMLElement>("[data-step-index]");
  if (!node || !currentTarget.closest("ol")?.contains(node)) return;
  return Number(node.dataset.stepIndex);
}

type HandleProps = {
  index: number;
  name: string;
  move: RowProps["move"];
  mark: (value?: number) => void;
};
function Handle({ index, name, move, mark }: HandleProps) {
  return (
    <button
      type="button"
      className="timeline-grip"
      aria-label={"拖动或用上下键移动" + name}
      onKeyDown={(e) => {
        const delta = adjacent(e.key);
        if (delta) {
          e.preventDefault();
          move(index, index + delta);
        }
      }}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        mark(index);
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        mark(dragDestination(e));
        if (e.clientY < 55) window.scrollBy(0, -18);
        else if (e.clientY > window.innerHeight - 55) window.scrollBy(0, 18);
      }}
      onPointerUp={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const target = dragDestination(e);
        e.currentTarget.releasePointerCapture(e.pointerId);
        mark();
        if (target !== undefined) move(index, target);
      }}
      onLostPointerCapture={() => mark()}
      onPointerCancel={() => mark()}
    >
      <i aria-hidden="true" />
    </button>
  );
}

function Arrows({
  index,
  fields,
  move,
}: {
  index: number;
  fields: PeriodInput[];
  move: RowProps["move"];
}) {
  const label = fields[index].label;
  return (
    <div className="timeline-arrows">
      <button
        type="button"
        disabled={index === 0}
        aria-label={"上移" + label}
        onClick={() => move(index, index - 1)}
      >
        ↑
      </button>
      <button
        type="button"
        disabled={index === fields.length - 1}
        aria-label={"下移" + label}
        onClick={() => move(index, index + 1)}
      >
        ↓
      </button>
    </div>
  );
}

export function spanText(start: string, end: string) {
  const short = (time: string) => time.slice(5).replace("T", " ");
  if (!start && !end) return "手动切换";
  if (!start) return "至 " + short(end);
  if (!end) return short(start) + " 起";
  return (
    short(start) + " – " + (start.slice(0, 10) === end.slice(0, 10) ? end.slice(11) : short(end))
  );
}

function RowTitle({ field, props }: { field: PeriodInput; props: RowProps }) {
  const names = focusTitles(field.guide, props.entries);
  return (
    <button
      type="button"
      className="timeline-title"
      onClick={() => props.select(field.id)}
      aria-expanded={props.selected === field.id}
    >
      <strong>{field.label || "新步骤"}</strong>
      <small>{spanText(field.starts_at, field.until)}</small>
      {names.length > 0 && <small>突出 {names.join("、")}</small>}
    </button>
  );
}

export function TimelineRows(props: RowProps) {
  const { fields, now, selected, move, children } = props;
  const [target, mark] = useState<number>();
  return (
    <ol className="timeline-list">
      {fields.map((field, index) => {
        const active = field.id === now;
        return (
          <li
            key={field.id}
            data-step-index={index}
            data-drag-over={index === target}
            aria-current={active ? "step" : undefined}
          >
            <div className="timeline-line">
              <Handle index={index} name={field.label} move={move} mark={mark} />
              <span className="timeline-number">{active ? "现在" : index + 1}</span>
              <RowTitle field={field} props={props} />
              <Arrows fields={fields} index={index} move={move} />
            </div>
            {earlyStep(fields, index) && (
              <p className="timeline-warning">时间比前面的步骤早，记得改</p>
            )}
            {selected === field.id && children(index)}
          </li>
        );
      })}
    </ol>
  );
}
