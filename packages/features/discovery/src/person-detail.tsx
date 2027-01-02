import type { ReactNode } from "react";
import { PersonSlip } from "@jiaoji/blocks";
import { EventProfileDialog } from "@jiaoji/web-kit/contacts";
import { canIntroduce, type Source } from "./person-access";
import { Introduction } from "./introduction";
import { briefAvatar, briefLabels, briefText, type PeopleActions } from "./person-summary";
import { Explanation } from "./comparison";
import { useEventPeer } from "./person-event";
import "./people.css";

export type DialogProps = Source & {
  onUnavailable?: (error: unknown) => void;
  onChange?: () => void;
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

function DetailSheet(props: DialogProps) {
  const peer = useEventPeer(props);
  const { state } = peer;
  return (
    <EventProfileDialog
      peer={peer}
      onClose={props.onClose}
      initial={<Preview props={props} />}
      extra={props.actionSlot}
      onChange={props.onChange}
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
