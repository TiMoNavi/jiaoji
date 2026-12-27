import { useEffect, useRef, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import { readSelection, saveSelection, type MaterialSelection } from "@/lib/interview-sources";
import type { InterviewFiles, Submission } from "./use-interview-files";
import styles from "./interview-files.module.css";

type Review = Pick<InterviewFiles, "saved" | "close"> & { pending: Submission; eventId?: string };
type Choice = MaterialSelection["rows"][number];

function useChoices(pending: Submission, eventId?: string) {
  const [model, setModel] = useState<MaterialSelection>();
  const [failed, setFailed] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let live = true;
    void readSelection(pending.files, eventId).then(
      (items) => {
        if (live) setModel(items);
      },
      (error) => {
        if (live) setFailed(errorText(error));
      },
    );
    return () => {
      live = false;
    };
  }, [pending, reload, eventId]);
  const refresh = () => {
    setFailed("");
    setModel(undefined);
    setReload((value) => value + 1);
  };
  return { model, setModel, failed, setFailed, refresh };
}

function toggle(view: MaterialSelection, id: string) {
  const ids = view.ids.includes(id) ? view.ids.filter((value) => value !== id) : [...view.ids, id];
  return { ...view, ids };
}

function source(row: Choice, selected: boolean, change: () => void) {
  return (
    <label key={row.id} className={styles.row}>
      <input type="checkbox" checked={selected} onChange={change} />
      <span>
        <b>{row.label}</b>
        <small>
          {row.kind === "link" ? "链接" : "文件"}
          {row.attached ? " · 本次上传" : ""}
        </small>
      </span>
    </label>
  );
}

function choices({ model, setModel, failed, refresh }: ReturnType<typeof useChoices>) {
  if (failed)
    return (
      <p role="alert" className={styles.problem}>
        {failed}{" "}
        <button type="button" onClick={refresh}>
          重新读取
        </button>
      </p>
    );
  if (!model) return <p role="status">正在核对资料…</p>;
  if (!model.rows.length && !model.unavailable)
    return <p>暂无可读资料。可以在对话框里添加文件或链接。</p>;
  return (
    <>
      {model.unavailable > 0 && (
        <p>此前有 {model.unavailable} 份资料已不可用，保存后将取消勾选。</p>
      )}
      <div className={styles.rows}>
        {model.rows.map((row) =>
          source(row, model.ids.includes(row.id), () => setModel(toggle(model, row.id))),
        )}
      </div>
      <p role="status" className={model.ids.length > 12 ? styles.problem : undefined}>
        已选 {model.ids.length} 份，最多 12 份。
      </p>
    </>
  );
}

function submitReview(
  review: Review,
  data: ReturnType<typeof useChoices>,
  saving: boolean,
  setSaving: (value: boolean) => void,
) {
  return async () => {
    const { model, failed, setFailed } = data;
    if (saving || failed || !model) return;
    setSaving(true);
    try {
      await saveSelection(model, model.ids, review.eventId);
      review.saved(model.ids.length);
    } catch (error) {
      setFailed(errorText(error));
      setSaving(false);
    }
  };
}

function useModal() {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return dialog;
}

function controls(
  review: Review,
  data: ReturnType<typeof useChoices>,
  saving: boolean,
  save: () => void,
) {
  const { pending } = review;
  const { model, failed } = data;
  const confirm =
    pending.manage ||
    (!model?.ids.length && !pending.text && !pending.files.some((row) => row.kind === "photo"));
  const disabled =
    saving ||
    !!failed ||
    !model ||
    (!model.rows.length && !model.unavailable) ||
    model.ids.length > 12;
  return (
    <footer>
      <button className="tp-ask-skip" type="button" disabled={saving} onClick={review.close}>
        {pending.manage ? "取消" : "稍后再选"}
      </button>
      <button className="tp-ask-go" type="button" disabled={disabled} onClick={save}>
        {saving ? "保存中…" : confirm ? "保存选择" : "确认并继续访谈"}
      </button>
    </footer>
  );
}

export function InterviewPicker(review: Review) {
  const { pending, close } = review;
  const dialog = useModal();
  const data = useChoices(pending, review.eventId);
  const [saving, setSaving] = useState(false);
  const save = submitReview(review, data, saving, setSaving);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="interview-files-title"
      className={styles.picker}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) close();
      }}
    >
      <h2 id="interview-files-title">AI 可以读哪些访谈资料？</h2>
      <p>只读取你勾选的文件和链接，用于制作画像。可随时在“访谈资料”里取消，原文件会保留。</p>
      {pending.text.trim() && <p className={styles.note}>一起发送的文字 · {pending.text.trim()}</p>}
      <fieldset disabled={saving}>{choices(data)}</fieldset>
      {controls(review, data, saving, save)}
    </dialog>
  );
}
