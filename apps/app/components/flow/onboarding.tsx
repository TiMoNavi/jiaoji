"use client";

import {
  useEffect,
  useState,
  type Dispatch,
  type FormEvent,
  type ReactNode,
  type SetStateAction,
} from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { IrisGradient } from "@jiaoji/web-kit/components/aui/iris-gradient";
import { TextReveal } from "@jiaoji/web-kit/components/aui/text-reveal";
import { Cloud } from "@jiaoji/web-kit/components/flow/cloud";
import { KeywordAdder } from "./keyword-adder";
import { prepareMaterials } from "@jiaoji/web-kit/lib/materials";
import {
  ContactForm,
  MaterialsForm,
  contactProblem,
  hasContact,
  materialList,
  noContacts,
  noContactQrFiles,
  noMaterials,
  saveContacts,
  saveContactQrFiles,
} from "./intro-forms";
import type { ContactQrFiles } from "./intro-forms";
import { hideContacts, loadSavedIntro, saveIntro } from "@jiaoji/web-kit/components/flow/store";
import type { MemberState, PublicEvent } from "@jiaoji/schema";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { currentEvent, goLogin, useSession } from "@jiaoji/web-kit/lib/session";
import { Danmaku, RisingWords, WordSphere } from "./word-fields";

const ROLES = [
  "前端开发",
  "后端开发",
  "产品经理",
  "产品设计",
  "AI 工程师",
  "全栈开发",
  "在校学生",
  "研究员",
  "运营",
  "创业者",
  "硬件工程师",
  "数据分析",
  "插画师",
  "视频创作",
  "投资人",
  "市场",
  "游戏开发",
  "老师",
];
const SKILLS = [
  "React",
  "Python",
  "大模型应用",
  "界面设计",
  "用户访谈",
  "原型设计",
  "写作",
  "数据分析",
  "路演表达",
  "硬件",
  "3D",
  "视频剪辑",
  "增长",
  "后端架构",
  "插画",
  "项目管理",
  "小程序",
  "音乐",
  "摄影",
  "社群运营",
  "算法",
  "品牌",
];
const INTERESTS = [
  "徒步",
  "播客",
  "独立游戏",
  "咖啡",
  "露营",
  "胶片摄影",
  "科幻小说",
  "做饭",
  "攀岩",
  "桌游",
  "开源",
  "养猫",
  "骑行",
  "现场音乐",
  "观鸟",
  "手工",
];

/**
 * 进场的每一屏。已登录的人：欢迎、身份、技能、兴趣、材料、联系方式（昵称注册时填过）。
 * 第一次来的人把注册并进同一条流程：多问称呼，最后确认协议时才真正注册，不再单独走一遍注册页。
 */
type StepKey =
  | "welcome"
  | "invite"
  | "roles"
  | "skills"
  | "interests"
  | "name"
  | "materials"
  | "contacts"
  | "agree";
const MEMBER_FLOW: StepKey[] = ["welcome", "roles", "skills", "interests", "materials", "contacts"];
const NEW_FLOW: StepKey[] = [
  "welcome",
  "roles",
  "skills",
  "interests",
  "name",
  "materials",
  "contacts",
  "agree",
];
/** 手上还没有活动、链接里也没带邀请码的人，欢迎页后多一步“活动邀请码”（可以跳过，只做画像） */
const withInvite = (flow: StepKey[]): StepKey[] => [flow[0]!, "invite", ...flow.slice(1)];

/** 每一屏的版式（product.css 按 data-step 排版，沿用原型的编号）和小云停在哪、多大。让视线跟着它走。 */
const LAYOUT: Record<
  StepKey,
  { layout: number; cloud: { left: string; top: string; width: number } }
