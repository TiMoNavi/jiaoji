import { useEffect, useMemo, useRef, useState } from "react";
import { FilePlus2, Link2, X } from "lucide-react";
import { errorText } from "@jiaoji/api-client";
import type { ProfileFirstStep } from "@jiaoji/schema";
import { readSelection, saveSelection, type MaterialSelection } from "@/lib/interview-sources";
import { useUploads } from "./use-uploads";
import type { Interview } from "./use-interview";
import { InterviewLead, Proceed } from "./interview-lead";

type Props = { interview: Interview; page: ProfileFirstStep };

function useUploaded(uploads: ReturnType<typeof useUploads>) {
  return useMemo(
    () =>
      uploads.rows.flatMap((row) =>
        row.materialId && row.status === "ready" && !row.error && row.kind !== "photo"
          ? [{ id: row.materialId, kind: row.kind, name: row.name }]
          : [],
      ),
    [uploads.rows],
  );
}

function useSources({ page, interview }: Props) {
  const uploads = useUploads();
  const [version, refresh] = useState(0);
  const [model, setModel] = useState<MaterialSelection>();
  const [failure, setFailure] = useState("");
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const uploaded = useUploaded(uploads);
  useEffect(() => {
    let live = true;
    setModel(undefined);
    setFailure("");
    void readSelection(uploaded, interview.eventId).then(
      (next) => {
        if (live) setModel(next);
      },
      (error) => {
        if (live) setFailure(errorText(error));
      },
    );
    return () => {
      live = false;
    };
  }, [version, uploaded, page.draft_version, interview.eventId]);
  const selected =
    model?.rows
      .filter((row) => choices[row.id] ?? model.ids.includes(row.id))
      .map((row) => row.id) ?? [];
  const toggle = (id: string, value: boolean) => setChoices((prev) => ({ ...prev, [id]: value }));
  return {
    uploads,
    model,
    selected,
    toggle,
    failure,
    setFailure,
    retry: () => refresh((value) => value + 1),
    interview,
    page,
  };
}

type Sources = ReturnType<typeof useSources>;

function useSaveSources(data: Sources) {
  const { interview, model, selected, setFailure } = data;
  const { submitting: saving, setSubmitting: setSaving } = interview;
  const lock = useRef(false);
  async function save(talk: boolean) {
    if (!model || lock.current) return;
    lock.current = true;
    setSaving(true);
    setFailure("");
    try {
      const saved = await saveSelection(model, selected, interview.eventId);
      interview.step.update(saved);
      await interview.draft.refresh();
      if (talk) interview.step.open("chat");
      else interview.step.next();
    } catch (reason) {
      setFailure(errorText(reason));
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  return { save, saving };
}

function FileInput({ uploads }: Sources) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="iv-upload" onClick={() => input.current?.click()}>
        <FilePlus2 aria-hidden size={22} /> 选择简历或作品集
        <small>PDF、Word、PPT、文本等，每份最多 20 MB</small>
      </button>
      <input
        type="file"
        ref={input}
        multiple
        hidden
        aria-label="上传访谈文件"
        accept=".pdf,.docx,.pptx,.xlsx,.txt,.html,.md"
        onChange={(e) => {
          uploads.addFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
    </>
  );
}
function SourceInputs(props: Sources) {
  const { uploads } = props;
  const [link, setLink] = useState("");
  return (
    <>
      <FileInput {...props} />
      <form
        className="iv-inline"
        onSubmit={(e) => {
          e.preventDefault();
          if (link.trim()) void uploads.addLink(link.trim());
        }}
      >
        <Link2 aria-hidden size={18} />
        <input
          value={link}
          type="url"
          placeholder="粘贴你本人的作品链接"
          aria-label="作品链接"
          onChange={(e) => setLink(e.target.value)}
        />
        <button type="submit" disabled={!link.trim() || uploads.busy}>
          添加
        </button>
      </form>
    </>
  );
}

function sourceProgress({ uploads }: Sources) {
  return uploads.rows
    .filter((row) => row.status !== "ready" || row.error || row.kind === "photo")
    .map((row) => (
      <div key={row.key} className="iv-inline">
        <span role={row.error ? "alert" : "status"}>
          {row.kind === "link" ? "作品链接" : row.name} ·{" "}
          {row.kind === "photo" ? "请在「照片」里选用途" : (row.error ?? row.text)}
        </span>
        {row.error && (
          <button type="button" onClick={() => uploads.retry(row.key)}>
            重试
          </button>
        )}
        <button type="button" aria-label="从列表移除" onClick={() => uploads.remove(row.key)}>
          <X aria-hidden size={16} />
        </button>
      </div>
    ));
}

function sourceChoices({ model, selected, toggle, failure, retry }: Sources) {
  if (!model && !failure) return <p role="status">正在核对可选资料…</p>;
  return (
    <>
      {model && model.unavailable > 0 && (
        <p>{model.unavailable} 份资料已失效，保存后会从已选列表移除。</p>
      )}
      {model?.rows.map((row) => (
        <label className="iv-choice" key={row.id}>
          <input
            type="checkbox"
            checked={selected.includes(row.id)}
            onChange={(e) => toggle(row.id, e.target.checked)}
          />
          <span>
            {row.label}
            <small>
              {row.kind === "link" ? "链接" : "文件"}
              {row.attached ? " · 刚刚添加" : ""}
            </small>
          </span>
        </label>
      ))}
      {failure && (
        <p role="alert">
          {failure}{" "}
          <button type="button" onClick={retry}>
            重新读取
          </button>
        </p>
      )}
    </>
  );
}

function manualLabel(count: number, previous?: number) {
  if (count) return "保存资料，自己填";
  return previous ? "不使用资料，自己填" : "没有，直接聊";
}

export function InterviewMaterials(props: Props) {
  const data = useSources(props);
  const { selected, uploads, model, interview } = data;
  const { save, saving } = useSaveSources(data);
  const disabled = !model || uploads.busy || selected.length > 12 || saving;
  return (
    <section className="iv-sheet iv-step">
      <InterviewLead lead="有现成的就省事了" title="有简历或作品吗？">
        我读完再问，就不用你从头讲。只会读你勾选的资料。
      </InterviewLead>
      <fieldset className="iv-fields" disabled={saving}>
        <SourceInputs {...data} />
        {sourceProgress(data)}
        {sourceChoices(data)}
        {!!props.page.material_ids?.length && (
          <small>取消勾选并保存，就能停止使用。原文件仍会保留。</small>
        )}
        {selected.length > 12 && <p role="alert">最多选择 12 份资料。</p>}
      </fieldset>
      <div className="iv-actions">
        <Proceed disabled={disabled} onClick={() => void save(true)}>
          {saving
            ? "正在保存…"
            : selected.length
              ? `确认 ${selected.length} 份资料，让小云访谈`
              : "让小云来访谈"}
        </Proceed>
        <button type="button" disabled={disabled} onClick={() => void save(false)}>
          {manualLabel(selected.length, props.page.material_ids?.length)}
        </button>
        {!model && data.failure && (
          <button type="button" onClick={interview.step.next}>
            保持原选择，先跳过
          </button>
        )}
      </div>
    </section>
  );
}
