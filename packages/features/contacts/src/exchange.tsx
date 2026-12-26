"use client";
import { Check } from "lucide-react";
import { api } from "@jiaoji/api-client";
import { CopyButton } from "@jiaoji/web-kit/event/copy-button";
import type { Contact, ContactActions, InboxData } from "@jiaoji/web-kit/contacts";

const kindName: Record<string, string> = { wechat_id: "微信号", phone: "手机号", email: "邮箱" };
function Channels({ contact }: { contact: Contact }) {
  return (
    <div className="mail-channels">
      <strong>
        <Check size={15} />
        已连接
      </strong>
      {contact.channels.length === 0 && <span>对方暂未设置可交换的联系方式</span>}
      {contact.channels.map((c, i) => (
        <div key={i}>
          <span>{c.label || kindName[c.kind] || c.kind}</span>
          <b>{c.value}</b>
          <CopyButton value={c.value} className="mail-link" />
        </div>
      ))}
    </div>
  );
}

export const exchange: ContactActions = {
  list: (signal) => api<InboxData>("/contacts/inbox", "GET", undefined, signal),
  async decide(id, decision) {
    await api(`/contacts/requests/${id}`, "PATCH", { decision });
  },
  Channels,
};
