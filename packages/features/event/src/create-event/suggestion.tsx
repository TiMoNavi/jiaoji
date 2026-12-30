import { useId, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import {
  defaultEventKind,
  eventTemplate,
  type EventSuggestion,
  type EventTemplateId,
} from "@jiaoji/schema";
import { Input, Label } from "../controls";
import { proposal, templates } from "./builder";
import type { EventEditor } from "./editor";

function useProposal() {
  const [idea, setIdea] = useState("");
  const [draft, setDraft] = useState<EventSuggestion>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = idea.trim().length >= 2 && !busy;

  function change(next: string) {
    setIdea(next);
    setError("");
    setDraft(undefined);
  }
  async function run() {
    if (!ready) return;
    setBusy(true);
    setError("");
    setDraft(undefined);
    try {
      setDraft(await proposal(idea));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return { idea, change, draft, busy, ready, error, run, dismiss: () => setDraft(undefined) };
}

function ProposalInput({ request }: { request: ReturnType<typeof useProposal> }) {
  const id = useId();
  return (
    <>
      <Label htmlFor={id}>说一句话，让 AI 起草</Label>
      <div className="ap-ai-row">
        <Input
          id={id}
          value={request.idea}
          disabled={request.busy}
          maxLength={500}
          placeholder="想在杭州办一场智能硬件黑客松"
          onChange={(e) => request.change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void request.run();
          }}
        />
        <button type="button" className="ev-ghost" disabled={!request.ready} onClick={request.run}>
          {request.busy ? "起草中…" : request.error ? "重新起草" : "起草"}
        </button>
      </div>
      <p className="ap-hint">你确认后再填进表单。时间、地点、名额和费用由你填写。</p>
      {request.error && (
        <p role="alert" className="ev-error">
          {request.error} 可以直接在下方填表。
        </p>
      )}
    </>
  );
}

type Review = {
  draft: EventSuggestion;
  template?: EventTemplateId;
  dismiss: () => void;
  apply: (withTemplate: boolean) => void;
};

function SuggestionReview({ draft, template, dismiss, apply }: Review) {
  const recommended =
    template && draft.kind !== eventTemplate(template).kind && draft.kind !== defaultEventKind;
  return (
    <div className="host-proposal">
      <strong>{draft.title}</strong>
      {draft.subtitle && <p>{draft.subtitle}</p>}
      <p>{draft.description}</p>
      {draft.keywords.length > 0 && <p>{draft.keywords.join(" · ")}</p>}
      {draft.audience && <p>面向人群（不公开） · {draft.audience}</p>}
      <p className="ap-hint">采用会替换名称、副标题、简介、关键词和面向人群。仍可修改。</p>
      <div className="host-choices">
        {recommended && (
          <button type="button" className="ev-ghost" onClick={() => apply(true)}>
            采用并选{templates[draft.kind].title}模板
          </button>
        )}
        <button type="button" className="ev-ghost" onClick={() => apply(false)}>
          采用文案
        </button>
        <button type="button" className="ap-link" onClick={dismiss}>
          保留原稿
        </button>
      </div>
    </div>
  );
}

export function Suggestion({ editor, creating }: { editor: EventEditor; creating: boolean }) {
  const request = useProposal();
  const { draft, dismiss } = request;
  return (
    <div className="ap-ai">
      <ProposalInput request={request} />
      {draft && (
        <SuggestionReview
          draft={draft}
          template={creating && !editor.locked ? editor.template : undefined}
          dismiss={dismiss}
          apply={(withTemplate) => {
            editor.adopt(draft, withTemplate);
            dismiss();
          }}
        />
      )}
    </div>
  );
}
