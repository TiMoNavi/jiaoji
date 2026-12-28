import { useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { PersonSlip } from "@jiaoji/blocks";
import { EventProfileDialog, useReviewedPeer } from "@jiaoji/web-kit/contacts";
import { asPeer, canIntroduce, loadAuthorized, type Source } from "./person-access";
import { Introduction } from "./introduction";
import { briefAvatar, briefLabels, briefText, type PeopleActions } from "./person-summary";
import { Explanation } from "./comparison";
import { EventActions } from "./person-event";
import "./people.css";

export type DialogProps = Source & {
  onUnavailable?: (error: unknown) => void;
  onAccepted?: (id: string) => void;
  preview?: ReactNode;
  returnLabel?: string;
  actionSlot?: ReactNode;
  focus?: string;
  application?: true;
  // 历史对话只兼容打开申请窗的意图，不复用聊天里的旧稿。
  introDraft?: { draft_id: string; note: string };
  savedDraft?: { draft_id: string; note: string };
  onClose: () => void;
  actions: Pick<PeopleActions, "introduce">;
};

function Preview({ props }: { props: DialogProps }) {
  const { person, eventId, preview } = props;
  if (preview) return preview;
  return (
    <div className="pp-initial">
      <PersonSlip
        name={briefText(person.name) || "本场成员"}
        avatar={briefAvatar(person, eventId)}
        tagline={briefText(person.tagline)}
        tags={briefLabels(person, eventId)}
      />
    </div>
  );
}

function Start({ props }: { props: DialogProps }) {
  const { actionSlot, actions, person } = props;
  if (actionSlot !== undefined) return actionSlot;
  const { introduce } = actions;
  if (!introduce || !canIntroduce(props)) return null;
  return (
    <button type="button" className="pp-btn pp-btn-primary" onClick={() => introduce(person)}>
      想认识 <ArrowRight size={17} />
    </button>
  );
}

function useProfile(props: DialogProps) {
  const [friendId, found] = useState<string>();
  const ref = asPeer(props);
  // 刚通过的申请可能立即结束这条推荐。好友用自己的同场身份重新核对。
  const peer = useReviewedPeer(
    friendId
      ? {
          ref: { eventId: ref.eventId, targetId: ref.targetId },
          expected: { kind: "friend", id: friendId },
        }
      : {
          ref,
          read: (signal) => loadAuthorized(props, signal),
          failed: props.onUnavailable,
        },
  );
  function accepted(id: string) {
    if (props.onAccepted) props.onAccepted(id);
    else found(id);
  }
  return { peer, accepted };
}

function DetailSheet(props: DialogProps) {
  const { peer, accepted } = useProfile(props);
  const { state } = peer;
  const actions = state.status === "ready" && (
    <EventActions source={props} relation={state.relation} accepted={accepted} refresh={peer.retry}>
      <div className="pp">
        <Start props={props} />
      </div>
    </EventActions>
  );
  return (
    <EventProfileDialog
      peer={peer}
      onClose={props.onClose}
      initial={<Preview props={props} />}
      actions={actions}
    >
      {state.status === "ready" && (
        <div className="pp">
          <Explanation detail={state.profile} />
        </div>
      )}
    </EventProfileDialog>
  );
}

export function PersonDetailDialog(props: DialogProps) {
  const key = [props.eventId, props.person.id, props.person.recommendation_id].join("/");
  const application = props.application || !!props.introDraft;
  if (application && props.actions.introduce && canIntroduce(props))
    return <Introduction key={key} source={props} close={props.onClose} />;
  return <DetailSheet key={key} {...props} />;
}
