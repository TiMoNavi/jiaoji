"use client";
import { useState } from "react";
import { FriendChannels, readInbox, validChannels, type Contact } from "@jiaoji/web-kit/contacts";
import { list, decide } from "./service";
import { Introduction } from "./introduction";
import { MeetingFeedback } from "./meeting";

function approved(contact: Contact) {
  try {
    return { id: contact.grant_id, channels: validChannels(contact.channels) };
  } catch {
    return null;
  }
}

function Channels({ contact }: { contact: Contact }) {
  const [invalid, hide] = useState<Contact>();
  const friend = approved(contact);
  async function verify() {
    try {
      if (!contact.user_id || !friend) return false;
      const data = await readInbox(undefined, contact.user_id);
      const matches = data.contacts.filter((row) => row.grant_id === friend.id);
      if (matches.length === 1 && JSON.stringify(approved(matches[0])) === JSON.stringify(friend))
        return true;
    } catch {
      // 核对失败和授权变化都要立即收回原来的值。
    }
    hide(contact);
    return false;
  }
  if (!friend || invalid === contact) return <p role="alert">无法核对好友授权，请刷新收件箱。</p>;
  return (
    <div className="mail-channels">
      <strong>好友联系方式</strong>
      <FriendChannels friend={friend} verify={verify} />
    </div>
  );
}

export const exchange = { list, decide, Channels, Introduction, MeetingFeedback };
