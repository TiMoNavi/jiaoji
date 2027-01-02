"use client";
import type { RecordField } from "@jiaoji/schema";
import { newId } from "../activity-api";

const types = { short: "短答", long: "长答", single: "单选", multiple: "多选" };
type OptionsProps = { options?: string[]; set: (choices: string[]) => void };

export function Options({ options, set }: OptionsProps) {
  return (
    <label className="record-field">
      选项
      <textarea
        rows={4}
        value={options?.join("\n") ?? ""}
        placeholder={"每行一个选项"}
        onChange={(event) => set(event.target.value.split("\n"))}
      />
      <small>每行一项，填写 2 至 20 个不同的选项，每项最多 60 字。</small>
    </label>
  );
}

type EditorProps = {
  item: RecordField;
  index: number;
  patch: (change: Partial<RecordField>) => void;
  remove: () => void;
};

function Editor({ item, index, patch, remove }: EditorProps) {
  function choose(type: RecordField["type"]) {
    const choices = type === "single" || type === "multiple" ? (item.choices ?? []) : undefined;
    patch({ type, choices });
  }
  return (
    <fieldset className="record-question">
      <legend>第 {index + 1} 题</legend>
      <label className="record-field">
        题目
        <input
          required
          maxLength={60}
          value={item.label}
          placeholder="想问大家什么？"
          onChange={(e) => patch({ label: e.target.value })}
        />
      </label>
      <div className="act-add">
        <label>
          题型{" "}
          <select value={item.type} onChange={(e) => choose(e.target.value as RecordField["type"])}>
            {Object.entries(types).map(([type, label]) => (
              <option key={type} value={type}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <Required item={item} patch={patch} />
        <button className="ap-link" type="button" onClick={remove}>
          移除此题
        </button>
      </div>
      {item.choices && <Options options={item.choices} set={(choices) => patch({ choices })} />}
    </fieldset>
  );
}

export function Questions({
  items = [],
  set,
}: {
  items?: RecordField[];
  set: (next: RecordField[]) => void;
}) {
  const add = () =>
    set([
      ...items,
      {
        id: "q_" + newId().replaceAll("-", "").slice(0, 24),
        label: "",
        type: "short",
        required: true,
      },
    ]);
  return (
    <div className="record-stack">
      {items.map((item, index) => (
        <Editor
          key={item.id}
          item={item}
          index={index}
          patch={(change) =>
            set(items.map((field) => (field === item ? { ...item, ...change } : field)))
          }
          remove={() => set(items.filter((field) => field !== item))}
        />
      ))}
      <div className="act-add">
        <button type="button" className="ev-ghost" onClick={add} disabled={items.length >= 20}>
          添加题目
        </button>
        <small>共 {items.length} 题，最多 20 题</small>
      </div>
    </div>
  );
}

function Required({ item, patch }: Pick<EditorProps, "item" | "patch">) {
  return (
    <label className="record-toggle">
      <input
        type="checkbox"
        checked={!!item.required}
        onChange={(e) => patch({ required: e.target.checked })}
      />
      必填
    </label>
  );
}
