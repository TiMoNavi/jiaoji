"use client";

import { Uuid } from "@jiaoji/schema";
import { CloudState } from "@jiaoji/web-kit/sky";
import { matchesPageAccount } from "@jiaoji/web-kit/lib/session";
import { useResource } from "./manage/resources";
import type { EventFormProps } from "./create-event/editor";
import { CreateWizard } from "./create-event/wizard";
import "./create-event/wizard.css";
import "./create-event/choices.css";
import "./create-event/fields.css";
import "./create-event/invitation.css";

function AccountForm({ id }: { id: string }) {
  if (!Uuid.safeParse(id).success || !matchesPageAccount(id.toLowerCase()))
    return <CloudState role="alert">登录账号已变化，请刷新页面后再办活动。</CloudState>;
  return <CreateWizard key={id} owner={id.toLowerCase()} />;
}

function ResolveAccount() {
  const { loading, error, data, load } = useResource<{ id: string }>("/account/me");
  if (loading)
    return (
      <CloudState role="status" pose="write">
        正在读取草稿…
      </CloudState>
    );
  if (error || !data?.id)
    return (
      <CloudState role="alert">
        {error || "暂时无法核对账号。"}
        <button className="ap-link" onClick={load}>
          重新读取
        </button>
      </CloudState>
    );
  return <AccountForm id={data.id} />;
}

export function EventForm({ event, accountId }: EventFormProps & { accountId?: string }) {
  if (event) return <a href={"/organizer/" + event.id + "#event-edit"}>继续编辑这场活动</a>;
  return accountId ? <AccountForm id={accountId} /> : <ResolveAccount />;
}
