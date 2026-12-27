import { useCallback, useMemo, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import { prepareFind } from "../find-handoff";
import { useSwipeRequests } from "../swipe";
import { canTalk } from "./choices";
import { discoverLink } from "./route";
import type { Navigation } from "./entry";
import type { Ready } from "./load";
import { peopleOf, useHand } from "./hand";
import { useMail, type InboxSlot } from "./mail";

export type DeckProps = Navigation & InboxSlot & { page: Ready };
export type Desk = ReturnType<typeof useDeck>;

function usePlanet(page: Ready, notify: (text: string) => void) {
  const event = page.route.event;
  const talk = canTalk(page.home);
  const planet = useCallback(
    (query?: string) => {
      if (!talk || !page.reader) return;
      try {
        location.assign(prepareFind(event, page.reader, query, discoverLink(page.route)));
      } catch (error) {
        notify(errorText(error));
      }
    },
    [event, page.reader, page.route, talk, notify],
  );
  return { talk, planet };
}
export function useDeck(props: DeckProps) {
  const { page } = props;
  const event = page.route.event;
  const [drawer, showDrawer] = useState(false);
  const people = useMemo(() => peopleOf(page), [page.feed]);
  const mail = useMail(event, !!page.reader);
  const hand = useHand(page, people, mail.items?.outgoing);
  const requests = useSwipeRequests({
    event,
    onUndo: hand.undo,
    onChanged: mail.refresh,
    onAdvance: hand.next,
    onExpired: (id) => {
      if (hand.person?.id === id) hand.expire();
      else hand.notify("这条推荐已失效，请查看其他人。");
    },
  });
  const search = usePlanet(page, hand.notify);
  async function refresh() {
    await hand.commitSkip();
    props.refresh();
  }
  const actions = { refresh, ...moves(requests, hand) };
  return {
    ...props,
    ...actions,
    event,
    people,
    drawer,
    showDrawer,
    mail,
    hand,
    requests,
    ...search,
  };
}
function moves(requests: ReturnType<typeof useSwipeRequests>, hand: ReturnType<typeof useHand>) {
  return {
    previous: () => {
      if (!requests.undo()) hand.unskip();
    },
    skip: () => {
      requests.flush();
      hand.skip();
    },
  };
}
