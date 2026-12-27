"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { interviewEvent } from "@/lib/interview-first";
import { eventPhase, goLogin, useSession } from "@jiaoji/web-kit/lib/session";
import { InterviewStudio } from "./interview-studio";
import { AgentView } from "./agent-view";
import { PaperDialog, ProfileOverlay } from "@jiaoji/web-kit/components/flow/profile-overlay";
import { Published } from "@jiaoji/feature-profile/published";
import { Shell } from "@jiaoji/web-kit/components/flow/shell";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";
import { Say, Thread, type Item } from "./thread";
import { ProfilePanel, PublicPageConsent, InterviewEvidence } from "@jiaoji/feature-profile/panel";
import {
  useInterview,
  useInterviewReturn,
  type Interview,
  type InterviewContext,
} from "./use-interview";
import { InterviewPicker } from "./interview-picker";
import {
  useInterviewFiles,
  InterviewUploadContext,
  type InterviewFiles,
} from "./use-interview-files";

const STARTERS = ["最近我在做…", "这件事里，我负责…", "我擅长帮大家…", "我更喜欢这样合作…"];

function preview({ draft, publisher, published, event }: Interview) {
  return draft.view ? (
    <ProfilePanel
      eventId={event?.id}
      view={draft.view}
      publisher={publisher}
      onPublished={published}
      onChange={draft.apply}
    />
  ) : (
    <div className="paper-state">
      {draft.failed ? (
        <button onClick={() => void draft.refresh()}>重新加载画像</button>
      ) : (
        "正在加载画像…"
      )}
    </div>
  );
}

function interviewStatus(
  { progress, hasPublished, thread, busy, step, retry }: Interview,
  files: InterviewFiles,
) {
  return (
    <div className="tp-host-top">
      {progress && <span role="status">{progress}</span>}
      {hasPublished && <span>修改后需重新发布</span>}
      <button type="button" className="tp-ghost" disabled={!files.enabled} onClick={files.open}>
        {files.label}
      </button>
      {retry && (
        <>
          <button type="button" className="tp-ghost" disabled={busy} onClick={retry}>
            重试访谈
          </button>
          <button
            type="button"
            className="tp-ghost"
            disabled={busy}
            onClick={() => step.open("quick")}
          >
            改用手填
          </button>
        </>
      )}
      {!retry && (
        <button type="button" className="tp-ghost" onClick={() => step.open("photos")}>
          选照片
        </button>
      )}
      {thread.entries.length > 0 && (
        <button type="button" className="tp-ghost" disabled={busy} onClick={thread.reset}>
          重新聊
        </button>
      )}
    </div>
  );
}

function messages({ thread, mine, items }: Interview): Item[] {
  return thread.entries.length === 0 && thread.busy
    ? [
        {
          id: -1,
          from: "ai",
          node: <Say text={`嗨，${mine.name}。我先看看你填的东西，马上问你第一个问题。`} />,
        },
      ]
    : items;
}

function suggestedReplies({ spoken, thread }: Interview) {
  return spoken === 0 &&
    !thread.busy &&
    thread.entries.length > 0 &&
    !thread.entries.some(
      (entry) => entry.kind === "profile-ui" || entry.kind === "choice" || entry.kind === "upload",
    )
    ? STARTERS
    : undefined;
}

function publishButton({ spoken, publisher, publish, hasPublished, draft, busy }: Interview) {
  return (
    spoken >= 3 &&
    !publisher.missingIntro &&
    !draft.view?.pending.length && (
      <div className="pp-quick-publish">
        <PublicPageConsent publisher={publisher} />
        <motion.button
          type="button"
          disabled={publisher.busy || busy}
          className="tp-primary tp-publish"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          onClick={() => void publish()}
        >
          {hasPublished ? "已发布 · 更新我的画像" : "看过了，发布我的画像"}
        </motion.button>
      </div>
    )
  );
}

function interviewThread(interview: Interview, review: InterviewFiles) {
  const { spoken, busy, thread } = interview;
  if (!thread.conversationId)
    return thread.historyFailed ? (
      <p className="iv-alert" role="alert">
        无法核对这段访谈的归属，暂不显示旧记录。
        <button type="button" onClick={thread.retryHistory}>
          重新核对
        </button>
        <button type="button" onClick={thread.reset}>
          重新聊
        </button>
      </p>
    ) : (
      <p className="iv-alert" role="status">
        正在核对访谈记录…
      </p>
    );
  return (
    <Thread
      title="聊出我的画像"
      top={interviewStatus(interview, review)}
      items={messages(interview)}
      placeholder={spoken > 0 ? "想改哪里，直接说" : "随便说说，不用组织语言"}
      busy={busy}
      onSend={(text, files, restoreText) => {
        if (files.length) void review.send(text, files, restoreText);
        else if (text.trim()) void thread.send(hideContacts(text));
      }}
      phrases={suggestedReplies(interview)}
      extra={publishButton(interview)}
    />
  );
}

