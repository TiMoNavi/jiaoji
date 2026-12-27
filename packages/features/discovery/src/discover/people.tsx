import { useCallback, useState } from "react";
import { ArrowUpRight, CheckCheck, CircleMinus, MessageCirclePlus } from "lucide-react";
import { errorText } from "@jiaoji/api-client";
import type { DiscoveryPerson, PersonBrief } from "@jiaoji/schema";
import { PersonDetailDialog } from "../person-detail";
import { cardTitle } from "./choices";
import { detailFor, reactTo, changed, type Reaction } from "./requests";
import { revoked, usePortrait } from "./portrait";

type CardProps = {
  event: string;
  person: DiscoveryPerson;
  review: boolean;
  inTeam: boolean;
  refresh: () => void;
};
type State = ReturnType<typeof useCard>;

function useDetail(event: string, person: DiscoveryPerson, expire: () => void) {
  const load = useCallback(
    async (id: string, recommendationId?: string) => {
      try {
        if (person.id !== id || (recommendationId && recommendationId !== person.recommendation_id))
          throw changed();
        return await detailFor(event, person);
      } catch (error) {
        if (revoked(error)) expire();
        throw error;
      }
    },
    [event, person, expire],
  );
  return load;
}

function useCard({ event, person, review }: CardProps) {
  const [hidden, hide] = useState<"skip" | "known" | "stale">();
  const [open, setOpen] = useState<"person" | "intro">();
  const [busy, working] = useState(false);
  const [error, notice] = useState("");
  const expire = useCallback(() => {
    hide("stale");
    setOpen(undefined);
  }, []);
  const load = useDetail(event, person, expire);
  async function react(reaction: Reaction) {
    if (busy || review) return;
    working(true);
    notice("");
    try {
      await reactTo(event, person, reaction);
      if (reaction === "interested") setOpen("intro");
      else hide(reaction);
    } catch (error) {
      if (revoked(error)) expire();
      else {
        setOpen(undefined);
        notice(errorText(error));
      }
    } finally {
      working(false);
    }
  }
  return { open, setOpen, load, busy, error, react, hidden, expire };
}

function About({ event, person, state }: { event: string; person: DiscoveryPerson; state: State }) {
  const portrait = usePortrait(event, person, state.expire);
  return (
    <button
      className="jd-summary"
      type="button"
      disabled={state.busy}
      onClick={() => state.setOpen("person")}
    >
      <span className="jd-who">
        <img
          ref={portrait.image}
          src={portrait.src}
          onError={portrait.reset}
          alt=""
          width={60}
          height={60}
        />
        <strong>{person.display_name}</strong>
        <span className="jd-more">
          完整主页
          <ArrowUpRight size={17} aria-hidden />
        </span>
      </span>
      <span className="jd-reason">
        <b>{cardTitle(person.kind)}</b>
        <span>{person.reason}</span>
      </span>
    </button>
  );
}
function Reactions({ state }: { state: State }) {
  const { react, busy } = state;
  return (
    <div className="jd-responses">
      <button type="button" onClick={() => react("skip")} disabled={busy}>
        <CircleMinus size={16} />
        暂不感兴趣
      </button>
      <button type="button" onClick={() => react("known")} disabled={busy}>
        <CheckCheck size={16} />
        已认识
      </button>
      <button
        type="button"
        onClick={() => react("interested")}
        disabled={busy}
        className="jd-light"
      >
        <MessageCirclePlus size={16} />
        想认识
      </button>
    </div>
  );
}

function PersonSheet({ card, state }: { card: CardProps; state: State }) {
  const { person, review, event, inTeam } = card;
  const brief: PersonBrief = {
    id: person.id,
    name: person.display_name,
    tags: [],
    tagline: "",
    recommendation_id: person.recommendation_id,
  };
  const draft =
    state.open === "intro" && !review
      ? { draft_id: person.recommendation_id, note: "" }
      : undefined;
  return (
    <PersonDetailDialog
      eventId={event}
      person={brief}
      introDraft={draft}
      actions={review ? {} : { introduce: () => void state.react("interested") }}
      load={state.load}
      onClose={() => state.setOpen(undefined)}
      returnLabel={inTeam ? "回到队伍找人" : "回到发现"}
    />
  );
}

export function PersonCard(props: CardProps) {
  const { person, event, review } = props;
  const state = useCard(props);
  if (state.hidden === "stale")
    return (
      <p className="jd-notice" role="status">
        这条推荐已失效，请重新查看。
        <button className="jd-link" onClick={props.refresh}>
          刷新
        </button>
      </p>
    );
  if (state.hidden)
    return (
      <p className="jd-notice" role="status">
        {state.hidden === "known" ? "已标记认识，本场不再推荐。" : "已跳过这个方向下的人选。"}
      </p>
    );
  return (
    <article className="jd-card" data-match={person.kind} aria-label={person.display_name}>
      <About person={person} event={event} state={state} />
      {!review && <Reactions state={state} />}
      {state.error && <p role="alert">{state.error}</p>}
      {state.open && <PersonSheet card={props} state={state} />}
    </article>
  );
}
