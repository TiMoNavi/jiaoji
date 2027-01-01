import { blockDefinition, type ActivityView } from "@jiaoji/schema";
import { PropIcon, blockProp } from "@jiaoji/web-kit/sky";
import "./activity-icon.css";

/** 保留主办方自选的图标，默认线稿在装饰图不可用时也能显示。 */
export function ActivityIcon({ activity }: { activity: ActivityView }) {
  const original = blockDefinition(activity.kind).icon;
  const custom = "icon" in activity.config && activity.config.icon;
  return (
    <>
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="ac-glyph">
        <path d={custom || original} />
      </svg>
      {(!custom || custom === original) && <PropIcon name={blockProp(activity.kind)} />}
    </>
  );
}
