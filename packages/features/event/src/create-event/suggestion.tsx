import {
  EventKind,
  findDraft,
  defaultEventKind,
  eventTemplate,
  type CreationDraft,
  type EventSuggestion,
  type EventTemplateId,
} from "@jiaoji/schema";
import { CreationPanel, type DraftValues } from "@jiaoji/web-kit/creation-draft";
import { splitKeywords, type FormState } from "../form-state";
import { proposal, templates } from "./builder";
import type { EventEditor } from "./editor";

const choices = Object.fromEntries(EventKind.options.map((key) => [key, templates[key].title]));

/** 保留旧的请求与返回格式。只有文案和类型建议，手填的事实不会被替换。 */
async function legacy(idea: string, signal: AbortSignal): Promise<CreationDraft> {
  const draft = await proposal(idea, signal);
  const { title, subtitle, description, audience, kind, keywords } = draft;
  const copy = { title, subtitle, description, audience, kind, keywords: keywords.join("、") };
  return {
    id: "event",
    fields: Object.entries(copy)
      .filter(([, value]) => !!value.trim())
      .map(([key, value]) =>
        originalCopy(idea, key, value)
          ? { key, value, origin: "said", quote: value }
          : { key, value, origin: "ai" },
      ),
  };
}

export function originalCopy(idea: string, key: string, value: string) {
  const label = findDraft("event")?.fields.find((f) => f.key === key)?.label;
  if (idea === value) return true;
  const sentences = idea.match(/[^。！？!?]+[。！？!?]?/gu) ?? [];
  const original = sentences.some((line) => {
    const text = line.trim();
    const content =
      label && text.startsWith(label)
        ? text.slice(label.length).replace(/^\s*[:：]\s*/u, "")
        : text;
    return value === content || content.replace(/。$/u, "") === value;
  });
  return original || (key === "description" && idea.split(/[，,]/u)[0] === value);
}

export function reviewedCopy(current: FormState, values: DraftValues): EventSuggestion {
  return {
    title: values.title ?? current.title,
    description: values.description ?? current.description,
    subtitle: values.subtitle ?? current.subtitle,
    keywords: splitKeywords(values.keywords ?? current.keywords),
    audience: values.audience ?? current.audience,
    kind: EventKind.safeParse(values.kind).data ?? current.kind,
  };
}

function templateChoice(values: DraftValues, template?: EventTemplateId) {
  const kind = EventKind.safeParse(values.kind).data;
  if (!template || !kind || kind === eventTemplate(template).kind || kind === defaultEventKind)
    return;
  return "采用并选" + templates[kind].title + "模板";
}

export function Suggestion({ editor, creating }: { editor: EventEditor; creating: boolean }) {
  const selected = creating && !editor.locked ? editor.template : undefined;
  const { title, subtitle, description, audience, keywords } = editor.form;
  return (
    <CreationPanel
      host="event"
      legacy={legacy}
      copyOnly
      expectedOwner={editor.owner}
      current={{ title, subtitle, description, audience, keywords, kind: editor.template }}
      busy={editor.busy}
      choices={choices}
      reviewClass="host-proposal"
      accept="采用文案"
      placeholder="想在杭州办一场智能硬件黑客松"
      hint="仅采用文案。时间、地点、名额和费用请在下方核对填写。"
      template={(values) => templateChoice(values, selected)}
      apply={(values, withTemplate, owner) =>
        editor.adopt(reviewedCopy(editor.form, values), withTemplate, owner)
      }
    />
  );
}
