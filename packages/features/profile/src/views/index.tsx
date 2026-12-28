"use client";

import { useEffect, useMemo, useState } from "react";
import type { ConfirmedSummary, ProfileFirstStep } from "@jiaoji/schema";
import { reviewVisible } from "@jiaoji/web-kit/lib/visible-review";
import { DraftSharePreview } from "../export/draft-preview";
import { defaultShareChoices, type ChoiceProps, type ShareChoices } from "../export/options";
import { usePreviewOwner } from "../preview-owner";
import type { DraftView } from "../use-draft";
import { PreviewCard, PreviewManual } from "./cards";
import { readTier, type Preview, type Target, type Tier } from "./projection";
import "./views.css";

type Props = {
  view: DraftView;
  eventId?: string;
  page?: ProfileFirstStep | null;
  publicPage?: boolean;
  confirmedSummaries?: ConfirmedSummary[];
  shareChoices?: ShareChoices;
  onShareChoicesChange?: (next: ShareChoices) => void;
};
type Selection = { tier: Tier; choose: (value: Tier) => void };
const labels = [
  ["brief", "简卡", "AI 推荐你时，同场的人会看到这张简卡。"],
  ["card", "卡片", "同场的人左右滑动时，会看到你的卡片。"],
  ["manual", "完整画像", "同场的人点开卡片，能看到你允许展示的个人说明书。"],
  ["share", "分享版", "你主动发出去，对方才看得到。图片发出去就收不回来了。"],
] as const;

function ViewPicker({ tier, choose }: Selection) {
  return (
    <div className="pv-switch" role="group" aria-label="切换展示方式">
      {labels.map(([key, title]) => (
        <button type="button" key={key} aria-pressed={tier === key} onClick={() => choose(key)}>
          {title}
        </button>
      ))}
    </div>
  );
}

type Loaded = { target: Target; value?: Preview };

function usePreview(target: Target) {
  const owner = usePreviewOwner();
  const [state, set] = useState<Loaded>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    return reviewVisible({
      read: async (signal) => {
        if (!owner) throw new Error("请重新打开本人的画像。");
        const active = AbortSignal.any([signal, owner.signal]);
        const result = await readTier(target, active);
        // 读者视图没有本人账号字段，不能只凭同名和相同版本判定归属。
        await owner.verify(active);
        return result;
      },
      accept(value) {
        set({ target, value });
        return true;
      },
      conceal: () => set(undefined),
      fail: () => set({ target }),
    });
  }, [owner, target, attempt]);
  function reload() {
    set(undefined);
    retry((i) => i + 1);
  }
  return { current: state?.target === target ? state : undefined, reload };
}

function Display({
  onOpen,
  target,
  options,
}: {
  onOpen: () => void;
  target: Target;
  options: ChoiceProps & { publicPage: boolean };
}) {
  const { current, reload } = usePreview(target);
  if (!current)
    return (
      <p className="pv-status" role="status">
        正在核对可见内容…
      </p>
    );
  const { value } = current;
  if (!value)
    return (
      <p className="pv-status" role="alert">
        未能核对这份预览。请重试或返回检查最新草稿。
        <button type="button" onClick={reload}>
          重试
        </button>
      </p>
    );
  if (value.tier === "share") return <DraftSharePreview {...options} profile={value.profile} />;
  if (value.tier === "manual") return <PreviewManual value={value} />;
  return <PreviewCard value={value} onOpen={onOpen} />;
}

export function ProfileViews(props: Props) {
  const { view, eventId, publicPage = false, onShareChoicesChange } = props;
  const [tier, choose] = useState<Tier>("brief");
  const [choices, update] = useState(defaultShareChoices);
  const { handle, displayName } = view.profile.owner;
  const version = view.draft_version;
  const confirmed = tier === "card" ? props.confirmedSummaries : undefined;
  const target = useMemo(
    () => ({ tier, eventId, version, handle, displayName, confirmed }),
    [tier, eventId, version, handle, displayName, confirmed],
  );
  const onChange = (next: ShareChoices) => {
    update(next);
    onShareChoicesChange?.(next);
  };
  const options = { publicPage, choices: props.shareChoices ?? choices, onChange };
  return (
    <section className="pv-view" aria-label="别人会看到什么">
      <ViewPicker tier={tier} choose={choose} />
      <p className="pv-status" role="status">
        {labels.find(([key]) => key === tier)?.[2]}
        {!eventId && tier !== "share" && " 未选择活动，暂按公开资料预览。"}
      </p>
      <Display target={target} options={options} onOpen={() => choose("manual")} />
    </section>
  );
}
