import { useCallback, useContext, useMemo, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import { FindNavigation, prepareFind } from "../find-handoff";
import { useSwipeRequests } from "../swipe";
import { canTalk } from "./choices";
import { useDeparture, useSkipDeparture } from "./departure";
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
  const navigate = useContext(FindNavigation);
  const planet = useCallback(
    (query?: string) => {
      if (!talk || !page.reader || document.hidden) return false;
      try {
        navigate(prepareFind(event, page.reader, query, discoverLink(page.route)));
        return true;
      } catch (error) {
        notify(errorText(error));
        return false;
      }
    },
    [event, page.reader, page.route, talk, notify, navigate],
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
  const navigation = useNavigation(props, hand, requests, drawer);
  return {
    ...props,
    ...moves(requests, hand),
    event,
    people,
    drawer,
    showDrawer,
    mail,
    hand,
    requests,
    ...navigation,
  };
}
function useNavigation(
  props: DeckProps,
  hand: ReturnType<typeof useHand>,
  requests: ReturnType<typeof useSwipeRequests>,
  drawer: boolean,
) {
  const { go, follow, dialog } = useDeparture(requests);
  const { talk, planet } = usePlanet(props.page, hand.notify);
  const skips = useSkipDeparture(hand, props.page.route, drawer || requests.busy, props.refresh);
  return {
    follow,
    departure: dialog || skips.dialog,
    talk,
    refresh: () => go(() => skips.leave(props.refresh)),
    select: (route: Ready["route"]) => go(() => props.select(route)),
    planet: (query?: string) => go(() => skips.leave(() => planet(query))),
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
