import { PhaseLimits, type PhaseGuide } from "@jiaoji/schema";
import { entryKey, type EntryChoice } from "./entries-model";
import { moveStep } from "./timeline-model";
import {
  approaches,
  destinations,
  address,
  highlighted,
  entryLabels,
  toggleFocus,
  type Prompt,
} from "./timeline-options";

type GuidanceProps = {
  guide: PhaseGuide;
  entries: EntryChoice[];
  onChange: (guide: PhaseGuide) => void;
};
type ActionProps = {
  title: string;
  value: Prompt;
  entries: EntryChoice[];
  onChange: (value: Prompt) => void;
};

function ActionFields({ title, value, entries, onChange }: ActionProps) {
  const options = destinations(entries, value);
  return (
    <div className="timeline-pair">
      <label>
        {title}去哪里
        <select
          value={address(value)}
          onChange={(e) => {
            const option = options.find(({ prompt }) => address(prompt) === e.target.value);
            if (option) onChange(option.prompt);
          }}
        >
          {options.map(({ title, prompt }) => (
            <option key={address(prompt)} value={address(prompt)}>
              {title}
            </option>
          ))}
        </select>
      </label>
      <label>
        {title}文字
        <input
          type="text"
          required
          maxLength={32}
          value={value.label}
          onChange={(e) => onChange({ ...value, label: e.target.value })}
        />
      </label>
    </div>
  );
}

function Highlights({ guide, entries, onChange }: GuidanceProps) {
  return (
    <div className="timeline-highlights">
      <b>这一步突出哪些板块</b>
      <div className="org-row">
        {entryLabels(entries).map((entry) => (
          <button
            type="button"
            className="timeline-chip"
            key={entryKey(entry)}
            aria-pressed={highlighted(guide, entry)}
            onClick={() => onChange(toggleFocus(guide, entry, entries))}
          >
            {entry.caption}
            {!entry.open && <small> · 未开放</small>}
          </button>
        ))}
      </div>
      <small>
        {entries.length
          ? "未突出的板块仍能使用。参加者看不到未开放的入口。"
          : "可在现场板块添加入口，设置好后再来选择。"}
      </small>
    </div>
  );
}

function SmallStepTools({
  index,
  steps,
  update,
}: {
  index: number;
  steps: Prompt[];
  update: (steps: Prompt[]) => void;
}) {
  return (
    <div className="org-row">
      <button
        className="ap-link"
        type="button"
        disabled={!index}
        onClick={() => update(moveStep(steps, index, index - 1))}
      >
        上移
      </button>
      <button
        className="ap-link"
        type="button"
        disabled={index === steps.length - 1}
        onClick={() => update(moveStep(steps, index, index + 1))}
      >
        下移
      </button>
      <button
        className="ap-link"
        type="button"
        onClick={() => update(steps.filter((_, i) => i !== index))}
      >
        删除小步
      </button>
    </div>
  );
}

function SmallSteps({ guide, entries, onChange }: GuidanceProps) {
  const { steps } = guide;
  const update = (steps: Prompt[]) => onChange({ ...guide, steps });
  const canAdd = steps.length < PhaseLimits.maxSteps;
  return (
    <div className="org-stack">
      <div className="org-heading">
        <b>
          参加者的小步骤 · {steps.length}/{PhaseLimits.maxSteps}
        </b>
        <button
          type="button"
          className="ap-link"
          disabled={!canAdd}
          onClick={() => update([...steps, { label: "了解活动", target: "info" }])}
        >
          添加小步
        </button>
      </div>
      {steps.length === 0 && <small>不需要逐项引导时，可以留空。</small>}
      {steps.map((item, index) => (
        <div key={index} className="timeline-task">
          <ActionFields
            title={"小步 " + (index + 1)}
            entries={entries}
            value={item}
            onChange={(next) => update(steps.map((step, i) => (i === index ? next : step)))}
          />
          <SmallStepTools index={index} steps={steps} update={update} />
        </div>
      ))}
    </div>
  );
}

export function GuidanceOptions(props: GuidanceProps) {
  const { guide, onChange } = props;
  return (
    <>
      <label>
        推荐入口打开
        <select
          value={guide.via}
          onChange={(e) => onChange({ ...guide, via: e.target.value as PhaseGuide["via"] })}
        >
          {Object.entries(approaches).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </select>
      </label>

      <SmallSteps {...props} />
    </>
  );
}

export function Guidance(props: GuidanceProps) {
  const { guide, entries, onChange } = props;
  return (
    <>
      <Highlights {...props} />
      <ActionFields
        title="主按钮"
        entries={entries}
        value={guide.button}
        onChange={(button) => onChange({ ...guide, button })}
      />
    </>
  );
}
