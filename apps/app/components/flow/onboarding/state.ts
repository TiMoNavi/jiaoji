import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  contactProblem,
  hasContact,
  materialList,
  noContacts,
  noContactQrFiles,
  noMaterials,
  type ContactQrFiles,
} from "../intro-forms";
import { loadSavedIntro } from "@jiaoji/web-kit/components/flow/store";
import type { MemberState, PublicEvent } from "@jiaoji/schema";
import { api } from "@jiaoji/api-client";
import { currentEvent, useSession } from "@jiaoji/web-kit/lib/session";

import { screensFor } from "./screens";

type Pending = {
  policy_versions: { terms: string; privacy: string; match: string };
  return_to: string;
};
type OnboardingData = {
  name: string;
  role: string;
  skills: string[];
  interests: string[];
  material: string;
};

function useIntroduction() {
  const [roles, setRoles] = useState<string[]>([]);
  const [skills, setSkills] = useState<string[]>([]);
  const [interests, setInterests] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [materials, setMaterials] = useState(noMaterials);
  const [contacts, setContacts] = useState(noContacts);
  const [contactQrFiles, setContactQrFiles] = useState<ContactQrFiles>(noContactQrFiles);
  const hasAnyContact =
    hasContact(contacts) || Boolean(contactQrFiles.wechat || contactQrFiles.social);
  // 联系方式是必填的（建议微信），不想留要二次确认；确认过一次就不再弹
  const [askNoContact, setAskNoContact] = useState(false);
  const [noContactOk, setNoContactOk] = useState(false);
  return {
    roles,
    setRoles,
    skills,
    setSkills,
    interests,
    setInterests,
    name,
    setName,
    materials,
    setMaterials,
    contacts,
    setContacts,
    contactQrFiles,
    setContactQrFiles,
    hasAnyContact,
    askNoContact,
    setAskNoContact,
    noContactOk,
    setNoContactOk,
  };
}

function useRegistration(leaving: boolean) {
  // 第一次登录、还没注册的人：身份服务留着一份待注册状态（任务 11 的 /auth/registration）
  const [pending, setPending] = useState<Pending | null>(null);
  const [agreed, setAgreed] = useState({ privacy: false, terms: false });
  const [busy, setBusy] = useState(false);
  const [finishing, setFinishing] = useState("");
  const [finished, setFinished] = useState(false);
  const locked = busy || !!finishing || finished || leaving;
  return {
    pending,
    setPending,
    agreed,
    setAgreed,
    busy,
    setBusy,
    finishing,
    setFinishing,
    finished,
    setFinished,
    locked,
  };
}

function useInvitation() {
  // 链接里带的邀请码（/start?code=XXXX）：注册时已经凭码入场的，或已登录用户从活动页过来的
  const [invite, setInvite] = useState<PublicEvent | null>(null);
  const [joinState, setJoinState] = useState<MemberState | null>(null);
  const [inviteLoaded, setInviteLoaded] = useState(false);
  const [onboardingComplete, setOnboardingComplete] = useState(false);
  const [notice, setNotice] = useState("");
  const [joining, setJoining] = useState(false);
  const [codeText, setCodeText] = useState("");
  // 要不要问邀请码，进场页第一次拿到登录状态时定下来，之后不再变（否则步骤编号会跳）
  const [askInvite, setAskInvite] = useState<boolean | null>(null);
  const [onboardingLoaded, setOnboardingLoaded] = useState(false);
  return {
    invite,
    setInvite,
    joinState,
    setJoinState,
    inviteLoaded,
    setInviteLoaded,
    onboardingComplete,
    setOnboardingComplete,
    notice,
    setNotice,
    joining,
    setJoining,
    codeText,
    setCodeText,
    askInvite,
    setAskInvite,
    onboardingLoaded,
    setOnboardingLoaded,
  };
}

function useDraft() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const answers = useIntroduction();
  const { session } = useSession();
  const registration = useRegistration(leaving);
  const invitation = useInvitation();
  return {
    router,
    step,
    setStep,
    leaving,
    setLeaving,
    ...answers,
    session,
    ...registration,
    ...invitation,
  };
}

type Draft = ReturnType<typeof useDraft>;

function useInvitationDetails(draft: Draft) {
  const {
    router,
    session,
    setPending,
    setInviteLoaded,
    setInvite,
    setJoinState,
    setNotice,
    setName,
  } = draft;
  useEffect(() => router.prefetch("/chat"), [router]);

  useEffect(() => {
    if (session.state !== "anonymous") return;
    api<Pending>("/auth/registration")
      .then(setPending)
      .catch(() => setPending(null));
  }, [session.state]);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("code")?.trim().toUpperCase();
    if (!code) {
      setInviteLoaded(true);
      return;
    }
    api<PublicEvent>(`/invites/${encodeURIComponent(code)}`)
      .then((event) => {
        setInvite(event);
        setJoinState(event.viewer?.state ?? null);
      })
      .catch(() => setNotice("链接里的邀请码不可用了，可以先介绍自己，之后在活动页加入"))
      .finally(() => setInviteLoaded(true));
  }, [session.state]);

  // 注册时填过昵称，这里直接带上
  useEffect(() => {
    if (session.state === "signed-in") setName((value) => value || session.account.display_name);
  }, [session]);
}

