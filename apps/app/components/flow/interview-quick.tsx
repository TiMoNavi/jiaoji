import { useState, type FormEvent } from "react";
import { ArrowRight, Paperclip } from "lucide-react";
import { errorText } from "@jiaoji/api-client";
import { ResourceKind, type ProfileFirstStep } from "@jiaoji/schema";
import { quickChange, quickFields, type QuickFields } from "@/lib/interview-first";
import type { Interview } from "./use-interview";

type QuickProps = { interview: Interview; page: ProfileFirstStep };
const resources: Record<ResourceKind, string> = {
  skill: "技能",
  time: "时间",
  funding: "资金",
  network: "渠道人脉",
  equipment: "场地设备",
  data: "数据",
  job: "岗位",
  experience: "经验",
};

function useQuick({ page, interview }: QuickProps) {
  const { step, draft } = interview;
  const [diff, setFields] = useState<Partial<QuickFields>>({});
  const hasCover = draft.view?.profile.facts.some((fact) => fact.block === "cover");
  const fields = { ...quickFields(page), ...diff };
  if (hasCover) fields.headline = "";
  const [failure, setFailure] = useState("");
  const change = (input: Partial<QuickFields>) => {
    setFields((previous) => ({ ...previous, ...input }));
    setFailure("");
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setFailure("");
    try {
      const button = (event.nativeEvent as SubmitEvent).submitter;
      const manual = button?.getAttribute("value") === "review";
      await step.save(quickChange(page, fields), manual ? "review" : "chat");
      setFields({});
    } catch (reason) {
      setFailure(errorText(reason));
    }
  };
  const reload = () => {
    void draft.refresh();
    step.retry();
  };
  return { fields, change, save, failure, reload, hasCover, casual: draft.view?.lens === "casual" };
}

type Quick = ReturnType<typeof useQuick>;

function Offer({ fields, change }: Quick) {
  return (
    <>
      <label>
        <span>我能帮忙的事</span>
        <textarea
          value={fields.offer}
          rows={2}
          maxLength={80}
          placeholder="比如，帮大家把数据做成一张容易读的图"
          onChange={(e) => change({ offer: e.target.value })}
        />
      </label>
      <select
        aria-label="帮助类型"
        value={fields.category}
        onChange={(e) => change({ category: ResourceKind.safeParse(e.target.value).data ?? "" })}
      >
        <option value="">选择类型（可选）</option>
        {ResourceKind.options.map((key) => (
          <option key={key} value={key}>
            {resources[key]}
          </option>
        ))}
      </select>
    </>
  );
}

function Headline({ hasCover, fields, change }: Quick) {
  if (hasCover) return <p>已有一句话介绍，可在「核对」中修改。</p>;
  return (
    <label>
      <span>一句话介绍（可选）</span>
      <textarea
        rows={2}
        maxLength={160}
        value={fields.headline}
        placeholder="比如，我为社区绘制步行地图。"
        onChange={(event) => change({ headline: event.target.value })}
      />
      <span className="iv-note">没填兴趣时，写一句介绍，核对后就能发布。</span>
    </label>
  );
}

function QuickInputs(model: Quick) {
  const { fields, change, casual } = model;
  return (
    <>
      <label>
        <span>显示名</span>
        <input
          autoComplete="off"
          value={fields.name}
          maxLength={16}
          placeholder="你希望大家怎么称呼你"
          onChange={(e) => change({ name: e.target.value })}
        />
      </label>
      <p>{casual ? "休闲局只写兴趣也可以。" : "下面两项，至少填一项。"}</p>
      {!casual && <Offer {...model} />}
      <label>
        <span>我感兴趣的事</span>
        <input
          value={fields.interest}
          maxLength={40}
          placeholder="比如，城市散步和手绘地图"
          onChange={(e) => change({ interest: e.target.value })}
        />
      </label>
      {casual && <Offer {...model} />}
      <Headline {...model} />
    </>
  );
}

function materialInvite({ interview: { step }, page }: QuickProps) {
  const count = page.material_ids?.length ?? 0;
  return (
    <div className="iv-invite">
      <Paperclip size={19} aria-hidden />
      <p>
        {count
          ? `已选 ${count} 份访谈资料。可随时调整 AI 能读的范围。`
          : "有简历、作品或链接吗？先交资料，我能问得更具体。"}
      </p>
      <button type="button" onClick={() => step.open("sources")}>
        {count ? "核对资料" : "先交资料"}
      </button>
    </div>
  );
}

function SaveQuick({ step, skip }: { step: Interview["step"]; skip: boolean }) {
  return (
    <div className="iv-quick-actions">
      <button className="tp-primary" type="submit">
        {step.saving ? "正在保存…" : skip ? "暂不交资料，保存快填" : "保存快填，继续访谈"}
        <ArrowRight size={17} aria-hidden />
      </button>
      <button type="submit" value="review">
        只保存手填，去核对
      </button>
    </div>
  );
}

export function InterviewQuick(props: QuickProps) {
  const {
    interview: { step },
    page,
  } = props;
  const model = useQuick(props);
  return (
    <form className="iv-sheet" onSubmit={model.save}>
      <header>
        <h1>一分钟快填</h1>
        <p>先写两句，保存的草稿只有你能看。</p>
      </header>
      {materialInvite(props)}
      <fieldset className="iv-fields" disabled={step.saving}>
        <QuickInputs {...model} />
        {model.failure && (
          <p role="alert">
            {model.failure}{" "}
            <button type="button" onClick={model.reload}>
              重新读取
            </button>
          </p>
        )}
        <SaveQuick step={step} skip={page.material_ids === null} />
      </fieldset>
      <p className="iv-note">发布时再决定谁可以看。想找什么人或资源，去活动里单独填写。</p>
    </form>
  );
}
