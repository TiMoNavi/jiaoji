import { askForMaker, stop, swipeToMaker } from "./profile/discovery.mjs";
import { approve, defer } from "./profile/inbox.mjs";
import { request } from "./profile/requests.mjs";

export async function swipe(c) {
  await swipeToMaker(c);
}

export async function askPeople(c) {
  await askForMaker(c);
}

// 首问没找到时，可单独核对已见过的名字。两次结果分开保存，不自动再问。
export async function askSeenMember(c) {
  await askForMaker(c, true);
}

export async function confirmDirect(c) {
  await askForMaker(c, true, true);
}

export async function applyFriend(c) {
  await request(c, "partner");
}

export async function becomeFriends(c) {
  await approve(c);
}

export async function applyLater(c) {
  await request(c, "later");
}

export async function leavePending(c) {
  await defer(c);
}

export async function stopDiscovery(c) {
  await stop(c);
}

export async function meet(c) {
  await swipe(c);
  await askPeople(c);
  await applyFriend(c);
  await becomeFriends(c);
  await applyLater(c);
  await leavePending(c);
  await stopDiscovery(c);
}
