import { useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { creationCard, joinOptions, type CreationCard, type EventInfo } from "@jiaoji/schema";
import { TimeFields } from "./time";
import { JoinOptions } from "./template-picker";
import { Capacity, Description, Entry, Place, Questions, Roster, Title, Variants } from "./fields";
import {
  entryLabels,
  eventInfo,
  missing,
  questionChoices,
  selected,
  templateGroup,
  timeText,
  type Field,
  type Fields,
  type Form,
} from "./model";
import { parseInvitees } from "./roster";

export function Cover({ card, info }: { card: CreationCard; info: EventInfo }) {
  const [start, end] = card.colors;
  return (
    <div
      className="ce-cover"
      style={{ backgroundImage: "linear-gradient(160deg," + start + "," + end + ")" }}
    >
      <svg viewBox="0 0 350 260" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
        <circle cx="262" cy="86" r="62" fill="#fff" opacity=".2" />
        <circle cx="262" cy="86" r="42" fill="#fff" opacity=".9" />
        <path d="M262 44a42 42 0 0 1 0 84c18-24 18-60 0-84z" fill={end} opacity=".28" />
        <ellipse
          cx="262"
          cy="86"
          rx="76"
          ry="19"
          fill="none"
          stroke="#fff"
          strokeWidth="3"
          transform="rotate(-18 262 86)"
        />
        <circle cx="191" cy="112" r="9" fill="#d9f85f" />
        <circle cx="96" cy="52" r="20" fill="#fff" opacity=".28" />
        <path d="M0 190c70-46 120 20 190-14s110-30 160-6v90H0z" fill={end} opacity=".5" />
      </svg>
      <h3>{info.title || "还没起名字"}</h3>
      <p>
        {timeText(info) || "时间没填"}
        <br />
        {info.location || "地点没填"}
      </p>
    </div>
  );
}

const editors: Record<Field, ComponentType<Fields>> = {
  title: Title,
  time: TimeFields,
  location: Place,
  capacity: Capacity,
  description: Description,
  entry: Entry,
  questions: Questions,
  roster: Roster,
  variant: Variants,
  join: JoinOptions,
};

type Row = [key: Field, label: string, value: string];

export function previewRows(form: Form) {
  const info = eventInfo(form);
  const rows: Row[] = [
    ["title", "名称", info.title],
    ["time", "时间", timeText(info)],
    ["location", "地点", info.location],
    ["join", "谁能来", joinOptions[form.join!].label],
  ];
  if (form.join === "roster") {
    const { rows: list, error } = parseInvitees(form.roster);
    rows.push([
      "roster",
      "名单",
      error
        ? form.roster.trim()
          ? error
          : ""
        : list.length + " 人" + (form.informed ? "" : "，待确认"),
    ]);
  }
  if (form.join === "approval") {
    const labels = questionChoices.filter((q) => form.questions.includes(q.id)).map((q) => q.label);
    rows.push(["questions", "报名题", labels.join("、") || "不提问"]);
  }
  const template = selected(form)!;
  if (templateGroup(form)!.templates.length > 1)
    rows.push(["variant", "类型", creationCard(template).variant ?? template.name]);
  if (info.competition_entry) rows.push(["entry", "参赛方式", entryLabels[info.competition_entry]]);
  const wait = form.wait && form.join !== "roster" ? "，可候补" : "";
  const count =
    form.join === "roster"
      ? form.capacity + " 人，按名单核对可超额"
      : "最多 " + form.capacity + " 人" + wait;
  rows.push(["capacity", "人数", form.capacity ? count : "不限"]);
  rows.push(["description", "介绍", info.description || "没写，可以不写"]);
  return rows;
}

export function Preview({ form, open }: { form: Form; open: (field: Field) => void }) {
  const template = selected(form)!;
  const option = joinOptions[form.join!];
  const problems = missing(form).map((gap) => gap.field);
  return (
    <div className="ce-sections ce-preview">
      <Cover card={creationCard(template)} info={eventInfo(form)} />
      <div className="ce-summary">
        {previewRows(form).map(([field, label, value]) => (
          <button
            type="button"
            key={field}
            aria-haspopup="dialog"
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              open(field);
            }}
          >
            <span>{label}</span>
            <b className={problems.includes(field) ? "ce-problem" : ""}>{value || "还没填"}</b>
            <i>改</i>
          </button>
        ))}
      </div>
      <div className="ce-join">
        <b>{option.button}</b>
        参加者看到的按钮，{form.join === "approval" ? "主办方通过后才能参加" : option.hint}
      </div>
    </div>
  );
}

function SheetContents({ field, ...fields }: Fields & { field: Field }) {
  const Component = editors[field];
  return (
    <div className="ce-fields">
      <Component {...fields} />
      {field === "join" && (
        <>
          <Questions {...fields} />
          <Roster {...fields} />
        </>
      )}
    </div>
  );
}

type EditProps = Fields & { field: Field; close: () => void };

export function showEditor(dialog: HTMLDialogElement) {
  if (dialog.open) return;
  const fields = dialog.querySelector(".ce-fields");
  const initial =
    fields?.querySelector<HTMLElement>('.ce-input, [aria-pressed="true"]') ??
    fields?.querySelector<HTMLElement>("button, input");
  // 让原生弹窗记录触发按钮，完成或 Escape 后回到同一行。
  if (initial) initial.autofocus = true;
  dialog.showModal();
}

export function finishEditor(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  const issue = dialog.querySelector<HTMLTextAreaElement | HTMLInputElement>(
    '[aria-invalid="true"]',
  );
  if (!issue) return dialog.close();
  issue.focus();
  const line = Number(issue.dataset.invalidLine);
  if (line > 0) {
    const end = issue.value.split("\n").slice(0, line).join("\n").length;
    issue.setSelectionRange(end, end);
  }
  issue.scrollIntoView({ block: "nearest" });
}

export function EditSheet({ field, form, edit, close }: EditProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [original] = useState(form);
  useLayoutEffect(() => {
    if (dialog.current) showEditor(dialog.current);
  }, []);
  function cancel() {
    edit(original);
    dialog.current?.close();
  }
  return (
    <dialog
      ref={dialog}
      className="ce-dialog"
      aria-label="修改活动信息"
      onClose={close}
      onCancel={(event) => {
        event.preventDefault();
        cancel();
      }}
    >
      <header>
        <h2>{field === "join" ? "谁能来？" : "修改活动信息"}</h2>
        <button type="button" className="ce-link" onClick={cancel}>
          取消
        </button>
      </header>
      <SheetContents edit={edit} form={form} field={field} />
      <button className="host-primary" type="button" onClick={() => finishEditor(dialog.current)}>
        完成
      </button>
    </dialog>
  );
}
