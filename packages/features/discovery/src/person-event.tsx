import { useReviewedPeer } from "@jiaoji/web-kit/contacts";
import { asPeer, loadAuthorized, type Source } from "./person-access";
import "./person-event.css";

/** 推荐入口必须保留编号与原始读取方式。当前资格变化时由调用方收回原卡片。 */
export function useEventPeer(props: Source & { onUnavailable?: (error: unknown) => void }) {
  return useReviewedPeer({
    ref: asPeer(props),
    read: (signal) => loadAuthorized(props, signal),
    failed: props.onUnavailable,
  });
}
