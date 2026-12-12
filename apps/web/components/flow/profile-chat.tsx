"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useAgentThread } from "@/lib/agent";
import { currentEvent, goLogin, markProfileDone, useSession } from "@/lib/session";
import { api } from "@/src/modules/event/api";
import { AgentView, agentItems } from "./agent-view";
import { myProfile, savePublished } from "./profile-data";
import { ProfileOverlay } from "./profile-overlay";
import { ProfileView } from "./profile-view";
import { Published } from "./published";
import { Shell } from "./shell";
import { hideContacts, loadIntro, sampleIntro, type Intro } from "./store";
import { Say, Thread } from "./thread";

/** 让 AI 先开口：把进场时填的东西和要参加的活动告诉它（联系方式已经被换成占位符，服务端还会再换一遍） */
function opening(intro: Intro, event: string | null) {
  const list = (label: string, words: string[]) => (words.length ? `${label}：${words.join("、")}。` : "");
  return [
    `我是${intro.name}。`,
    event ? `我要参加的活动是「${event}」。` : "",
    `身份：${intro.role}。`,
    list("擅长", intro.skills),
    list("工作之外喜欢", intro.interests),
    intro.material ? `我给的资料：${hideContacts(intro.material)}。` : "",
    "请开始帮我聊出画像，一次只问我一个问题。",
  ].join("");
}

const STARTERS = ["做了个帮室友分摊账单的小工具", "组织过一场两百人的校园活动", "把公司的报表从两小时缩到五分钟", "写过一篇很多人收藏的教程"];

/**
 * 我的画像：和 AI 聊，AI 通过 LibreChat 回话。
 * 画像服务和正式的画像 Skill 还没接，所以右边先显示进场时填的身份、技能和兴趣，
 * “发布”只是记在本机；等服务做好，对话里的内容会直接写进画像。
 */
export function ProfileChat() {
  const router = useRouter();
  const { session } = useSession();
  const account = session.state === "signed-in" ? session.account : null;
  const event = session.state === "signed-in" ? currentEvent(session.events) : null;
  const thread = useAgentThread("profile", account?.id ?? null, { onUnauthorized: () => goLogin("/chat") });
  const [intro, setIntro] = useState<Intro>(sampleIntro);
  const [share, setShare] = useState(false);
  const [viewing, setViewing] = useState(false);
  const opened = useRef("");

  useEffect(() => setIntro(loadIntro()), []);

  // 第一次进来，对话还是空的：让 AI 先问第一个问题
  useEffect(() => {
    if (!thread.conversationId || thread.entries.length > 0 || opened.current === thread.conversationId || session.state === "loading") return;
    opened.current = thread.conversationId;
    void thread.send(opening(intro, event?.title ?? null), { silent: true });
  }, [thread, intro, event, session.state]);

  const spoken = thread.entries.filter((entry) => entry.kind === "me").length;
  const mine = useMemo(() => myProfile({ ...intro, name: account?.display_name ?? intro.name }, {}), [intro, account]);
  const items = useMemo(() => agentItems(thread.entries), [thread.entries]);

  const publish = () => {
    savePublished(mine);
    if (account) markProfileDone(account.id);
    // 同时存到服务器，别人才能打开主页链接看到；对话内容还不会进画像，文字可以到个人主页里改
    void api("/me/profile", "PUT", { data: { role: mine.role, tags: mine.tags } }).catch(() => null);
    setShare(true);
  };

  return (
    <AgentView thread={thread}>
      <Shell current="chat" userName={mine.name} progress={Math.min(100, 30 + spoken * 14)} onProfile={() => setViewing(true)} panelTitle="我的画像" panel={<ProfileView data={mine} meter />}>
        <Thread
          title="聊出我的画像"
          top={
            thread.entries.length > 0 && (
              <button type="button" className="tp-ghost" disabled={thread.busy} onClick={thread.reset}>
                重新聊
              </button>
            )
          }
          items={thread.entries.length === 0 && thread.busy ? [{ id: -1, from: "ai", node: <Say text={`嗨，${mine.name}。我先看看你填的东西，马上问你第一个问题。`} /> }] : items}
          placeholder={spoken > 0 ? "想改哪里，直接说" : "随便说说，不用组织语言"}
          busy={thread.busy}
          onSend={(text, files) => {
            if (files.length) thread.notice("资料上传还没接上，先把想让我知道的写在对话里吧。");
            if (text.trim()) void thread.send(hideContacts(text));
          }}
          phrases={spoken === 0 && !thread.busy && thread.entries.length > 0 ? STARTERS : undefined}
          extra={
            spoken >= 3 && (
              <motion.button type="button" className="tp-primary tp-publish" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} onClick={publish}>
                看过了，发布我的画像
              </motion.button>
            )
          }
        />
      </Shell>

      <AnimatePresence>{share && <Published data={mine} onClose={() => setShare(false)} onView={() => setViewing(true)} onFind={() => router.push("/find")} />}</AnimatePresence>
      <ProfileOverlay data={viewing ? mine : null} onClose={() => setViewing(false)} />
    </AgentView>
  );
}
