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
import { api } from "@jiaoji/api-client";
import { useSession } from "@jiaoji/web-kit/lib/session";

import { PROFILE_STEPS } from "./screens";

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
  };
}

function useDraft() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [finishing, setFinishing] = useState("");
  const [finished, setFinished] = useState(false);
  const [notice, setNotice] = useState("");
  const [onboardingLoaded, setOnboardingLoaded] = useState(false);
  const answers = useIntroduction();
  const { session } = useSession();
  const locked = !!finishing || finished || leaving;
  return {
    router,
    step,
    setStep,
    leaving,
    setLeaving,
    ...answers,
    session,
    locked,
    finishing,
    setFinishing,
    finished,
    setFinished,
    notice,
    setNotice,
    onboardingLoaded,
    setOnboardingLoaded,
  };
}

type Draft = ReturnType<typeof useDraft>;

function restoreIntroduction(draft: Draft, saved: OnboardingData) {
  const { setName, setRoles, setSkills, setInterests, setMaterials } = draft;
  setName(saved.name);
  setRoles(saved.role.split(" / ").filter(Boolean));
  setSkills(saved.skills);
  setInterests(saved.interests);
  setMaterials((current) => ({ ...current, other: saved.material }));
}

function useSavedIntroduction(draft: Draft) {
  const { session, router, setOnboardingLoaded, setName, setNotice } = draft;
  useEffect(() => {
    if (session.state !== "signed-in") return;
    let live = true;
    setName((value) => value || session.account.display_name);
    api<{ profile: OnboardingData | null; updated_at: string | null }>("/me/onboarding")
      .then(async ({ profile }) => {
        if (!live) return;
        const editing = new URLSearchParams(window.location.search).get("edit") === "1";
        const saved = profile ?? loadSavedIntro();
        if (!profile && saved) await api("/me/onboarding", "PUT", saved);
        if (!live || !saved) return;
        if (editing) restoreIntroduction(draft, saved);
        else router.replace("/chat");
      })
      .catch(() => {
        if (live) setNotice("暂时读不到已经填写的资料，请刷新后重试。");
      })
      .finally(() => {
        if (live) setOnboardingLoaded(true);
      });
    return () => {
      live = false;
    };
  }, [session, router]);
}

function nextLabel(draft: Draft, needLogin: boolean) {
  const { materials, hasAnyContact, step } = draft;
  return {
    welcome: needLogin ? "登录后开始" : "开始",
    roles: "下一步",
    skills: "下一步",
    interests: "下一步",
    materials: materialList(materials).length ? "下一步" : "先跳过",
    contacts: hasAnyContact ? "好了，去和 AI 聊聊" : "暂不留联系方式",
  }[PROFILE_STEPS[step]!];
}

export function useOnboarding() {
  const draft = useDraft();
  useSavedIntroduction(draft);
  const { session, onboardingLoaded, roles, skills, interests, contacts } = draft;
  const key = PROFILE_STEPS[draft.step]!;
  const needLogin = session.state === "anonymous" || session.state === "error";
  const ready = {
    welcome: needLogin || (session.state === "signed-in" && onboardingLoaded),
    roles: roles.length > 0,
    skills: skills.length > 0,
    interests: interests.length > 0,
    materials: true,
    contacts: !contactProblem(contacts),
  }[key];
  return {
    ...draft,
    key,
    needLogin,
    lastStep: PROFILE_STEPS.length - 1,
    notice: session.state === "error" ? session.message : draft.notice,
    ready,
    label: nextLabel(draft, needLogin),
  };
}

export type OnboardingState = ReturnType<typeof useOnboarding>;
