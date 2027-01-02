import { useState, type FormEvent } from "react";
import { errorText } from "@jiaoji/api-client";
import { ResourceKind } from "@jiaoji/schema";
import { categories } from "@jiaoji/feature-discovery/needs";
import { answerChange, type Question } from "@/lib/interview-plan";
import { Choices, InterviewLead, Proceed, Talk } from "./interview-lead";
import type { Interview } from "./use-interview";

const prompts = {
  made: {
    lead: "从最近的一件小事说起",
    title: "最近做了什么？",
    label: "做过什么",
    hint: "比如，一个会振动提示转弯的手环",
    picks: ["一个手环原型", "一次课程项目"],
    limit: 300,
  },
  part: {
    lead: "聊聊你的分工",
    title: "你负责的是哪一块？",
    label: "我负责的部分",
    hint: "比如，我接电机和写固件，搭档做外壳",
    picks: [],
    limit: 300,
  },
  offer: {
    lead: "这一条最能帮别人找到你",
    title: "现场有人找你帮忙，你能帮什么？",
    label: "我能帮忙的事",
    hint: "比如，帮你看电路为什么不通",
    picks: ["帮你调试电路", "帮你打印外壳"],
    limit: 80,
  },
  interest: {
    lead: "从喜欢的事开始",
    title: "你对什么感兴趣？",
    label: "我感兴趣的事",
    hint: "比如，周末沿河散步，画手绘地图",
    picks: ["城市散步", "手工折纸"],
    limit: 40,
  },
  headline: {
    lead: "放在主页开头",
    title: "用一句话介绍自己？",
    label: "一句话介绍",
    hint: "比如，我喜欢把城市里的小路画成散步地图。",
    picks: [],
    limit: 160,
  },
};

type Props = { interview: Interview; question: Question };

function useAnswer({ interview, question }: Props) {
  const { step } = interview;
  const page = step.page!;
  const previous = question === "headline" ? "" : (page[question]?.text ?? "");
  const [value, change] = useState(previous);
  const [category, select] = useState(page.offer?.category);
  const [error, fail] = useState("");
  async function save(event: FormEvent) {
    event.preventDefault();
    fail("");
    try {
      const same =
        previous &&
        previous === value.trim() &&
        (question !== "offer" || page.offer?.category === category);
      if (same || (await step.save(answerChange(page, question, value, category)))) step.next();
    } catch (reason) {
      fail(errorText(reason));
    }
  }
  return { value, change, category, select, error, save, previous };
}

function HelpType({ category, select }: ReturnType<typeof useAnswer>) {
  return (
    <select
      aria-label="帮助类型"
      value={category ?? ""}
      onChange={(event) => select(ResourceKind.safeParse(event.target.value).data)}
    >
      <option value="">选择类型（可选）</option>
      {ResourceKind.options.map((key) => (
        <option key={key} value={key}>
          {categories[key]}
        </option>
      ))}
    </select>
  );
}

function QuestionHeading({ interview, question }: Props) {
  const { title, lead } = prompts[question];
  const { view } = interview.draft;
  const skills = view?.profile.facts.find((row) => view.registration?.[row.id] === "skills");
  const made = interview.step.page?.made?.text;
  const example = question === "made" && skills?.text;
  const previous = question === "part" && made;
  const intro = previous ? "“" + previous.slice(0, 18) + (previous.length > 18 ? "…”" : "”") : lead;
  return (
    <InterviewLead
      lead={example ? "你说你会" + example.slice(0, 22) : intro}
      title={example ? "最近用它做了什么？" : title}
    >
      {question === "part" ? "和别人一起做的，只说你自己那部分。" : undefined}
    </InterviewLead>
  );
}

function alternatives({ interview, question }: Props) {
  const { step, draft } = interview;
  if (step.path.includes("review") || question === "interest" || question === "headline")
    return null;
  return (
    <div className="iv-alternatives">
      {question === "made" &&
        !draft.view?.profile.facts.some((row) => row.block === "interests") && (
          <button type="button" onClick={() => step.open("interest")}>
            只写一项兴趣
          </button>
        )}
      <Talk interview={interview} />
    </div>
  );
}

function SaveError({ error, interview }: { error: string; interview: Interview }) {
  if (!error) return null;
  return (
    <p role="alert">
      {error}{" "}
      <button type="button" onClick={() => void interview.draft.refresh()}>
        重新读取
      </button>
    </p>
  );
}

export function InterviewQuestion(props: Props) {
  const { interview, question } = props;
  const { step } = interview;
  const prompt = prompts[question];
  const model = useAnswer(props);
  const { value, change, error, previous } = model;
  return (
    <form className="iv-sheet iv-step" onSubmit={model.save}>
      <QuestionHeading {...props} />
      <fieldset className="iv-fields" disabled={step.saving}>
        {previous && <small>你之前填过，可以直接修改。</small>}
        <textarea
          aria-label={prompt.label}
          placeholder={prompt.hint}
          value={value}
          maxLength={prompt.limit}
          rows={4}
          onChange={(event) => change(event.target.value)}
        />
        {question === "offer" && <HelpType {...model} />}
        {!!prompt.picks.length && <Choices items={prompt.picks} value={value} change={change} />}
        <SaveError error={error} interview={interview} />
        {alternatives(props)}
      </fieldset>
      <div className="iv-actions">
        <Proceed disabled={!value.trim() || step.saving}>
          {step.saving ? "正在保存…" : "下一步"}
        </Proceed>
        <button type="button" onClick={step.next} disabled={step.saving}>
          {previous ? "沿用原来的回答" : "跳过这题"}
        </button>
      </div>
    </form>
  );
}
