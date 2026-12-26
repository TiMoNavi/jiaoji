"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useAgentThread } from "@/lib/agent";
import { currentEvent, goLogin, markProfileDone, useSession } from "@jiaoji/web-kit/lib/session";
import { api, errorText } from "@jiaoji/api-client";
import { prepareMaterials } from "@jiaoji/web-kit/lib/materials";
import type { Attachment } from "@jiaoji/web-kit/components/flow/composer";
import { AgentView, agentItems } from "./agent-view";
import { myProfile } from "@jiaoji/feature-profile/profile-data";
import { ProfileOverlay } from "@jiaoji/web-kit/components/flow/profile-overlay";
import { Published } from "@jiaoji/feature-profile/published";
import { Shell } from "@jiaoji/web-kit/components/flow/shell";
import {
  hideContacts,
  loadIntro,
  sampleIntro,
  type Intro,
} from "@jiaoji/web-kit/components/flow/store";
import { Say, Thread } from "./thread";
import { ProfilePanel } from "@jiaoji/feature-profile/panel";
import { useProfileDraft } from "@jiaoji/feature-profile/use-draft";
import type { DraftView } from "@jiaoji/feature-profile/use-draft";

/** 让 AI 先开口：把进场时填的东西和要参加的活动告诉它（联系方式已经被换成占位符，服务端还会再换一遍） */
function opening(intro: Intro, event: string | null) {
  const list = (label: string, words: string[]) =>
    words.length ? `${label}：${words.join("、")}。` : "";
  return [
    `我是${intro.name}。`,
    event ? `我要参加的活动是「${event}」。` : "",
    `身份：${intro.role}。`,
    list("擅长", intro.skills),
    list("工作之外喜欢", intro.interests),
    intro.material ? `我给的资料：${hideContacts(intro.material)}。` : "",
    "这些是我已经填写过的信息，请视为已回答，不要重复询问。请从尚未覆盖的经历开始帮我聊出画像，一次只问一个问题。",
  ].join("");
}

