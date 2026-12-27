"use client";
import { CopyButton } from "@jiaoji/web-kit/event/copy-button";
import type { Contact } from "@jiaoji/web-kit/contacts";
import { list, decide } from "./service";
import { Introduction } from "./introduction";
import { MeetingFeedback } from "./meeting";

const kindName: Record<string, string> = { wechat_id: "微信号", phone: "手机号", email: "邮箱" };
function Channels({ contact }: { contact: Contact }) {
  return (
    <div className="mail-channels">
      <strong>对方授权交换的联系方式</strong>
      {contact.channels.length === 0 && <span>对方暂未设置可交换的联系方式</span>}
      {contact.channels.map((channel, index) => (
        <div key={index}>
          <span>{channel.label || kindName[channel.kind] || channel.kind}</span>
          <b>{channel.value}</b>
          <CopyButton value={channel.value} className="mail-link" />
        </div>
      ))}
    </div>
  );
}

export const exchange = { list, decide, Channels, Introduction, MeetingFeedback };
