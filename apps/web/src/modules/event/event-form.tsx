"use client";

import { missingForPublish } from "@jiaoji/schema";
import type { EventSuggestion, OwnedEvent } from "@jiaoji/schema";
import { Input, Label } from "./controls";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { api, errorText } from "./api";
import { checkForm, previewInfo, toFormState } from "./form-state";
import type { FormState } from "./form-state";
import { PosterBackground, usePosterBackground } from "./poster-background";
import { Poster } from "./poster";

const KINDS = [
  ["hackathon", "黑客松"],
  ["academic", "学术会议"],
  ["casual", "休闲局"],
  ["forum", "论坛 / 行业会"],
  ["custom", "其他"],
] as const;

function Field({
  label,
  required,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="ap-field">
      <Label htmlFor={id}>
        {label}
        {required && <span className="ap-required">必填</span>}
      </Label>
      {children(id)}
      {hint && <p className="ap-hint">{hint}</p>}
    </div>
  );
}

export function EventForm({
  event,
  onSaved,
}: {
  event: OwnedEvent | null;
  onSaved: (event: OwnedEvent) => void;
}) {
  const [form, setForm] = useState<FormState>(() => toFormState(event));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ text: "", failed: false });
  const background = usePosterBackground();
  const [createdId, setCreatedId] = useState<string>();
  const published = event?.status === "published";

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setMessage({ text: "", failed: false });
  }

  async function save(publish: boolean) {
    const { edit, problem } = checkForm(form);
    if (!edit) return setMessage({ text: problem, failed: true });
    if (publish || published) {
      const missing = missingForPublish(previewInfo(form));
      if (missing.length) {
        return setMessage({ text: `还差：${missing.join("、")}`, failed: true });
      }
    }
    setBusy(true);
    try {
      const id = event?.id ?? createdId;
      let saved = id
        ? await api<OwnedEvent>(`/events/${id}`, "PATCH", edit)
        : await api<OwnedEvent>("/events", "POST", edit);
      if (!id) setCreatedId(saved.id);
      saved = await background.save(saved);
      if (publish) {
        saved = await api<OwnedEvent>(`/events/${saved.id}/publish`, "POST");
      }
      onSaved(saved);
      setMessage({ text: publish ? "发布成功" : "已保存", failed: false });
    } catch (error) {
      setMessage({ text: errorText(error), failed: true });
    } finally {
      setBusy(false);
    }
  }

  function applySuggestion(draft: EventSuggestion) {
    const kindLabel = (kind: FormState["kind"]) =>
      KINDS.find(([value]) => value === kind)?.[1] ?? "其他";
    const confirmation = [
      "确认把这份 AI 建议写入活动草稿吗？",
      `活动名称：${form.title || "（空）"} → ${draft.title}`,
      `活动类型：${kindLabel(form.kind)} → ${kindLabel(draft.kind)}`,
      "确认后仍可在表单里继续修改，发布前会再次由你确认。",
    ].join("\n");
    if (!window.confirm(confirmation)) return;
    setForm((current) => ({
      ...current,
      title: draft.title,
      subtitle: draft.subtitle,
      keywords: draft.keywords.join(" "),
      description: draft.description,
      audience: draft.audience,
      kind: draft.kind,
    }));
    setMessage({ text: "草稿填好了。检查一下，再补上时间和地点", failed: false });
  }

  return (
    <div className="ap-editor">
      <form
        className="ap-card ap-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save(!published);
        }}
      >
        {!published && <AiDraft onDraft={applySuggestion} />}
        <Field label="活动名称" required>
          {(id) => (
            <Input
              id={id}
              value={form.title}
              maxLength={40}
              placeholder="例如：智能硬件黑客松"
              onChange={(e) => set("title", e.target.value)}
            />
          )}
        </Field>
        <Field label="活动简介" required hint="参加者能看到，AI 也靠它理解这场活动">
          {(id) => (
            <textarea
              id={id}
              className="ap-textarea"
              rows={4}
              value={form.description}
              maxLength={2000}
              placeholder="这场活动做什么，来了能得到什么"
              onChange={(e) => set("description", e.target.value)}
            />
          )}
        </Field>
        <div className="ap-pair">
          <Field label="开始时间" required>
            {(id) => (
              <Input
                id={id}
                type="datetime-local"
                value={form.starts}
                onChange={(e) => set("starts", e.target.value)}
              />
            )}
          </Field>
          <Field label="结束时间" required>
            {(id) => (
              <Input
                id={id}
                type="datetime-local"
                value={form.ends}
                onChange={(e) => set("ends", e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label="地点" required>
          {(id) => (
            <Input
              id={id}
              value={form.location}
              maxLength={80}
              placeholder="例如：杭州 未来科技城"
              onChange={(e) => set("location", e.target.value)}
            />
          )}
        </Field>
        <div className="ap-pair">
          <Field label="活动类型" hint="决定 AI 访谈问什么">
            {(id) => (
              <select
                id={id}
                className="ap-select"
                value={form.kind}
                onChange={(e) => set("kind", e.target.value as FormState["kind"])}
              >
                {KINDS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="报名方式" hint="邀请码印在海报上，需要把关请选审批或仅限名单">
            {(id) => (
              <select
                id={id}
                className="ap-select"
                value={form.join_policy}
                onChange={(e) => set("join_policy", e.target.value as FormState["join_policy"])}
              >
                <option value="open">凭邀请码直接加入</option>
                <option value="approval">需要我审批</option>
                <option value="roster">仅限名单上的人</option>
              </select>
            )}
          </Field>
        </div>

        <details className="ap-more">
          <summary>更多内容（选填，不填的栏目主页上不显示）</summary>
          <Field label="副标题">
            {(id) => (
              <Input
                id={id}
                value={form.subtitle}
                maxLength={60}
                placeholder="一句话说清亮点"
                onChange={(e) => set("subtitle", e.target.value)}
              />
            )}
          </Field>
          <Field label="关键词" hint="最多 4 个，用空格分开">
            {(id) => (
              <Input
                id={id}
                value={form.keywords}
                placeholder="智能硬件 现场组队 公开路演"
                onChange={(e) => set("keywords", e.target.value)}
              />
            )}
          </Field>
          <Field label="主办方名称">
            {(id) => (
              <Input
                id={id}
                value={form.organizer_name}
                maxLength={40}
                onChange={(e) => set("organizer_name", e.target.value)}
              />
            )}
          </Field>
          <div className="ap-pair">
            <Field label="名额">
              {(id) => (
                <Input
                  id={id}
                  type="number"
                  min={1}
                  max={5000}
                  value={form.capacity}
                  onChange={(e) => set("capacity", e.target.value)}
                />
              )}
            </Field>
            <Field label="费用">
              {(id) => (
                <Input
                  id={id}
                  value={form.fee}
                  maxLength={30}
                  placeholder="例如：免费"
                  onChange={(e) => set("fee", e.target.value)}
                />
              )}
            </Field>
          </div>
          <Field label="面向人群" hint="不会公开展示，只给 AI 用来做访谈和推荐">
            {(id) => (
              <Input
                id={id}
                value={form.audience}
                maxLength={200}
                placeholder="例如：高校学生和独立开发者"
                onChange={(e) => set("audience", e.target.value)}
              />
            )}
          </Field>
          <Rows
            title="活动亮点"
            limit={4}
            rows={form.highlights}
            columns={[
              { key: "title", label: "亮点", max: 20 },
              { key: "text", label: "一句说明", max: 80 },
            ]}
            onChange={(rows) => set("highlights", rows)}
          />
          <Rows
            title="活动安排"
            limit={12}
            rows={form.agenda}
            columns={[
              { key: "time", label: "时间，如 20 日 09:30", max: 30 },
              { key: "title", label: "做什么", max: 60 },
            ]}
            onChange={(rows) => set("agenda", rows)}
          />
          <Field label="参与须知" hint="一行一条，最多 8 条">
            {(id) => (
              <textarea
                id={id}
                className="ap-textarea"
                rows={3}
                value={form.notes}
                onChange={(e) => set("notes", e.target.value)}
              />
            )}
          </Field>
        </details>

        {message.text && (
          <p
            role={message.failed ? "alert" : "status"}
            className={message.failed ? "ev-error" : "ap-ok"}
          >
            {message.text}
          </p>
        )}
        <div className="ap-buttons">
          {!published && (
            <button
              type="button"
              className="ev-ghost"
              disabled={busy || background.processing}
              onClick={() => save(false)}
            >
              保存草稿
            </button>
          )}
          <button type="submit" className="ev-primary" disabled={busy || background.processing}>
            {busy ? "保存中…" : published ? "保存修改" : "发布活动"}
          </button>
        </div>
      </form>

      <aside className="ap-preview" aria-label="海报预览">
        <p className="ap-hint">海报预览</p>
        <div className="ap-poster">
          <Poster
            id="preview"
            eventId={event?.id}
            posterId={event?.settings.poster_id}
            preview={background.preview}
            info={previewInfo(form)}
            code={event?.code ?? null}
            // 有邀请码说明数据来自接口，这时一定在浏览器里
            url={event?.code ? `${window.location.origin}/e/${event.code}` : null}
          />
        </div>
        <PosterBackground
          background={background}
          hasImage={!!event?.settings.poster_id}
          disabled={busy}
        />
      </aside>
    </div>
  );
}

/** 说一句话，让 AI 填名称、简介这些。只填表单，不会自动保存 */
function AiDraft({ onDraft }: { onDraft: (draft: EventSuggestion) => void }) {
  const [idea, setIdea] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run() {
    if (idea.trim().length < 2 || busy) return;
    setBusy(true);
    setError("");
    try {
      onDraft(await api<EventSuggestion>("/events/ai-draft", "POST", { idea }));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ap-ai">
      <Label htmlFor="ai-idea">说一句话，让 AI 起草</Label>
      <div className="ap-ai-row">
        <Input
          id="ai-idea"
          value={idea}
          maxLength={500}
          placeholder="想在杭州办一场智能硬件黑客松"
          onChange={(e) => setIdea(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void run();
          }}
        />
        <button type="button" className="ev-ghost" disabled={busy} onClick={run}>
          {busy ? "起草中…" : "起草"}
        </button>
      </div>
      <p className="ap-hint">会覆盖名称、副标题、关键词、简介和面向人群。时间和地点要自己填。</p>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </div>
  );
}

function Rows<K extends string>({
  title,
  limit,
  rows,
  columns,
  onChange,
}: {
  title: string;
  limit: number;
  rows: Record<K, string>[];
  columns: { key: K; label: string; max: number }[];
  onChange: (rows: Record<K, string>[]) => void;
}) {
  const empty = () => Object.fromEntries(columns.map((c) => [c.key, ""])) as Record<K, string>;
  return (
    <fieldset className="ap-rows">
      <legend>{title}</legend>
      {rows.map((row, index) => (
        <div key={index} className="ap-row">
          {columns.map((column) => (
            <Input
              key={column.key}
              aria-label={`${title}第 ${index + 1} 条：${column.label}`}
              placeholder={column.label}
              maxLength={column.max}
              value={row[column.key]}
              onChange={(e) =>
                onChange(
                  rows.map((item, i) =>
                    i === index ? { ...item, [column.key]: e.target.value } : item,
                  ),
                )
              }
            />
          ))}
          <button
            type="button"
            className="ap-link"
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            删除
          </button>
        </div>
      ))}
      {rows.length < limit && (
        <button type="button" className="ap-link" onClick={() => onChange([...rows, empty()])}>
          + 添加一条
        </button>
      )}
    </fieldset>
  );
}
