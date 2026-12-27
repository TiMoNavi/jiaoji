"use client";

import { AnimatePresence, motion } from "motion/react";
import { AgentView } from "./agent-view";
import { ProfileOverlay } from "@jiaoji/web-kit/components/flow/profile-overlay";
import { Published } from "@jiaoji/feature-profile/published";
import { Shell } from "@jiaoji/web-kit/components/flow/shell";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";
import { Say, Thread, type Item } from "./thread";
import { ProfilePanel, PublicPageConsent } from "@jiaoji/feature-profile/panel";
import { useInterview, type Interview } from "./use-interview";
import { InterviewPicker } from "./interview-picker";
import {
  useInterviewFiles,
  InterviewUploadContext,
  type InterviewFiles,
} from "./use-interview-files";

const STARTERS = [
  "做了个帮室友分摊账单的小工具",
  "组织过一场两百人的校园活动",
  "把公司的报表从两小时缩到五分钟",
  "写过一篇很多人收藏的教程",
];

function preview({ draft, publisher, published }: Interview) {
  return draft.view ? (
    <ProfilePanel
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
  { progress, hasPublished, thread, busy }: Interview,
  files: InterviewFiles,
) {
  return (
    <div className="tp-host-top">
      {progress && <span role="status">{progress}</span>}
      {hasPublished && <span>主页已发布，改动后需要再次更新</span>}
      <button type="button" className="tp-ghost" disabled={!files.enabled} onClick={files.open}>
        {files.label}
      </button>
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

function publishButton({ spoken, publisher, publish, hasPublished }: Interview) {
  return (
    spoken >= 3 && (
      <div className="pp-quick-publish">
        <PublicPageConsent publisher={publisher} />
        <motion.button
          type="button"
          disabled={publisher.busy}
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

function sharePreview({ share, mine, setShare, setViewing, router }: Interview) {
  return (
    <AnimatePresence>
      {share && (
        <Published
          data={mine}
          publicProfile={share.public_profile}
          onClose={() => setShare(null)}
          onView={() => setViewing(true)}
          onFind={() => router.push("/find")}
        />
      )}
    </AnimatePresence>
  );
}

function profileOverlay({ viewing, mine, account, hasPublished, draft, setViewing }: Interview) {
  return (
    viewing && (
      <ProfileOverlay
        name={mine.name}
        handle={account?.handle}
        draft={!hasPublished ? draft.view?.profile : undefined}
        onClose={() => setViewing(false)}
      />
    )
  );
}

/**
 * 我的画像：和 AI 聊，AI 通过 LibreChat 回话。
 * 画像服务开着时（GET /me/profile/draft 有返回），AI 边聊边通过 profile.* 工具写草稿，
 * 右边是积木渲染的整页草稿，对话里的选项卡和确认卡由本人点选；没开时退回进场时填的身份、技能和兴趣。
 */
export function ProfileChat() {
  const interview = useInterview();
  const materials = useInterviewFiles(interview);
  const { thread, busy, mine, setViewing } = interview;
  return (
    <InterviewUploadContext.Provider value={materials.card}>
      <AgentView thread={{ ...thread, busy }}>
        <Shell
          current="chat"
          userName={mine.name}
          onProfile={() => setViewing(true)}
          panelTitle="我的画像"
          panel={preview(interview)}
        >
          {interviewThread(interview, materials)}
        </Shell>
        {sharePreview(interview)}
        {profileOverlay(interview)}
      </AgentView>
      {materials.pending && (
        <InterviewPicker
          pending={materials.pending}
          close={materials.close}
          saved={materials.saved}
        />
      )}
    </InterviewUploadContext.Provider>
  );
}
