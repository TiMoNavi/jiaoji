import type { FormEvent } from "react";
import { prepareMaterials } from "@jiaoji/web-kit/lib/materials";
import { contactProblem, saveContacts, saveContactQrFiles } from "../intro-forms";
import { hideContacts, saveIntro } from "@jiaoji/web-kit/components/flow/store";
import { api, errorText } from "@jiaoji/api-client";
import { goLogin } from "@jiaoji/web-kit/lib/session";
import type { OnboardingState } from "./state";

function enterChat({ setLeaving, router }: OnboardingState) {
  setLeaving(true);
  window.setTimeout(() => router.push("/chat"), 900);
}

function materialEntries({ materials }: OnboardingState) {
  const urls = [...materials.repos, materials.repoDraft, materials.link]
    .map((url) => url.trim())
    .filter(Boolean)
    .map((url) => (/^https?:\/\//i.test(url) ? url : `https://${url}`));
  return [
    ...(materials.resumeFile
      ? [{ name: materials.resumeFile.name, file: materials.resumeFile }]
      : []),
    ...Array.from(new Set(urls), (name) => ({ name })),
  ];
}

function introduction(
  { name, roles, skills, interests, materials }: OnboardingState,
  ready: { name: string }[],
) {
  return {
    name: name.trim() || "新朋友",
    role: roles.join(" / ") || "参与者",
    skills,
    interests,
    material: [...ready.map((item) => item.name), materials.other.trim()]
      .filter(Boolean)
      .map(hideContacts)
      .join("、"),
  };
}

function saveWarning(problems: string[], contactProblems: string[], qrProblems: string[]) {
  return [
    problems.length ? `${problems.join("；")}。进入对话后可以再试。` : "",
    contactProblems.length
      ? `联系方式没存上（${contactProblems[0]}），进去之后可以在联系方式面板里再填。`
      : "",
    qrProblems.length ? `二维码没存上（${qrProblems[0]}），进去之后可以在联系方式面板里再传。` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

async function finish(current: OnboardingState) {
  const { setFinishing, contacts, contactQrFiles, setNotice, setFinished } = current;
  setFinishing("正在保存…");
  const entries = materialEntries(current);
  const { ready, problems } = await prepareMaterials(entries, setFinishing);
  setFinishing("正在保存…");
  // 联系方式直接存到本人的联系方式面板，不经过 AI。
  const viewer = current.session.state === "signed-in" ? current.session.account.id : "";
  const contactProblems = await saveContacts(contacts, viewer).catch(() => ["没存上"]);
  const qrProblems = await saveContactQrFiles(contactQrFiles, viewer).catch(() => ["没存上"]);
  const intro = introduction(current, ready);
  try {
    await api("/me/onboarding", "PUT", intro);
  } catch (error) {
    setFinishing("");
    setNotice(`资料没能保存到账号里（${errorText(error)}），请检查网络后重试。`);
    return;
  }
  saveIntro(intro);
  setFinishing("");
  if (problems.length || contactProblems.length || qrProblems.length) {
    setNotice(saveWarning(problems, contactProblems, qrProblems));
    setFinished(true);
  } else enterChat(current);
}

export function nextStep(current: OnboardingState) {
  return function next(event?: FormEvent) {
    const { finished, leaving, locked, ready, setNotice, key, needLogin, step, lastStep, setStep } =
      current;
    event?.preventDefault();
    if (finished && !leaving) return enterChat(current);
    if (locked || !ready) return;
    setNotice("");
    if (key === "welcome" && needLogin) return goLogin();
    if (key === "contacts") {
      const problem = contactProblem(current.contacts);
      if (problem) return setNotice(problem);
    }
    if (step < lastStep) return setStep(step + 1);
    void finish(current);
  };
}
