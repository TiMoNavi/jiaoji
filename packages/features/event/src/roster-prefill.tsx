import { useState } from "react";
import type { RosterPrefill } from "@jiaoji/schema";
import { api } from "@jiaoji/api-client";

type Props = {
  status: string;
  prefill: RosterPrefill;
  change: (value: RosterPrefill) => void;
  busy: boolean;
  eventId: string;
  run: (work: () => Promise<void>) => Promise<void>;
  saved: () => void;
};

function Tags({ values, onChange }: { values: string[]; onChange: (values: string[]) => void }) {
  const [raw, setRaw] = useState(values.join("、"));
  return (
    <input
      value={raw}
      onChange={(e) => {
        const next = e.target.value;
        setRaw(next);
        onChange(
          next
            .split(/[、,，]/)
            .map((label) => label.trim())
            .filter(Boolean),
        );
      }}
    />
  );
}

function PrefillFields({ change, prefill }: Props) {
  const text = (key: "name" | "role", label: string, limit: number) => (
    <label>
      {label}
      <input
        maxLength={limit}
        value={prefill[key]}
        onChange={(e) => change({ ...prefill, [key]: e.target.value })}
      />
    </label>
  );
  return (
    <>
      {text("name", "姓名", 40)}
      {text("role", "身份", 120)}
      <label>
        技能（顿号分隔）
        <Tags values={prefill.skills} onChange={(skills) => change({ ...prefill, skills })} />
      </label>
      <label>
        兴趣（顿号分隔）
        <Tags
          values={prefill.interests}
          onChange={(interests) => change({ ...prefill, interests })}
        />
      </label>
      <label>
        简介
        <textarea
          rows={3}
          maxLength={2000}
          value={prefill.material}
          onChange={(e) => change({ ...prefill, material: e.target.value })}
        />
      </label>
    </>
  );
}

export function RosterPrefillForm(props: Props) {
  const { status, prefill, eventId, busy, run, saved } = props;
  async function confirm() {
    if (
      [prefill.skills, prefill.interests].some(
        (items) => items.length > 20 || items.some((item) => item.length > 40),
      )
    ) {
      throw new Error("技能、兴趣各限 20 项，每项最多 40 个字。");
    }
    await api("/events/" + eventId + "/roster/mine", "PUT", prefill, AbortSignal.timeout(15000));
    saved();
  }
  return (
    <form
      className="en-stack"
      onSubmit={(e) => {
        e.preventDefault();
        void run(confirm);
      }}
    >
      <p role="status">{status}</p>
      <p>以下资料来自名单，可以修改或跳过。保存后只补充资料草稿里的空白项，不会自动公开。</p>
      <fieldset className="en-fields" disabled={busy}>
        <PrefillFields {...props} />
        <button type="submit" className="ev-ghost">
          保存为草稿
        </button>
      </fieldset>
    </form>
  );
}