function restoreIntroduction(draft: Draft, saved: OnboardingData) {
  const { setName, setRoles, setSkills, setInterests, setMaterials } = draft;
  setName(saved.name);
  setRoles(saved.role.split(" / ").filter(Boolean));
  setSkills(saved.skills);
  setInterests(saved.interests);
  setMaterials((current) => ({ ...current, other: saved.material }));
}

function useSavedIntroduction(draft: Draft) {
  const { session, router, setOnboardingLoaded, setOnboardingComplete } = draft;
  useEffect(() => {
    if (session.state !== "signed-in") {
      if (session.state !== "loading") setOnboardingLoaded(true);
      return;
    }
    let live = true;
    api<{ profile: OnboardingData | null; updated_at: string | null }>("/me/onboarding")
      .then(async ({ profile }) => {
        if (!live) return;
        const params = new URLSearchParams(window.location.search);
        const saved = profile ?? loadSavedIntro();
        if (!profile && saved) await api("/me/onboarding", "PUT", saved).catch(() => {});
        if (!live) return;
        setOnboardingComplete(Boolean(saved));
        if (params.get("edit") === "1" && saved) {
          restoreIntroduction(draft, saved);
        } else if (saved && !params.has("code") && params.get("edit") !== "1") {
          router.replace("/chat");
        }
      })
      .catch(() => {})
      .finally(() => {
        if (live) setOnboardingLoaded(true);
      });
    return () => {
      live = false;
    };
  }, [session, router]);
}

function useInviteChoice({ askInvite, setAskInvite, session }: Draft) {
  useEffect(() => {
    if (askInvite !== null || session.state === "loading") return;
    const params = new URLSearchParams(window.location.search);
    const hasCodeInLink = !!params.get("code");
    const editing = params.get("edit") === "1";
    setAskInvite(
      !hasCodeInLink &&
        !editing &&
        !(session.state === "signed-in" && currentEvent(session.events)),
    );
  }, [session, askInvite]);
}

function useSteps(draft: Draft) {
  const { session, pending, onboardingComplete, askInvite, step, invite, joinState } = draft;
  const signedIn = session.state === "signed-in";
  const registering = session.state === "anonymous" && !!pending;
  // 未登录、也没有待注册：第一屏只给“登录后开始”
  const needLogin = session.state === "anonymous" && !pending;
  const hasInviteCode =
    typeof window !== "undefined" &&
    Boolean(new URLSearchParams(window.location.search).get("code"));
  const flow = screensFor(registering, onboardingComplete && hasInviteCode, askInvite);
  const key = flow[Math.min(step, flow.length - 1)];
  const lastStep = flow.length - 1;
  const joinedEvent = signedIn ? currentEvent(session.events) : null;
  const eventTitle = invite?.info.title ?? joinedEvent?.title ?? null;
  useInviteChoice(draft);

  const mustJoin =
    signedIn &&
    !!invite &&
    (joinState === null || joinState === "left") &&
    invite.viewer?.role !== "organizer";
  return {
    signedIn,
    registering,
    needLogin,
    hasInviteCode,
    flow,
    key,
    lastStep,
    eventTitle,
    mustJoin,
  };
}

type CurrentStep = Draft & ReturnType<typeof useSteps>;

function readyForNext(current: CurrentStep) {
  const {
    key,
    session,
    askInvite,
    joining,
    onboardingLoaded,
    hasInviteCode,
    inviteLoaded,
    roles,
    skills,
    interests,
    name,
    contacts,
    agreed,
    busy,
  } = current;
  return {
    welcome:
      session.state !== "loading" &&
      askInvite !== null &&
      !joining &&
      (session.state !== "signed-in" || onboardingLoaded) &&
      (!hasInviteCode || inviteLoaded),
    invite: !joining,
    roles: roles.length > 0,
    skills: skills.length > 0,
    interests: interests.length > 0,
    name: !!name.trim(),
    materials: true,
    contacts: !contactProblem(contacts),
    agree: agreed.privacy && agreed.terms && !busy,
  }[key];
}

function nextLabel(current: CurrentStep) {
  const {
    key,
    joining,
    codeText,
    needLogin,
    mustJoin,
    materials,
    busy,
    invite,
    step,
    lastStep,
    hasAnyContact,
  } = current;
  if (key === "invite") {
    if (joining) return "正在查看…";
    return codeText.trim() ? "确定" : "没有邀请码，先跳过";
  }
  if (key === "welcome") {
    if (needLogin) return "登录后开始";
    if (mustJoin) return joining ? "正在加入…" : "加入活动，开始";
    return "开始";
  }
  if (key === "materials" && !materialList(materials).length) return "先跳过";
  if (key === "agree") {
    if (busy) return "正在注册…";
    return invite && !invite.full ? "完成注册，加入活动" : "完成注册，去和 AI 聊聊";
  }
  if (step === lastStep) return hasAnyContact ? "好了，去和 AI 聊聊" : "暂不留联系方式";
  return key === "contacts" && !hasAnyContact ? "暂不留联系方式" : "下一步";
}

export function useOnboarding() {
  const draft = useDraft();
  useInvitationDetails(draft);
  useSavedIntroduction(draft);
  const current = { ...draft, ...useSteps(draft) };
  return { ...current, ready: readyForNext(current), label: nextLabel(current) };
}

export type OnboardingState = ReturnType<typeof useOnboarding>;
