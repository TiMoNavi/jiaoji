import type { Dispatch, SetStateAction, ReactNode } from "react";
import { TextReveal } from "@jiaoji/web-kit/components/aui/text-reveal";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";
import { KeywordAdder } from "../keyword-adder";
import { ContactForm, MaterialsForm } from "../intro-forms";
import { Danmaku, RisingWords, WordSphere } from "../word-fields";
import type { OnboardingState } from "./state";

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

const MAX = 8;
const count = (list: string[], empty: string) =>
  list.length ? `选了 ${list.length} 个，最多 ${MAX} 个` : empty;
const toggle = (set: Dispatch<SetStateAction<string[]>>, word: string) =>
  set((list) =>
    list.includes(word) ? list.filter((w) => w !== word) : [...list, word].slice(-MAX),
  );
// 自己写的词：也会交给 AI，所以先把联系方式换掉
const add = (set: Dispatch<SetStateAction<string[]>>, words: string[]) =>
  set((list) => [...list, ...words.map(hideContacts).filter((w) => !list.includes(w))].slice(-MAX));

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

function welcomeStep({ needLogin }: OnboardingState) {
  return (
    <div className="tp-welcome">
      <TextReveal
        as="h1"
        by="char"
        stagger={55}
        text="欢迎来到交集"
        className="tp-title tp-title-xl"
      />
      <TextReveal
        key={String(needLogin)}
        text={
          needLogin ? "先登录，再开始制作你的画像。" : "先填写画像草稿。确认发布后，才能使用推荐。"
        }
        by="char"
        stagger={25}
        delay={500}
        className="tp-sub"
      />
    </div>
  );
}

function rolesStep({ roles, setRoles }: OnboardingState) {
  return (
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
}

function skillsStep({ skills, setSkills }: OnboardingState) {
  return (
    <Question title="你擅长什么？" hint={count(skills, "发布后，按你选择的范围展示")}>
      <WordSphere words={SKILLS} picked={skills} onPick={(w) => toggle(setSkills, w)} />
      <KeywordAdder
        picked={skills}
        onAdd={(w) => add(setSkills, w)}
        onRemove={(w) => toggle(setSkills, w)}
        placeholder="自己写，可以一次写几个"
      />
    </Question>
  );
}

function interestsStep({ interests, setInterests }: OnboardingState) {
  return (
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
}

function materialsStep({ materials, setMaterials }: OnboardingState) {
  return (
    <Question title="你做过哪些事？" hint="选填。AI 据此起草，发布内容由你确认">
      <MaterialsForm value={materials} onChange={setMaterials} />
    </Question>
  );
}

function contactsStep({
  contacts,
  setContacts,
  contactQrFiles,
  setContactQrFiles,
}: OnboardingState) {
  return (
    <Question
      title="聊得来的话，怎么加你？"
      hint="选填，可跳过。新填的号码和邮箱仅在双方同意交换后可见"
    >
      <ContactForm
        value={contacts}
        onChange={setContacts}
        qrFiles={contactQrFiles}
        onQrFilesChange={setContactQrFiles}
      />
    </Question>
  );
}

const steps = {
  welcome: welcomeStep,
  roles: rolesStep,
  skills: skillsStep,
  interests: interestsStep,
  materials: materialsStep,
  contacts: contactsStep,
};

export function stepBody(current: OnboardingState) {
  return steps[current.key](current);
}
