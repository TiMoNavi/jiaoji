import type { Contest } from "../../activity-types";
import { contestScoring, contestSource } from "@jiaoji/schema";
import { usesJury, usesAudience } from "./state";
import { newId } from "../../activity-api";
import { Discard, useDraft } from "../../manage/commands";

export function useScoring(config: Contest["config"]) {
  return useDraft({
    source: contestSource(config),
    method: contestScoring(config),
    tracks: config.tracks.join("、"),
    criteria: config.criteria,
    votes: String(config.audience_votes),
  });
}

type RulesProps = {
  config: Contest["config"];
  form: ReturnType<typeof useScoring>;
  locked: boolean;
  busy: boolean;
  save: () => Promise<void>;
};

export function ScoreRules(props: RulesProps) {
  const { form, save, busy, config } = props;
  const { draft, changed, stale, reset } = form;
  return (
    <form
      className="ec-stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed && !stale && !busy) void save();
      }}
    >
      <h4>评分规则</h4>
      <ContestFields form={form} config={config} />
      {usesJury(config) &&
        draft.criteria.map((item, index) => (
          <CriterionEditor key={item.id} {...props} index={index} />
        ))}
      {usesJury(config) && <NewCriterion {...props} />}
      {changed && (
        <div className="act-add">
          <button type="submit" className="ev-primary" disabled={busy || stale}>
            保存评分规则
          </button>
          <Discard stale={stale} reset={reset} />
        </div>
      )}
    </form>
  );
}

function ContestFields({ form, config }: Pick<RulesProps, "form" | "config">) {
  const mandatory = contestScoring(config) === "audience";
  const { draft, change } = form;
  return (
    <div className="act-form">
      <label>
        赛道（用顿号分开）
        <input
          value={draft.tracks}
          placeholder="留空则不分赛道"
          onChange={(e) => change({ ...draft, tracks: e.target.value })}
        />
      </label>
      {usesAudience(config) && (
        <label>
          {mandatory ? "每人可投几票" : "每人观众票（0 为不开）"}
          <input
            required
            type="number"
            min={mandatory ? 1 : 0}
            max={10}
            value={draft.votes}
            onChange={(e) => change({ ...draft, votes: e.target.value })}
          />
        </label>
      )}
    </div>
  );
}

function NewCriterion({ form: { draft, change }, locked, busy }: RulesProps) {
  const add = () =>
    change({ ...draft, criteria: [...draft.criteria, { id: newId(), name: "", max: 10 }] });
  return (
    <div className="act-add">
      {!locked && (
        <button
          type="button"
          className="ap-link"
          disabled={busy || draft.criteria.length >= 8}
          onClick={add}
        >
          添加评分项
        </button>
      )}
      <small>
        满分 {draft.criteria.reduce((sum, item) => sum + item.max, 0)} 分 ·{" "}
        {locked ? "有评分后不能改评分项" : "按评委总分的平均值排名"}
      </small>
    </div>
  );
}

function criterionFields(form: RulesProps["form"], index: number) {
  const { draft, change } = form;
  const item = draft.criteria[index]!;
  const update = (patch: Partial<typeof item>) =>
    change({
      ...draft,
      criteria: draft.criteria.map((criterion) =>
        criterion.id === item.id ? { ...item, ...patch } : criterion,
      ),
    });
  const remove = () =>
    change({ ...draft, criteria: draft.criteria.filter((criterion) => criterion.id !== item.id) });
  return { item, update, remove };
}

function CriterionEditor({ form, locked, busy, index }: RulesProps & { index: number }) {
  const { item, update, remove } = criterionFields(form, index);
  return (
    <div className="ec-number-row">
      <label>
        评分项 {index + 1}
        <input
          required
          maxLength={20}
          disabled={locked}
          value={item.name}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      <Maximum value={item.max} locked={locked} set={(max) => update({ max })} />
      {!locked && (
        <button
          type="button"
          className="ap-link ec-danger"
          disabled={busy || form.draft.criteria.length === 1}
          onClick={remove}
          aria-label={`删除评分项 ${index + 1}`}
        >
          移除
        </button>
      )}
    </div>
  );
}

function Maximum({
  locked,
  value,
  set,
}: {
  locked: boolean;
  value: number;
  set: (max: number) => void;
}) {
  return (
    <label>
      满分
      <input
        required
        type="number"
        min={1}
        max={100}
        disabled={locked}
        value={value || ""}
        onChange={(e) => set(Number(e.target.value))}
      />
    </label>
  );
}
