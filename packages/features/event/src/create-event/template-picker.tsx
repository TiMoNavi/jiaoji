import { useId } from "react";
import { eventTemplate, startingTemplates } from "@jiaoji/schema";
import { policyLabels } from "../enrollment-rules";
import { templates } from "./builder";
import type { EventEditor } from "./editor";

function TemplateSummary({ editor }: { editor: EventEditor }) {
  const match = templates[editor.template];
  const { join_policy, untimed } = editor.form;
  const { phases } = eventTemplate(editor.template);
  return (
    <div className="host-plan" aria-live="polite">
      <strong>{match.boards}</strong>
      <p>{match.prepare}</p>
      <p>
        {untimed ? "先安排一个现场步骤" : phases.map((phase) => phase.label).join(" → ")}
        。保存草稿后可以增删、改名或重新排序。
      </p>
      <p>
        {join_policy !== match.policy && "沿用你选的报名方式 · "}
        {policyLabels[join_policy]}
      </p>
      <details>
        <summary>成员和广场的默认设置</summary>
        <p>{match.visibility}</p>
      </details>
    </div>
  );
}

export function TemplatePicker({ editor }: { editor: EventEditor }) {
  const group = useId();
  return (
    <fieldset className="host-templates" disabled={editor.locked}>
      <legend>选择活动模板</legend>
      <div className="host-options">
        {startingTemplates.map(({ id }) => (
          <label key={id} data-selected={editor.template === id}>
            <input
              type="radio"
              name={group}
              value={id}
              checked={editor.template === id}
              onChange={() => editor.choose(id)}
            />
            {templates[id].title}
          </label>
        ))}
      </div>
      <TemplateSummary editor={editor} />
      {editor.locked && !editor.busy && editor.message.failed && (
        <p className="ap-hint">这次保存可能已经建好草稿。请保留原模板，重试会继续保存同一场。</p>
      )}
    </fieldset>
  );
}