function sharePreview({ share, mine, setShare, setViewing, router, event }: Interview) {
  return (
    <AnimatePresence>
      {share && (
        <Published
          {...{ event }}
          data={mine}
          publicProfile={share.public_profile}
          onClose={() => setShare(null)}
          onView={() => setViewing(true)}
          onFind={() =>
            router.push(
              event
                ? eventPhase(event) === "ended"
                  ? "/discover?event=" + event.id + "&via=history"
                  : "/find?event=" + event.id
                : "/events",
            )
          }
        />
      )}
    </AnimatePresence>
  );
}

function profileOverlay(interview: Interview) {
  const { viewing, mine, account, share, setViewing } = interview;
  if (!viewing) return null;
  const close = () => setViewing(false);
  if (share) return <ProfileOverlay name={mine.name} handle={account.handle} onClose={close} />;
  return (
    <PaperDialog label="预览与发布" className="iv-preview" onClose={close}>
      <header>
        <strong>预览与发布</strong>
        <button type="button" onClick={close}>
          返回编辑
        </button>
      </header>
      <div className="iv-preview-body">{preview(interview)}</div>
    </PaperDialog>
  );
}

function shellContext({ event, draft }: Interview) {
  const progress =
    draft.view?.profile_progress ?? (draft.view?.event ? undefined : draft.view?.checklist);
  const headerTitle = event
    ? (eventPhase(event) === "ended" ? "已结束 · 通用清单" : "聊出我的画像") + " · " + event.title
    : undefined;
  return { interview: { event, progress }, headerTitle };
}

function Workspace(context: InterviewContext) {
  const interview = useInterview(context);
  const materials = useInterviewFiles(interview);
  const { thread, busy, mine, setViewing } = interview;
  return (
    <InterviewEvidence
      page={interview.step.page}
      profile={interview.draft.view?.profile}
      eventId={interview.eventId}
    >
      <InterviewUploadContext.Provider value={materials.card}>
        <AgentView thread={{ ...thread, busy }}>
          <Shell
            {...shellContext(interview)}
            current="chat"
            userName={mine.name}
            onProfile={() => setViewing(true)}
            panelTitle="我的画像"
            panel={preview(interview)}
          >
            <InterviewStudio interview={interview}>
              {interviewThread(interview, materials)}
            </InterviewStudio>
          </Shell>
          {sharePreview(interview)}
          {profileOverlay(interview)}
        </AgentView>
        {materials.pending && (
          <InterviewPicker
            eventId={interview.eventId}
            pending={materials.pending}
            close={materials.close}
            saved={materials.saved}
          />
        )}
      </InterviewUploadContext.Provider>
    </InterviewEvidence>
  );
}

function UnavailableInterview({ userId }: { userId: string }) {
  useInterviewReturn(userId, undefined);
  return (
    <div className="paper-state" role="alert">
      暂时无法进入这场活动的访谈，请核对活动和报名状态。
      <a href="/events">查看我的活动</a>
      <a href="/chat">制作通用画像</a>
    </div>
  );
}

function InterviewPage() {
  const { session, reload } = useSession();
  const params = useSearchParams();
  if (session.state === "loading")
    return (
      <div className="paper-state" role="status">
        正在核对登录状态…
      </div>
    );
  if (session.state === "anonymous")
    return (
      <div className="paper-state">
        登录后，可以继续制作你的画像。
        <button type="button" onClick={() => goLogin()}>
          登录后继续
        </button>
      </div>
    );
  if (session.state === "error")
    return (
      <div className="paper-state" role="alert">
        {session.message}{" "}
        <button type="button" onClick={() => void reload()}>
          重新加载
        </button>
      </div>
    );
  const event = interviewEvent(session.events, new URLSearchParams(params.toString()));
  if (params.has("event") && !event) return <UnavailableInterview userId={session.account.id} />;
  return (
    <Workspace key={session.account.id + ":" + event?.id} account={session.account} event={event} />
  );
}

export function ProfileChat() {
  return (
    <Suspense fallback={<div className="paper-state">正在加载画像…</div>}>
      <InterviewPage />
    </Suspense>
  );
}
