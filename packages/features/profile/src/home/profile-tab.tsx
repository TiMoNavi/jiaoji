import { useEffect, useRef, useState } from "react";
import { MyHome } from "@jiaoji/schema";
import { Download } from "lucide-react";
import { api, errorText } from "@jiaoji/api-client";
import Link from "next/link";
import { PaperDialog } from "@jiaoji/web-kit/components/flow/profile-overlay";
import { notifyAvatarChanged } from "@jiaoji/web-kit/lib/me";
import {
  ProfilePaper,
  PublishedPaper,
  type usePublishedProfile,
} from "@jiaoji/web-kit/profile/profile-paper";
import type { useProfileDraft } from "../use-draft";
import { homeRelease } from "../publication";
import { useSharing } from "../sharing";
import type { ShareFeedback } from "../sharing-feedback";
import { FeedbackLink } from "../sharing-panel";
import { chatLink } from "./events";

type ProfileTabProps = {
  home: MyHome;
  reading: number;
  draft: ReturnType<typeof useProfileDraft>;
  source: ReturnType<typeof usePublishedProfile>;
  feedback: ShareFeedback;
  onChange: (home: MyHome) => void;
  reload: () => Promise<void>;
};

function useWithdrawal({ draft, home, onChange, reload }: ProfileTabProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function unpublish() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await api("/me/profile", "DELETE", undefined, AbortSignal.timeout(15_000));
      const latest = MyHome.safeParse(response).data;
      if (!latest || latest.id !== home.id || latest.profile_published_at)
        throw new Error("主页状态已变化，请核对后再试。");
      onChange(latest);
      notifyAvatarChanged(latest);
      setNotice("已取消发布。公开链接和推荐已关闭，草稿仍然保留。");
      void draft.refresh();
    } catch (failure) {
      setError(errorText(failure));
      // 删除请求可能已生效。即便回包丢失，也要重新读取发布状态。
      await reload();
    } finally {
      setBusy(false);
      setOpen(false);
    }
  }
  return { open, setOpen, busy, error, notice, unpublish };
}

function Withdrawal({ state }: { state: ReturnType<typeof useWithdrawal> }) {
  const close = () => !state.busy && state.setOpen(false);
  return (
    <PaperDialog label="取消发布画像" className="share-modal" onClose={close}>
      <header>
        <h2>取消发布画像？</h2>
      </header>
      <section>
        <p>所有活动里的推荐和旧主页链接都会失效，其他人也无法再从主页查看你的联系方式。</p>
        <p>你的草稿和已参加的活动会保留，已经发出的图片无法收回。</p>
        <div className="share-options">
          <button disabled={state.busy} onClick={close}>
            继续保留
          </button>
          <button className="revoke" disabled={state.busy} onClick={() => void state.unpublish()}>
            {state.busy ? "正在取消…" : "确认取消发布"}
          </button>
        </div>
      </section>
    </PaperDialog>
  );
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

function SavePaper({
  sharing,
  feedback,
}: {
  sharing: ReturnType<typeof useSharing>;
  feedback: ShareFeedback;
}) {
  const { busy, done, send, notice } = sharing;
  return (
    <>
      {done !== "expired" && (
        <button
          type="button"
          className="save-paper"
          disabled={busy}
          onClick={() => void send("save")}
        >
          <Download aria-hidden size={16} />
          保存长图
        </button>
      )}
      {notice && (
        <p className="share-message" role="status">
          {notice}
          {done === "saved" && <FeedbackLink feedback={feedback} saved />}
        </p>
      )}
    </>
  );
}

function useReading(reading: number) {
  const [preview, setPreview] = useState(false);
  const manual = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!reading) return;
    setPreview(false);
    manual.current?.focus({ preventScroll: true });
    manual.current?.scrollIntoView({ block: "start" });
  }, [reading]);
  return { preview, setPreview, manual };
}

function WithdrawalStatus({
  state,
  published,
}: {
  state: ReturnType<typeof useWithdrawal>;
  published: boolean;
}) {
  return (
    <>
      {state.open && <Withdrawal state={state} />}
      {state.error && published && <p role="alert">{state.error} 请核对主页状态后重试。</p>}
      {state.notice && !published && (
        <p className="mp-note-ok" role="status">
          {state.notice}
        </p>
      )}
    </>
  );
}

export function ProfileTab(props: ProfileTabProps) {
  const { draft, source, reading, home, feedback } = props;
  const { preview, setPreview, manual } = useReading(reading);
  const state = useWithdrawal(props);
  const published = !!home.profile_published_at;
  const showDraft = preview || !published;
  const release =
    !state.busy && !showDraft && source.page.status === "ready"
      ? homeRelease(home, source.page.profile)
      : null;
  const sharing = useSharing(release, feedback);
  return (
    <section className="paper-home" aria-label="我的画像" tabIndex={-1} ref={manual}>
      <header className="paper-toolbar">
        <strong>{showDraft ? "草稿 · 仅自己可见" : "已发布的画像"}</strong>
        {release && <SavePaper sharing={sharing} feedback={feedback} />}
        {published && (
          <button onClick={() => setPreview((v) => !v)}>
            {preview ? "查看已发布版" : "查看草稿"}
          </button>
        )}
        {published && !preview && (
          <button disabled={state.busy} onClick={() => state.setOpen(true)}>
            取消发布
          </button>
        )}
        <Link href={chatLink(feedback.scope)}>{published ? "编辑画像" : "编辑与发布"}</Link>
      </header>
      {published && !preview && !home.public_page && (
        <p className="share-message">
          访客主页尚未开放。要制作分享长图，请先
          <Link href={chatLink(feedback.scope, true)}>核对访客范围并重新发布</Link>。
        </p>
      )}
      <WithdrawalStatus state={state} published={published} />
      {showDraft ? <DraftPage draft={draft} /> : <PublishedPaper source={source} />}
      {sharing.paper}
    </section>
  );
}
