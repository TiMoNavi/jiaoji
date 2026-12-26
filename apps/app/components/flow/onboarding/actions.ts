import type { FormEvent } from "react";
import { prepareMaterials } from "@jiaoji/web-kit/lib/materials";
import { contactProblem, saveContacts, saveContactQrFiles } from "../intro-forms";
import { hideContacts, saveIntro } from "@jiaoji/web-kit/components/flow/store";
import type { MemberState, PublicEvent } from "@jiaoji/schema";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { goLogin } from "@jiaoji/web-kit/lib/session";
import type { OnboardingState } from "./state";

type Registered = { invite?: { state: MemberState } | { error: { message: string } } };

function enterChat({ setLeaving, router }: OnboardingState) {
  setLeaving(true);
  window.setTimeout(() => router.push("/chat"), 900);
}

/** 加入活动只能由本人点（这里就是那一下） */
async function join(current: OnboardingState, target: PublicEvent | null = current.invite) {
  const { setJoining, setNotice, setJoinState, onboardingComplete, setStep } = current;
  if (!target) return;
  setJoining(true);
  setNotice("");
  try {
    const { state } = await api<{ state: MemberState }>(`/invites/${target.code}/join`, "POST");
    setJoinState(state);
    if (state === "pending") setNotice("申请已提交，主办方通过后就能看到全场。先介绍一下自己吧。");
    if (onboardingComplete) enterChat(current);
    else setStep((value) => value + 1);
  } catch (error) {
    setNotice(errorText(error));
  } finally {
    setJoining(false);
  }
}

/** 第一次来的人在最后一屏点“完成”时注册；带着邀请码的同时入场（这一下是本人点的） */
async function register({
  pending,
  setBusy,
  setNotice,
  name,
  invite,
}: OnboardingState): Promise<boolean> {
  if (!pending) return false;
  setBusy(true);
  setNotice("");
  try {
    const done = await api<Registered>("/auth/register", "POST", {
      display_name: name.trim(),
      privacy_version: pending.policy_versions.privacy,
      terms_version: pending.policy_versions.terms,
      ...(invite && !invite.full ? { invite_code: invite.code } : {}),
    });
    if (done.invite && "error" in done.invite)
      setNotice(`注册好了，不过没能加入活动：${done.invite.error.message}`);
    return true;
  } catch (error) {
    if (error instanceof ApiFailure && error.code === "unauthorized") {
      setNotice("登录已经过期了，重新登录一下就能接着填");
      window.setTimeout(() => goLogin(`/start${window.location.search}`), 1600);
    } else setNotice(errorText(error));
    return false;
  } finally {
    setBusy(false);
  }
}

/** 邀请码这一步：留空就跳过；有码先查是哪场活动，已登录的人点这一下就是本人加入 */
async function checkCode(current: OnboardingState) {
  const { codeText, setStep, setJoining, setNotice, setInvite, setJoinState, signedIn } = current;
  const code = codeText.trim().toUpperCase();
  if (!code) return setStep((value) => value + 1);
  setJoining(true);
  setNotice("");
  try {
    const event = await api<PublicEvent>(`/invites/${encodeURIComponent(code)}`);
    setInvite(event);
    setJoinState(event.viewer?.state ?? null);
    const already =
      event.viewer?.role === "organizer" ||
      event.viewer?.state === "active" ||
      event.viewer?.state === "pending";
    if (signedIn && !already && !event.full) return void (await join(current, event));
    if (event.full && !already) setNotice("这场活动名额满了，先介绍自己，之后可以联系主办方");
    setStep((value) => value + 1);
  } catch {
    setNotice("没找到这个邀请码，看看有没有输错");
  } finally {
    setJoining(false);
  }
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
  const contactProblems = await saveContacts(contacts).catch(() => ["没存上"]);
  const qrProblems = await saveContactQrFiles(contactQrFiles).catch(() => ["没存上"]);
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

function checkContacts(current: OnboardingState, confirmedNoContact: boolean) {
  const { contacts, hasAnyContact, noContactOk, setNotice, setAskNoContact } = current;
  const problem = contactProblem(contacts);
  if (problem) {
    setNotice(problem);
    return false;
  }
  if (!hasAnyContact && !noContactOk && !confirmedNoContact) {
    setAskNoContact(true);
    return false;
  }
  return true;
}

export function nextStep(current: OnboardingState) {
  return async function next(event?: FormEvent, confirmedNoContact = false) {
    const {
      finished,
      leaving,
      locked,
      setNotice,
      key,
      needLogin,
      onboardingComplete,
      hasInviteCode,
      mustJoin,
      step,
      lastStep,
      setStep,
      registering,
    } = current;
    event?.preventDefault();
    if (finished && !leaving) return enterChat(current);
    if (locked) return;
    setNotice("");
    if (key === "welcome" && needLogin) return goLogin(`/start${window.location.search}`);
    if (key === "welcome" && onboardingComplete && hasInviteCode) {
      if (mustJoin) return void join(current);
      return enterChat(current);
    }
    if (key === "welcome" && mustJoin) return void join(current);
    if (key === "invite") return void checkCode(current);
    if (key === "contacts" && !checkContacts(current, confirmedNoContact)) return;
    if (step < lastStep) return setStep(step + 1);
    if (registering && !(await register(current))) return;
    void finish(current);
  };
}
