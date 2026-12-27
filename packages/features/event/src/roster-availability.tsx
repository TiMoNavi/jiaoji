import type { PublicEvent } from "@jiaoji/schema";
import type { useRosterLookup } from "./roster-lookup";
import { startFromInvite } from "./invite-route";

type ClaimProps = { event: PublicEvent; form: ReturnType<typeof useRosterLookup> };

export function MissingMethod({ event, form }: ClaimProps) {
  if (form.failure) {
    return (
      <div>
        <p role="alert" className="ev-error">
          {form.failure}
        </p>
        <button type="button" className="ev-ghost" onClick={form.retry}>
          重试名单核验
        </button>
      </div>
    );
  }
  if (
    !event.viewer &&
    event.join_policy !== "roster" &&
    (form.token || event.full || event.registration !== "open")
  ) {
    return (
      <button type="button" className="ev-ghost" onClick={() => startFromInvite(event.code)}>
        名单核验
      </button>
    );
  }
  if (!form.loaded || event.join_policy !== "roster" || event.viewer?.state === "active")
    return null;
  return (
    <p role="status">
      {form.personalLinkOnly
        ? "请使用主办方发给你的个人链接。"
        : "暂无可用核验方式，请联系主办方。"}
    </p>
  );
}
