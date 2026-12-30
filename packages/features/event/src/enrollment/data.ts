import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { api } from "@jiaoji/api-client";
import type {
  RegistrationMine,
  RegistrationDraftInput,
  RegistrationDraftResult,
  RegistrationSubmitInput,
  RegistrationSubmitResult,
  RegistrationFormChange,
  RegistrationFormResult,
  RegistrationSubmissions,
  EventMember,
} from "@jiaoji/schema";

export type Participant = { eventId: string; code?: string };
const timeout = () => AbortSignal.timeout(15000);
const formPath = (eventId: string) => "/events/" + eventId + "/roster/form";
const minePath = (participant: Participant) => formPath(participant.eventId) + "/mine";

export async function fromInvite(code: string): Promise<Participant> {
  const result = await api<{ event_id: string }>(
    "/roster/lookup?code=" + encodeURIComponent(code),
    "GET",
    undefined,
    timeout(),
  );
  return { eventId: result.event_id, code };
}

export function loadMine(participant: Participant, version?: number) {
  const query = version ? "?version=" + version : "";
  return api<RegistrationMine>(
    minePath(participant) + query,
    "GET",
    undefined,
    timeout(),
    participant.code,
  );
}

export function saveDraft(participant: Participant, packet: RegistrationDraftInput) {
  return api<RegistrationDraftResult>(
    minePath(participant) + "/draft",
    "PUT",
    packet,
    timeout(),
    participant.code,
  );
}

export function retryTicket(
  last: RegistrationSubmitInput | undefined,
  packet: RegistrationDraftInput,
  confirmed: boolean,
  correctionOf?: string,
): RegistrationSubmitInput {
  if (
    last &&
    last.version === packet.version &&
    last.correction_of === correctionOf &&
    last.confirm_prefill === confirmed &&
    JSON.stringify(last.answers) === JSON.stringify(packet.answers)
  )
    return last;
  return {
    ...packet,
    submission_id: newRequestId(),
    confirm_prefill: confirmed,
    ...(correctionOf && { correction_of: correctionOf }),
  };
}

export function submitAnswers(participant: Participant, packet: RegistrationSubmitInput) {
  return api<RegistrationSubmitResult>(
    minePath(participant) + "/submit",
    "POST",
    packet,
    timeout(),
    participant.code,
  );
}

function requestTimeout(signal?: AbortSignal) {
  return signal ? AbortSignal.any([signal, timeout()]) : timeout();
}

export function loadForm(eventId: string, signal?: AbortSignal) {
  return api<RegistrationFormResult>(formPath(eventId), "GET", undefined, requestTimeout(signal));
}

export function changeForm(eventId: string, input: RegistrationFormChange, signal?: AbortSignal) {
  return api<RegistrationFormResult>(formPath(eventId), "PUT", input, requestTimeout(signal));
}

export function readResponses(eventId: string, version: number, userId?: string) {
  const query = new URLSearchParams({ version: String(version) });
  if (userId) query.set("user_id", userId);
  return api<RegistrationSubmissions>(
    formPath(eventId) + "/answers?" + query,
    "GET",
    undefined,
    timeout(),
  );
}

export function loadMembers(eventId: string) {
  return api<{ items: EventMember[] }>(
    "/events/" + eventId + "/members",
    "GET",
    undefined,
    timeout(),
  );
}

export function leaveEvent(eventId: string) {
  return api("/events/" + eventId + "/leave", "POST", undefined, timeout());
}
