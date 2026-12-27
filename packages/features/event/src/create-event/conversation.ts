import { api, ApiFailure } from "@jiaoji/api-client";
import { readOwnedEvent } from "./response";

export async function previewFor(conversation: string, signal: AbortSignal) {
  try {
    const response = await api(
      `/events/by-conversation/${encodeURIComponent(conversation)}`,
      "GET",
      undefined,
      AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    );
    return readOwnedEvent(response);
  } catch (failure) {
    if (failure instanceof ApiFailure && failure.code === "not_found") return null;
    throw failure;
  }
}

export async function answerProposal(
  event: string,
  conversation: string,
  id: string,
  apply: boolean,
) {
  const response = await api(
    `/events/${event}/conversation/${encodeURIComponent(conversation)}/review`,
    "POST",
    { id, apply },
    AbortSignal.timeout(15000),
  );
  return readOwnedEvent(response, event);
}
