import type { DiscoveryPerson } from "@jiaoji/schema";

export const gracePeriod = 4_000;

type Waiting = {
  person: DiscoveryPerson;
  send: (person: DiscoveryPerson) => void;
  timer: ReturnType<typeof setTimeout>;
};

// 先取走再提交。连刷切人和计时器到点即使相邻执行，也只触发一次请求。
export function swipeDelay() {
  let waiting: Waiting | undefined;
  function clear() {
    const previous = waiting;
    if (previous) clearTimeout(previous.timer);
    waiting = undefined;
    return previous?.person;
  }
  function flush() {
    const send = waiting?.send;
    const person = clear();
    if (person) send?.(person);
  }
  function start(person: DiscoveryPerson, send: Waiting["send"]) {
    if (waiting?.person.id === person.id) return false;
    flush();
    waiting = { person, send, timer: setTimeout(flush, gracePeriod) };
    return true;
  }
  return { start, flush, clear };
}
