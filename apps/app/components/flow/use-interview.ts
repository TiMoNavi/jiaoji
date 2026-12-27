import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAgentThread } from "@/lib/agent";
import { finishHandoff } from "@/lib/assistant-return";
import { currentEvent, goLogin, markProfileDone, useSession } from "@jiaoji/web-kit/lib/session";
import { api, errorText } from "@jiaoji/api-client";
import { prepareMaterials } from "@jiaoji/web-kit/lib/materials";
import type { Attachment } from "@jiaoji/web-kit/components/flow/composer";
import { agentItems } from "./agent-view";
import { myProfile } from "@jiaoji/feature-profile/profile-data";
import {
  hideContacts,
  loadIntro,
  sampleIntro,
  type Intro,
} from "@jiaoji/web-kit/components/flow/store";
import {
  useProfileDraft,
  useProfilePublisher,
  type PublishedDraft,
} from "@jiaoji/feature-profile/use-draft";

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

function useDraftThread() {
  const router = useRouter();
  const { session } = useSession();
  const account = session.state === "signed-in" ? session.account : null;
  const event = session.state === "signed-in" ? currentEvent(session.events) : null;
  const draft = useProfileDraft(Boolean(account));
  const publisher = useProfilePublisher(account?.id, draft.view?.published_no);
  const thread = useAgentThread("profile", account?.id ?? null, {
    onUnauthorized: () => goLogin(),
    // AI 写了画像、发了卡片、切了阶段：侧栏重新读一遍草稿
    onToolFinished: (tool) => {
      if (tool.startsWith("profile.") || tool.startsWith("ui.")) void draft.refresh();
    },
  });
  return { router, session, account, event, draft, publisher, thread };
}

function useInterviewState() {
  const base = useDraftThread();
  const { thread } = base;
  const [intro, setIntro] = useState<Intro>(sampleIntro);
  const [share, setShare] = useState<PublishedDraft | null>(null);
  const [viewing, setViewing] = useState(false);
  const [hasPublished, setHasPublished] = useState(false);
  const opened = useRef("");
  const [introReady, setIntroReady] = useState(false);
  const [introUpdatedAt, setIntroUpdatedAt] = useState<string | null>(null);
  const [progress, setProgress] = useState("");
  const busy = thread.busy || !!progress;
  const current = useRef(thread.conversationId);
  current.current = thread.conversationId;
  return {
    ...base,
    intro,
    setIntro,
    share,
    setShare,
    viewing,
    setViewing,
    hasPublished,
    setHasPublished,
    opened,
    introReady,
    setIntroReady,
    introUpdatedAt,
    setIntroUpdatedAt,
    progress,
    setProgress,
    busy,
    current,
  };
}

type InterviewState = ReturnType<typeof useInterviewState>;

function useIntro({ account, setIntro, setIntroUpdatedAt, setIntroReady }: InterviewState) {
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
}

function usePublication({ draft, account, setHasPublished }: InterviewState) {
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
}

function lastHandoff(marker: string) {
  let handedOff = "";
  try {
    handedOff = localStorage.getItem(marker) ?? "";
  } catch {
    // 无痕模式下仍在本次页面交接，不持久化标记。
  }
  return handedOff;
}

function rememberHandoff(marker: string, revision: string) {
  try {
    localStorage.setItem(marker, revision);
  } catch {
    // 无痕模式不影响对话。
  }
}

// 将服务端保存的进场资料交接给现有画像对话，避免再次采集同一内容。
function useIntroHandoff(state: InterviewState) {
  const { thread, intro, event, session, account, introReady, introUpdatedAt, opened } = state;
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
    const handedOff = lastHandoff(marker);
    const key = `${thread.conversationId}:${revision}`;
    if (opened.current === key || handedOff === revision) return;
    opened.current = key;
    const firstTurn = thread.entries.length === 0;
    void thread.send(opening(intro, event?.title ?? null), { silent: firstTurn }).then(() => {
      rememberHandoff(marker, revision);
    });
  }, [thread, intro, event, session.state, account, introReady, introUpdatedAt]);
}

function usePrivateCard({ draft, intro, account }: InterviewState) {
  // 仅用于本人预览。对外分享另取本次发布时返回的访客版。
  const facts = draft.view?.profile.facts;
  return useMemo(() => {
    const base = myProfile({ ...intro, name: account?.display_name ?? intro.name }, {});
    if (!facts) return base;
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
    return {
      ...base,
      role: headline ?? base.role,
      tags: tagged.length ? tagged : base.tags,
      offers: offers.length ? offers : undefined,
      // Profile service reads this from the same user_avatars row edited in /me.
      // When no photo has been uploaded, use the profile template's own fallback
      // asset instead of requesting a missing /api/avatars/:handle resource.
      avatar: draft.view?.profile.owner.avatar?.src ?? "/avatars/default-square.png",
    };
  }, [intro, account, facts, draft.view?.profile.owner.avatar?.src]);
}

/** 输入框里带了附件：文件直传、链接提交，等服务端读完，再把一句话交给 AI（它自己用 material.* 去读） */
function sendMaterials({ busy, thread, current, setProgress }: InterviewState) {
  return async (text: string, files: Attachment[]) => {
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
}

function publication({
  account,
  draft,
  publisher,
  thread,
  setHasPublished,
  setShare,
}: InterviewState) {
  const published = (next: PublishedDraft) => {
    draft.apply(next);
    window.dispatchEvent(new Event("jiaoji-avatar"));
    setHasPublished(true);
    if (account) markProfileDone(account.id);
    if (!finishHandoff(account?.id)) setShare(next);
  };
  const publish = async () => {
    if (draft.view) {
      // 画像服务开着：发布的是画布上这份（冻结的版本，别人按权限看到）
      try {
        published(await publisher.publish());
      } catch (failure) {
        thread.notice(errorText(failure));
      }
      return;
    }
    thread.notice("请先加载画像草稿");
  };
  return { published, publish };
}

export function useInterview() {
  const state = useInterviewState();
  const { thread, draft } = state;
  useIntro(state);
  usePublication(state);
  useIntroHandoff(state);
  const spoken = thread.entries.filter((entry) => entry.kind === "me").length;
  const mine = usePrivateCard(state);
  const items = useMemo(
    () => agentItems(thread.entries, undefined, undefined, { apply: draft.apply }),
    [thread.entries, draft.apply],
  );
  return {
    ...state,
    spoken,
    mine,
    items,
    sendWithMaterials: sendMaterials(state),
    ...publication(state),
  };
}

export type Interview = ReturnType<typeof useInterview>;