> = {
  welcome: { layout: 0, cloud: { left: "50%", top: "24%", width: 190 } },
  invite: { layout: 4, cloud: { left: "50%", top: "28%", width: 118 } },
  roles: { layout: 1, cloud: { left: "15%", top: "13%", width: 86 } },
  skills: { layout: 2, cloud: { left: "84%", top: "13%", width: 86 } },
  interests: { layout: 3, cloud: { left: "15%", top: "13%", width: 86 } },
  name: { layout: 4, cloud: { left: "50%", top: "28%", width: 118 } },
  materials: { layout: 5, cloud: { left: "84%", top: "13%", width: 86 } },
  contacts: { layout: 6, cloud: { left: "16%", top: "13%", width: 86 } },
  agree: { layout: 4, cloud: { left: "50%", top: "28%", width: 118 } },
};
const MAX = 8;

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
type Registered = { invite?: { state: MemberState } | { error: { message: string } } };
const count = (list: string[], empty: string) =>
  list.length ? `选了 ${list.length} 个，最多 ${MAX} 个` : empty;

export function Onboarding() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [leaving, setLeaving] = useState(false);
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
  const { session } = useSession();
  // 第一次登录、还没注册的人：身份服务留着一份待注册状态（任务 11 的 /auth/registration）
  const [pending, setPending] = useState<Pending | null>(null);
  const [agreed, setAgreed] = useState({ privacy: false, terms: false });
  const [busy, setBusy] = useState(false);
  const [finishing, setFinishing] = useState("");
  const [finished, setFinished] = useState(false);
  const locked = busy || !!finishing || finished || leaving;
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
          setName(saved.name);
          setRoles(saved.role.split(" / ").filter(Boolean));
          setSkills(saved.skills);
          setInterests(saved.interests);
          setMaterials((current) => ({ ...current, other: saved.material }));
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

  const signedIn = session.state === "signed-in";
  const registering = session.state === "anonymous" && !!pending;
  // 未登录、也没有待注册：第一屏只给“登录后开始”
  const needLogin = session.state === "anonymous" && !pending;
  const hasInviteCode =
    typeof window !== "undefined" &&
    Boolean(new URLSearchParams(window.location.search).get("code"));
  const baseFlow = registering ? NEW_FLOW : MEMBER_FLOW;
  const flow =
    onboardingComplete && hasInviteCode
      ? (["welcome"] as StepKey[])
      : askInvite
        ? withInvite(baseFlow)
        : baseFlow;
  const key = flow[Math.min(step, flow.length - 1)];
  const LAST = flow.length - 1;
  const joinedEvent = signedIn ? currentEvent(session.events) : null;
  const eventTitle = invite?.info.title ?? joinedEvent?.title ?? null;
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

  const mustJoin =
    signedIn &&
    !!invite &&
    (joinState === null || joinState === "left") &&
    invite.viewer?.role !== "organizer";

  /** 加入活动只能由本人点（这里就是那一下） */
  async function join(target: PublicEvent | null = invite) {
    if (!target) return;
    setJoining(true);
    setNotice("");
    try {
      const { state } = await api<{ state: MemberState }>(`/invites/${target.code}/join`, "POST");
      setJoinState(state);
      if (state === "pending")
        setNotice("申请已提交，主办方通过后就能看到全场。先介绍一下自己吧。");
      if (onboardingComplete) enterChat();
      else setStep((value) => value + 1);
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setJoining(false);
    }
  }

  const toggle = (set: Dispatch<SetStateAction<string[]>>, word: string) =>
    set((list) =>
      list.includes(word) ? list.filter((w) => w !== word) : [...list, word].slice(-MAX),
    );
  // 自己写的词：也会交给 AI，所以先把联系方式换掉
  const add = (set: Dispatch<SetStateAction<string[]>>, words: string[]) =>
    set((list) =>
      [...list, ...words.map(hideContacts).filter((w) => !list.includes(w))].slice(-MAX),
    );

  /** 第一次来的人在最后一屏点“完成”时注册；带着邀请码的同时入场（这一下是本人点的） */
  async function register(): Promise<boolean> {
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
  async function checkCode() {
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
      if (signedIn && !already && !event.full) return void (await join(event));
      if (event.full && !already) setNotice("这场活动名额满了，先介绍自己，之后可以联系主办方");
      setStep((value) => value + 1);
    } catch {
      setNotice("没找到这个邀请码，看看有没有输错");
    } finally {
      setJoining(false);
    }
  }

  function enterChat() {
    setLeaving(true);
    window.setTimeout(() => router.push("/chat"), 900);
  }

  const finish = async () => {
    setFinishing("正在保存…");
    const urls = [...materials.repos, materials.repoDraft, materials.link]
      .map((url) => url.trim())
      .filter(Boolean)
      .map((url) => (/^https?:\/\//i.test(url) ? url : `https://${url}`));
    const entries = [
      ...(materials.resumeFile
        ? [{ name: materials.resumeFile.name, file: materials.resumeFile }]
        : []),
      ...Array.from(new Set(urls), (name) => ({ name })),
    ];
    const { ready, problems } = await prepareMaterials(entries, setFinishing);
    setFinishing("正在保存…");
    // 联系方式直接存到本人的联系方式面板，不经过 AI。
    const contactProblems = await saveContacts(contacts).catch(() => ["没存上"]);
    const qrProblems = await saveContactQrFiles(contactQrFiles).catch(() => ["没存上"]);
    const intro = {
      name: name.trim() || "新朋友",
      role: roles.join(" / ") || "参与者",
      skills,
      interests,
      material: [...ready.map((item) => item.name), materials.other.trim()]
        .filter(Boolean)
        .map(hideContacts)
        .join("、"),
    };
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
      setNotice(
        [
          problems.length ? `${problems.join("；")}。进入对话后可以再试。` : "",
          contactProblems.length
            ? `联系方式没存上（${contactProblems[0]}），进去之后可以在联系方式面板里再填。`
            : "",
          qrProblems.length
            ? `二维码没存上（${qrProblems[0]}），进去之后可以在联系方式面板里再传。`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
      setFinished(true);
    } else enterChat();
  };

  const next = async (event?: FormEvent, confirmedNoContact = false) => {
    event?.preventDefault();
    if (finished && !leaving) return enterChat();
    if (locked) return;
    setNotice("");
    if (key === "welcome" && needLogin) return goLogin(`/start${window.location.search}`);
    if (key === "welcome" && onboardingComplete && hasInviteCode) {
      if (mustJoin) return void join();
      return enterChat();
    }
    if (key === "welcome" && mustJoin) return void join();
    if (key === "invite") return void checkCode();
    if (key === "contacts") {
      const problem = contactProblem(contacts);
      if (problem) return setNotice(problem);
      if (!hasAnyContact && !noContactOk && !confirmedNoContact) return setAskNoContact(true);
    }
    if (step < LAST) return setStep(step + 1);
    if (registering && !(await register())) return;
    void finish();
  };

  const ready = {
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
  const label =
    key === "invite"
      ? joining
        ? "正在查看…"
        : codeText.trim()
          ? "确定"
          : "没有邀请码，先跳过"
      : key === "welcome"
        ? needLogin
          ? "登录后开始"
          : mustJoin
            ? joining
              ? "正在加入…"
              : "加入活动，开始"
            : "开始"
        : key === "materials" && !materialList(materials).length
          ? "先跳过"
          : key === "agree"
            ? busy
              ? "正在注册…"
              : invite && !invite.full
                ? "完成注册，加入活动"
                : "完成注册，去和 AI 聊聊"
            : step === LAST
              ? hasAnyContact
                ? "好了，去和 AI 聊聊"
                : "暂不留联系方式"
              : key === "contacts" && !hasAnyContact
                ? "暂不留联系方式"
                : "下一步";

  let body: ReactNode;
  if (key === "welcome")
    body = (
      <div className="tp-welcome">
        <TextReveal
          key={eventTitle ?? "none"}
          as="h1"
          by="char"
          stagger={55}
          text={eventTitle ? `欢迎来到${eventTitle}` : "欢迎来到交集"}
          className="tp-title tp-title-xl"
        />
        <TextReveal
          key={`${session.state}-${mustJoin}-${registering}`}
          text={
            needLogin
              ? "先登录，再花一分钟介绍自己。"
              : mustJoin
                ? "点下面的按钮加入这场活动，再花一分钟介绍自己。"
                : "花一分钟介绍自己，帮你找到聊得来的人。"
          }
          by="char"
          stagger={25}
          delay={500}
          className="tp-sub"
        />
      </div>
    );
  if (key === "invite")
    body = (
      <Question
        title="有活动邀请码吗？"
        hint="主办方发给你的 6 位码。没有也行，先做你的画像，之后随时可以加入活动"
      >
        <input
          className="tp-line-input tp-line-input-xl"
          value={codeText}
          onChange={(e) =>
            setCodeText(
              e.target.value
                .replace(/[^a-z\d]/gi, "")
                .toUpperCase()
                .slice(0, 8),
            )
          }
          placeholder="例如 GGZGNV"
          autoCapitalize="characters"
          autoComplete="off"
          aria-label="活动邀请码"
          autoFocus
        />
      </Question>
    );
  if (key === "roles")
    body = (
      <Question title="先说说，你是做什么的？" hint={count(roles, "身份不止一个？都可以选上")}>
        <Danmaku words={ROLES} picked={roles} onPick={(w) => toggle(setRoles, w)} />
        <KeywordAdder
          picked={roles}
          onAdd={(w) => add(setRoles, w)}
          onRemove={(w) => toggle(setRoles, w)}
          placeholder="没有你的？自己写一个"
        />
      </Question>
    );
  if (key === "skills")
    body = (
      <Question title="你擅长什么？" hint={count(skills, "别人需要帮手时，会因为这些找到你")}>
        <WordSphere words={SKILLS} picked={skills} onPick={(w) => toggle(setSkills, w)} />
        <KeywordAdder
          picked={skills}
          onAdd={(w) => add(setSkills, w)}
          onRemove={(w) => toggle(setSkills, w)}
          placeholder="自己写，可以一次写几个"
        />
      </Question>
    );
  if (key === "interests")
    body = (
      <Question
        title="工作之外，你喜欢什么？"
        hint={count(interests, "同一个爱好，常常就是最好的开场白")}
      >
        <RisingWords words={INTERESTS} picked={interests} onPick={(w) => toggle(setInterests, w)} />
        <KeywordAdder
          picked={interests}
          onAdd={(w) => add(setInterests, w)}
          onRemove={(w) => toggle(setInterests, w)}
          placeholder="还喜欢什么？自己写"
        />
      </Question>
    );
  if (key === "name")
    body = (
      <Question title="大家怎么称呼你？" hint="会显示在你的画像上">
        <input
          className="tp-line-input tp-line-input-xl"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="名字或昵称"
          maxLength={16}
          aria-label="名字或昵称"
          autoFocus
        />
      </Question>
    );
  if (key === "materials")
    body = (
      <Question title="让大家看看你做过什么" hint="AI 会照着帮你写画像，有哪个放哪个">
        <MaterialsForm value={materials} onChange={setMaterials} />
      </Question>
    );
  if (key === "contacts")
    body = (
      <Question
        title="聊得来的话，怎么加你？"
        hint="至少留一个，建议留微信。只有同场的人看得到，AI 也看不到，之后可以在联系方式里改"
      >
        <ContactForm
          value={contacts}
          onChange={setContacts}
          qrFiles={contactQrFiles}
          onQrFilesChange={setContactQrFiles}
        />
      </Question>
    );
  if (key === "agree")
    body = (
      <Question
        title="最后确认一下"
        hint={
          invite && !invite.full
            ? `完成后会加入「${invite.info.title}」${invite.join_policy === "approval" ? "，需要主办方通过" : ""}`
            : "看过再勾选"
        }
      >
        <div className="tp-register-agree">
          <label>
            <input
              type="checkbox"
              checked={agreed.privacy}
              onChange={(e) => setAgreed({ ...agreed, privacy: e.target.checked })}
            />
            <span>
              我已阅读并同意{" "}
              <a href="/privacy" target="_blank">
                隐私政策
              </a>
            </span>
          </label>
          <label>
            <input
              type="checkbox"
              checked={agreed.terms}
              onChange={(e) => setAgreed({ ...agreed, terms: e.target.checked })}
            />
            <span>
              我已阅读并同意{" "}
              <a href="/terms" target="_blank">
                服务条款
              </a>
            </span>
          </label>
        </div>
      </Question>
    );

  return (
    <MotionConfig reducedMotion="user">
      <main className="tp-onboard">
        <IrisGradient
          className="tp-backdrop"
          colors={["#ffffff", "#f1e8ff", "#b392ff", "#7fd4ff", "#d6f75c"]}
          intensity={0.62}
          speed={18}
        />

        <motion.div
          className="tp-cloud-pilot"
          initial={{ left: "50%", top: "46%", width: 40, opacity: 0 }}
          animate={
            leaving
              ? { left: "50%", top: "50%", width: 190, opacity: 0, scale: 14 }
              : { ...LAYOUT[key].cloud, opacity: 1, scale: 1 }
          }
          transition={
            leaving
              ? { duration: 0.9, ease: [0.7, 0, 0.84, 0] }
              : { type: "spring", stiffness: 55, damping: 13, mass: 1 }
          }
        >
          {/* 换页时先放大再缩回，像穿过去 */}
          <motion.div
            key={step}
            initial={{ scale: step ? 1 : 0.6, rotate: 0 }}
            animate={{ scale: [null, 1.55, 1], rotate: [0, step % 2 ? 9 : -9, 0] }}
            transition={{ duration: 0.95, ease: "easeInOut" }}
          >
            <Cloud />
          </motion.div>
        </motion.div>

        <header className="tp-onboard-top">
          <a href="/" className="tp-logo">
            交集
          </a>
          <div
            className="tp-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={LAST}
            aria-valuenow={step}
            aria-label="进场进度"
          >
            <motion.i
              initial={false}
              animate={{ width: `${(step / LAST) * 100}%` }}
              transition={{ type: "spring", stiffness: 90, damping: 20 }}
            />
          </div>
          {/* 第一次来的人得先注册，“跳过”只跳过介绍、直接到最后确认 */}
          <button
            type="button"
            className="tp-ghost"
            disabled={locked}
            onClick={() =>
              needLogin
                ? goLogin(`/start${window.location.search}`)
                : registering
                  ? setStep(flow.indexOf(name.trim() ? "agree" : "name"))
                  : setStep(flow.indexOf("contacts"))
            }
          >
            跳过
          </button>
        </header>

        <form className="tp-onboard-body" onSubmit={next}>
          <AnimatePresence mode="wait">
            <motion.section
              key={step}
              className="tp-step"
              data-step={LAYOUT[key].layout}
              initial={{ opacity: 0, filter: "blur(14px)", scale: 0.94 }}
              animate={{ opacity: leaving ? 0 : 1, filter: "blur(0px)", scale: 1 }}
              exit={{ opacity: 0, filter: "blur(14px)", scale: 1.07 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            >
              <div style={{ display: "contents" }} inert={locked}>
                {body}
              </div>
              {notice && (
                <p className="tp-register-error" role="status">
                  {notice}
                </p>
              )}
            </motion.section>
          </AnimatePresence>

          <footer className="tp-onboard-foot">
            {step > 0 && (
              <button
                type="button"
                className="tp-ghost"
                disabled={locked}
                onClick={() => setStep(step - 1)}
              >
                上一步
              </button>
            )}
            <button
              type="submit"
              className="tp-primary"
              disabled={(!finished && (!ready || locked)) || leaving}
            >
              {finished ? "继续去和 AI 聊聊" : finishing || label}
            </button>
          </footer>
        </form>
        {askNoContact && (
          <div className="tp-confirm-mask" role="presentation">
            <div
              className="tp-confirm"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="tp-nocontact-title"
              aria-describedby="tp-nocontact-body"
            >
              <h2 id="tp-nocontact-title">确定不留联系方式吗？</h2>
              <p id="tp-nocontact-body">
                没有联系方式，别人在现场认出你、想认识你的时候，没法联系到你。建议至少留一个微信号，只有同场的人看得到，之后随时可以改。
              </p>
              <div className="tp-confirm-actions">
                <button
                  type="button"
                  className="tp-primary"
                  autoFocus
                  onClick={() => setAskNoContact(false)}
                >
                  去填一个
                </button>
                <button
                  type="button"
                  className="tp-ghost"
                  onClick={() => {
                    setAskNoContact(false);
                    setNoContactOk(true);
                    void next(undefined, true);
                  }}
                >
                  确定不留
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </MotionConfig>
  );
}

function Question({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <>
      <TextReveal as="h1" by="char" stagger={35} text={title} className="tp-title" />
      <p className="tp-sub" aria-live="polite">
        {hint ?? " "}
      </p>
      <div className="tp-answer">{children}</div>
    </>
  );
}
