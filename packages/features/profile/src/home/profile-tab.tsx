import { useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import Link from "next/link";
import {
  ProfilePaper,
  PublishedPaper,
  type usePublishedProfile,
} from "@jiaoji/web-kit/profile/profile-paper";
import type { useProfileDraft } from "../use-draft";

type ProfileTabProps = {
  draft: ReturnType<typeof useProfileDraft>;
  source: ReturnType<typeof usePublishedProfile>;
  onChange: () => Promise<void>;
};

function usePreview({ draft, source, onChange }: ProfileTabProps) {
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const published = source.page.status === "ready";
  const showDraft = preview || source.page.status === "missing";
  async function unpublish() {
    if (!window.confirm("取消发布后，其他人将看不到这份画像。草稿会保留，确定取消发布吗？")) return;
    setBusy(true);
    try {
      await api("/me/profile", "DELETE");
      await Promise.all([onChange(), draft.refresh()]);
      source.retry();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return { preview, setPreview, busy, error, published, showDraft, unpublish };
}

function DraftPage({ draft }: Pick<ProfileTabProps, "draft">) {
  return draft.view ? (
    <ProfilePaper profile={draft.view.profile} />
  ) : (
    <div className="paper-state">
      {draft.failed ? (
        <button onClick={() => void draft.refresh()}>重新加载草稿</button>
      ) : (
        "正在加载草稿…"
      )}
    </div>
  );
}

export function ProfileTab(props: ProfileTabProps) {
  const { draft, source } = props;
  const { preview, setPreview, busy, error, published, showDraft, unpublish } = usePreview(props);
  return (
    <section className="paper-home" aria-label="我的画像">
      <header className="paper-toolbar">
        <strong>{showDraft ? "草稿 · 仅自己可见" : published ? "已发布的画像" : "我的画像"}</strong>
        {published && (
          <button onClick={() => setPreview((v) => !v)}>
            {preview ? "查看已发布版" : "查看草稿"}
          </button>
        )}
        {published && !preview && (
          <button disabled={busy} onClick={unpublish}>
            取消发布
          </button>
        )}
        <Link href="/chat">{published ? "编辑画像" : "编辑与发布"}</Link>
      </header>
      {error && <p role="alert">{error}</p>}
      {showDraft ? <DraftPage draft={draft} /> : <PublishedPaper source={source} />}
    </section>
  );
}
