import { PropIcon } from "@jiaoji/web-kit/sky";
import { useLayoutEffect, useRef } from "react";
import { type Fields, type Form, weekendDates } from "./model";

function dateRange(form: Form, date: string) {
  const through = form.through === form.date || form.through < date ? "" : form.through;
  return { date, through };
}

export function chooseDate(form: Form, date = form.date) {
  const startNew = form.mode !== "fixed" && !form.from && !form.until;
  return {
    mode: "fixed" as const,
    ...dateRange(form, date),
    from: startNew ? "14:00" : form.from,
    until: startNew ? "17:00" : form.until,
  };
}

function PickDate({ form, edit, calendar }: Fields & { calendar: () => void }) {
  const weekend = weekendDates();
  const fixed = form.mode === "fixed";
  const custom = fixed && !weekend.some((day) => day.date === form.date);
  return (
    <div className="ce-chips">
      {weekend.map((day) => (
        <button
          type="button"
          key={day.date}
          title={day.date}
          aria-pressed={fixed && day.date === form.date}
          onClick={() => edit(chooseDate(form, day.date))}
        >
          {day.label}
        </button>
      ))}
      <button type="button" aria-pressed={custom} onClick={calendar}>
        选日期
      </button>
      <button
        type="button"
        aria-pressed={form.mode === "pending"}
        onClick={() => edit({ mode: "pending" })}
      >
        还没定
      </button>
    </div>
  );
}

const timeInputs = [
  { key: "date", label: "开始日期", type: "date" },
  { key: "through", label: "结束日期", type: "date" },
  { key: "from", label: "开始时间", type: "time" },
  { key: "until", label: "结束时间", type: "time" },
] as const;

function Clock({ form, edit }: Fields) {
  const endDate = form.through || form.date;
  const invalid =
    form.from && form.until && form.date && endDate + form.until <= form.date + form.from;
  function update(key: (typeof timeInputs)[number]["key"], value: string) {
    edit(key === "date" ? dateRange(form, value) : { [key]: value });
  }
  return (
    <>
      <div className="ce-pair">
        {timeInputs.map(({ key, label, type }) => (
          <label key={key}>
            {label}
            <input
              type={type}
              aria-label={label}
              className="ce-input"
              value={key === "through" ? endDate : form[key]}
              min={key === "through" ? form.date : undefined}
              onChange={(event) => update(key, event.target.value)}
            />
          </label>
        ))}
      </div>
      {invalid && (
        <p className="ce-problem" role="alert">
          结束时间要晚于开始时间，跨天可以改结束日期。
        </p>
      )}
      {(!form.date || !form.from || !form.until) && (
        <p className="ce-muted">请补上日期和起止时间，或选“还没定”。</p>
      )}
    </>
  );
}

function useCalendar({ form, edit }: Fields) {
  const section = useRef<HTMLElement>(null);
  const requested = useRef(false);
  function focusDate() {
    section.current?.querySelector<HTMLInputElement>('input[type="date"]')?.focus();
  }
  useLayoutEffect(() => {
    if (requested.current) focusDate();
    requested.current = false;
  }, [form.mode]);
  function calendar() {
    if (form.mode === "fixed") return focusDate();
    requested.current = true;
    edit(chooseDate(form));
  }
  return { section, calendar };
}

export function TimeFields(props: Fields) {
  const { form, edit } = props;
  const { section, calendar } = useCalendar(props);
  return (
    <section className="ce-field" ref={section}>
      <h3>
        <PropIcon name="calendar" />
        什么时候 <small>北京时间</small>
      </h3>
      <PickDate {...props} calendar={calendar} />
      {form.mode === "fixed" && <Clock {...props} />}
      {form.mode === "pending" && (
        <p className="ce-muted">发布后先接受报名，定好时间再发站内通知。</p>
      )}
      <details className="ce-more" open={form.mode === "manual" || undefined}>
        <summary>不按时间办活动</summary>
        <label className="ce-check">
          <input
            type="checkbox"
            checked={form.mode === "manual"}
            onChange={(e) => edit({ mode: e.target.checked ? "manual" : "blank" })}
          />
          发布后立即开始，由我手动推进和结束
        </label>
      </details>
    </section>
  );
}
