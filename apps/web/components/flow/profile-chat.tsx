"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useAgentThread } from "@/lib/agent";
import type { ProfileData as BlocksProfile } from "@jiaoji/schema";
import { currentEvent, goLogin, markProfileDone, useSession } from "@/lib/session";
import { api, errorText } from "@/src/modules/event/api";
import { rejectReason, STATUS_TEXT, submitLink, uploadFile, waitParsed } from "@/lib/materials";
import type { Attachment } from "./composer";
import { AgentView, agentItems } from "./agent-view";
import { myProfile, savePublished } from "./profile-data";
import { ProfileOverlay } from "./profile-overlay";
import { ProfileView } from "./profile-view";
import { Published } from "./published";
import { Shell } from "./shell";
import { hideContacts, loadIntro, sampleIntro, type Intro } from "./store";
import { Say, Thread } from "./thread";
import { ProfilePanel } from "@/src/modules/profile/panel";
import { useProfileDraft } from "@/src/modules/profile/use-draft";
import type { DraftView } from "@/src/modules/profile/use-draft";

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
 * 画像服务开着时（GET /me/profile/draft 有返回），AI 边聊边通过 profile.* 工具写草稿，
 * 右边是积木渲染的整页草稿，对话里的选项卡和确认卡由本人点选；没开时退回进场时填的身份、技能和兴趣。
 */
export function ProfileChat() {
  const router = useRouter();
  const { session } = useSession();
  const account = session.state === "signed-in" ? session.account : null;
  const event = session.state === "signed-in" ? currentEvent(session.events) : null;
  const draft = useProfileDraft(Boolean(account));
  const thread = useAgentThread("profile", account?.id ?? null, {
    onUnauthorized: () => goLogin("/chat"),
    // AI 写了画像、发了卡片、切了阶段：侧栏重新读一遍草稿
    onToolFinished: (tool) => {
      if (tool.startsWith("profile.") || tool.startsWith("ui.")) void draft.refresh();
    },
  });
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
  // 分享卡上的一句话定位：画像服务开着就取草稿里确认过的封面，没有就用进场时填的身份
  const facts = draft.view?.profile.facts;
  const mine = useMemo(() => {
    const base = myProfile({ ...intro, name: account?.display_name ?? intro.name }, {});
    if (!facts) return base;
    // 画像服务开着：分享卡上的话都取草稿里确认过的内容，没有的才用进场时填的
    const confirmed = facts.filter((fact) => fact.status === "confirmed");
    const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
    const headline = text(confirmed.find((fact) => fact.block === "cover")?.data.headline);
    const tagged = confirmed.flatMap((fact) => (fact.block === "about" && fact.data.kind === "tags" && Array.isArray(fact.data.tags) ? (fact.data.tags as string[]) : []));
    const offers = confirmed.filter((fact) => fact.block === "offers").map((fact) => text(fact.data.title)).filter((title): title is string => Boolean(title));
    const seeking = text(confirmed.find((fact) => fact.block === "purpose")?.data.statement);
    return {
      ...base,
      role: headline ?? base.role,
      tags: tagged.length ? tagged : base.tags,
      offers: offers.length ? offers : undefined,
      seeking,
      avatar: account ? `/api/avatars/${encodeURIComponent(account.handle)}` : undefined,
    };
  }, [intro, account, facts]);
  // 完整画像：发布过就看别人看到的那一版，没发布就看草稿
  const [publishedPage, setPublishedPage] = useState<BlocksProfile | null>(null);
  useEffect(() => {
    if (!viewing || !account) return;
    api<{ profile: BlocksProfile }>(`/profiles/${encodeURIComponent(account.handle)}/page`).then(
      (result) => setPublishedPage(result.profile),
      () => setPublishedPage(null),
    );
  }, [viewing, account]);
  const items = useMemo(() => agentItems(thread.entries, undefined, undefined, { apply: draft.apply }), [thread.entries, draft.apply]);

  /** 输入框里带了附件：文件直传、链接提交，等服务端读完，再把一句话交给 AI（它自己用 material.* 去读） */
  const sendWithMaterials = async (text: string, files: Attachment[]) => {
    const names: string[] = [];
    const links: string[] = [];
    const failed: string[] = [];
    const ids: string[] = [];
    thread.notice(`正在上传 ${files.length} 项资料…`);
    for (const f of files) {
      try {
        if (f.kind === "link") {
          ids.push(await submitLink(f.name));
          links.push(f.name);
        } else if (f.file) {
          const reason = rejectReason(f.file);
          if (reason) throw new Error(reason);
          ids.push(await uploadFile(f.file, () => {}));
          names.push(f.name);
        }
      } catch (failure) {
        failed.push(`${f.name}（${errorText(failure)}）`);
      }
    }
    if (ids.length) {
      const done = await waitParsed(ids, () => {}).catch(() => []);
      const bad = done.filter((m) => m.status === "failed").map((m) => m.title ?? m.url ?? "");
      if (bad.length) failed.push(...bad.map((b) => `${b}（${STATUS_TEXT.failed}）`));
    }
    if (failed.length) thread.notice(`这几项没收下：${failed.join("；")}`);
    const said = [names.length ? `我传好了：${names.join("、")}` : "", links.length ? `我给了链接：${links.join(" ")}` : "", text.trim() ? hideContacts(text.trim()) : ""].filter(Boolean).join("。");
    if (said) void thread.send(`${said}${names.length || links.length ? "。你看一下。" : ""}`);
  };

  const published = (next?: DraftView) => {
    if (next) draft.apply(next);
    savePublished(mine);
    if (account) markProfileDone(account.id);
    setShare(true);
  };
  const publish = async () => {
    if (draft.view) {
      // 画像服务开着：发布的是画布上这份（冻结的版本，别人按权限看到）
      try {
        published(await api<DraftView>("/me/profile/publish", "POST", {}));
      } catch (failure) {
        thread.notice(errorText(failure));
      }
      return;
    }
    // 画像服务没开：只存身份和标签的快照，别人才能打开主页链接
    void api("/me/profile", "PUT", { data: { role: mine.role, tags: mine.tags } }).catch(() => null);
    published();
  };

  return (
    <AgentView thread={thread}>
      <Shell current="chat" userName={mine.name} progress={Math.min(100, 30 + spoken * 14)} onProfile={() => setViewing(true)} panelTitle="我的画像" panel={draft.view ? <ProfilePanel view={draft.view} onPublished={published} onChange={draft.apply} /> : <ProfileView data={mine} meter />}>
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
            if (files.length) void sendWithMaterials(text, files);
            else if (text.trim()) void thread.send(hideContacts(text));
          }}
          phrases={spoken === 0 && !thread.busy && thread.entries.length > 0 && !thread.entries.some((entry) => entry.kind === "profile-ui" || entry.kind === "choice" || entry.kind === "upload") ? STARTERS : undefined}
          extra={
            spoken >= 3 && (
              <motion.button type="button" className="tp-primary tp-publish" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} onClick={() => void publish()}>
                看过了，发布我的画像
              </motion.button>
            )
          }
        />
      </Shell>

      <AnimatePresence>{share && <Published data={mine} handle={account?.handle} onClose={() => setShare(false)} onView={() => setViewing(true)} onFind={() => router.push("/find")} />}</AnimatePresence>
      <ProfileOverlay data={viewing ? mine : null} page={publishedPage ?? draft.view?.profile ?? null} onClose={() => setViewing(false)} />
    </AgentView>
  );
}