const STARTERS = [
  "做了个帮室友分摊账单的小工具",
  "组织过一场两百人的校园活动",
  "把公司的报表从两小时缩到五分钟",
  "写过一篇很多人收藏的教程",
];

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
  const [hasPublished, setHasPublished] = useState(false);
  const opened = useRef("");
  const [introReady, setIntroReady] = useState(false);
  const [introUpdatedAt, setIntroUpdatedAt] = useState<string | null>(null);
  const [progress, setProgress] = useState("");
  const busy = thread.busy || !!progress;
  const current = useRef(thread.conversationId);
  current.current = thread.conversationId;

  useEffect(() => {
    setIntro(loadIntro());
    if (!account) {
      setIntroReady(true);
      return;
    }
    let live = true;
    api<{ profile: Intro | null; updated_at: string | null }>("/me/onboarding")
      .then(({ profile, updated_at }) => {
        if (!live || !profile) return;
        setIntro(profile);
        setIntroUpdatedAt(updated_at);
      })
      .catch(() => {})
      .finally(() => {
        if (live) setIntroReady(true);
      });
    return () => {
      live = false;
    };
  }, [account]);
  useEffect(() => {
    window.addEventListener("jiaoji-avatar", draft.refresh);
    return () => window.removeEventListener("jiaoji-avatar", draft.refresh);
  }, [draft.refresh]);
  useEffect(() => {
    if (!account) return;
    api<{ profile_published_at: string | null }>("/me").then(
      (home) => setHasPublished(home.profile_published_at !== null),
      () => {},
    );
  }, [account]);
  useEffect(() => {
    if (draft.view?.published_no) setHasPublished(true);
  }, [draft.view?.published_no]);

  // 将服务端保存的进场资料交接给现有画像对话，避免再次采集同一内容。
  useEffect(() => {
    if (
      !thread.conversationId ||
      !introReady ||
      thread.busy ||
      session.state !== "signed-in" ||
      !account
    )
      return;
    const revision = introUpdatedAt ?? "local";
    const marker = `jiaoji-onboarding-handoff:${account.id}:${thread.conversationId}`;
    let handedOff = "";
    try {
      handedOff = localStorage.getItem(marker) ?? "";
    } catch {
      // 无痕模式下仍在本次页面交接，不持久化标记。
    }
    const key = `${thread.conversationId}:${revision}`;
    if (opened.current === key || handedOff === revision) return;
    opened.current = key;
    const firstTurn = thread.entries.length === 0;
    void thread.send(opening(intro, event?.title ?? null), { silent: firstTurn }).then(() => {
      try {
        localStorage.setItem(marker, revision);
      } catch {
        // 无痕模式不影响对话。
      }
    });
  }, [thread, intro, event, session.state, account, introReady, introUpdatedAt]);

  const spoken = thread.entries.filter((entry) => entry.kind === "me").length;
  // 分享卡上的一句话定位：画像服务开着就取草稿里确认过的封面，没有就用进场时填的身份
  const facts = draft.view?.profile.facts;
  const mine = useMemo(() => {
    const base = myProfile({ ...intro, name: account?.display_name ?? intro.name }, {});
    if (!facts) return base;
    // 画像服务开着：分享卡上的话都取草稿里确认过的内容，没有的才用进场时填的
    const confirmed = facts.filter((fact) => fact.status === "confirmed");
    const text = (value: unknown) =>
      typeof value === "string" && value.trim() ? value.trim() : undefined;
    const headline = text(confirmed.find((fact) => fact.block === "cover")?.data.headline);
    const tagged = confirmed.flatMap((fact) =>
      fact.block === "about" && fact.data.kind === "tags" && Array.isArray(fact.data.tags)
        ? (fact.data.tags as string[])
        : [],
    );
    const offers = confirmed
      .filter((fact) => fact.block === "offers")
      .map((fact) => text(fact.data.title))
      .filter((title): title is string => Boolean(title));
    const seeking = text(confirmed.find((fact) => fact.block === "purpose")?.data.statement);
    return {
      ...base,
      role: headline ?? base.role,
      tags: tagged.length ? tagged : base.tags,
      offers: offers.length ? offers : undefined,
      seeking,
      // Profile service reads this from the same user_avatars row edited in /me.
      // When no photo has been uploaded, use the profile template's own fallback
      // asset instead of requesting a missing /api/avatars/:handle resource.
      avatar: draft.view?.profile.owner.avatar?.src ?? "/avatars/default-square.png",
    };
  }, [intro, account, facts, draft.view?.profile.owner.avatar?.src]);
  const items = useMemo(
    () => agentItems(thread.entries, undefined, undefined, { apply: draft.apply }),
    [thread.entries, draft.apply],
  );

  /** 输入框里带了附件：文件直传、链接提交，等服务端读完，再把一句话交给 AI（它自己用 material.* 去读） */
  const sendWithMaterials = async (text: string, files: Attachment[]) => {
    if (busy) return;
    const { ready, problems } = await prepareMaterials(files, setProgress);
    setProgress("");
    if (thread.conversationId !== current.current) return;
    if (problems.length) thread.notice(`以下资料暂时无法读取：${problems.join("；")}`);
    const names = ready.filter((r) => r.file).map((r) => hideContacts(r.name));
    const links = ready.filter((r) => !r.file).map((r) => r.name);
    const said = [
      names.length ? `我传好了：${names.join("、")}` : "",
      links.length ? `我给了链接：${links.join(" ")}` : "",
      text.trim() ? hideContacts(text.trim()) : "",
    ]
      .filter(Boolean)
      .join("。");
    if (said) void thread.send(`${said}${ready.length ? "。你看一下。" : ""}`);
  };

  const published = (next?: DraftView) => {
    if (next) draft.apply(next);
    window.dispatchEvent(new Event("jiaoji-avatar"));
    setHasPublished(true);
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
    thread.notice("请先加载画像草稿");
  };

  return (
    <AgentView thread={{ ...thread, busy }}>
      <Shell
        current="chat"
        userName={mine.name}
        onProfile={() => setViewing(true)}
        panelTitle="我的画像"
        panel={
          draft.view ? (
            <ProfilePanel view={draft.view} onPublished={published} onChange={draft.apply} />
          ) : (
            <div className="paper-state">
              {draft.failed ? (
                <button onClick={() => void draft.refresh()}>重新加载画像</button>
              ) : (
                "正在加载画像…"
              )}
            </div>
          )
        }
      >
        <Thread
          title="聊出我的画像"
          top={
            <div className="tp-host-top">
              {progress && <span role="status">{progress}</span>}
              {hasPublished && <span>主页已发布，改动后需要再次更新</span>}
              {thread.entries.length > 0 && (
                <button type="button" className="tp-ghost" disabled={busy} onClick={thread.reset}>
                  重新聊
                </button>
              )}
            </div>
          }
          items={
            thread.entries.length === 0 && thread.busy
              ? [
                  {
                    id: -1,
                    from: "ai",
                    node: (
                      <Say text={`嗨，${mine.name}。我先看看你填的东西，马上问你第一个问题。`} />
                    ),
                  },
                ]
              : items
          }
          placeholder={spoken > 0 ? "想改哪里，直接说" : "随便说说，不用组织语言"}
          busy={busy}
          onSend={(text, files) => {
            if (files.length) void sendWithMaterials(text, files);
            else if (text.trim()) void thread.send(hideContacts(text));
          }}
          phrases={
            spoken === 0 &&
            !thread.busy &&
            thread.entries.length > 0 &&
            !thread.entries.some(
              (entry) =>
                entry.kind === "profile-ui" || entry.kind === "choice" || entry.kind === "upload",
            )
              ? STARTERS
              : undefined
          }
          extra={
            spoken >= 3 && (
              <motion.button
                type="button"
                className="tp-primary tp-publish"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                onClick={() => void publish()}
              >
                {hasPublished ? "已发布 · 更新我的画像" : "看过了，发布我的画像"}
              </motion.button>
            )
          }
        />
      </Shell>

      <AnimatePresence>
        {share && (
          <Published
            data={mine}
            handle={account?.handle}
            onClose={() => setShare(false)}
            onView={() => setViewing(true)}
            onFind={() => router.push("/find")}
          />
        )}
      </AnimatePresence>
      {viewing && (
        <ProfileOverlay
          name={mine.name}
          handle={account?.handle}
          draft={!hasPublished ? draft.view?.profile : undefined}
          onClose={() => setViewing(false)}
        />
      )}
    </AgentView>
  );
}
