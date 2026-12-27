export type Query = Record<string, string | string[] | undefined>;
export type Tab = "incoming" | "outgoing" | "contacts";
export type ListScope = { eventId?: string; grantId?: string; tab?: Tab };
export type Introduction = { eventId: string; targetId: string; recommendationId?: string };
type Route =
  ({ type: "list" } & ListScope) | ({ type: "compose" } & Introduction) | { type: "invalid" };

export function validId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

export function readRoute(query: Query): Route {
  const { event_id, grant_id, target_id, recommendation_id, tab } = query;
  const invalid = { type: "invalid" } as const;
  if (tab !== undefined && tab !== "incoming" && tab !== "outgoing" && tab !== "contacts")
    return invalid;
  if (event_id !== undefined && !validId(event_id)) return invalid;
  if (grant_id !== undefined && !validId(grant_id)) return invalid;
  if (recommendation_id !== undefined && !validId(recommendation_id)) return invalid;
  const eventId = event_id?.toLowerCase();
  if (target_id === undefined) {
    if (recommendation_id) return invalid;
    return { type: "list", eventId, grantId: grant_id?.toLowerCase(), tab };
  }
  if (!eventId || !validId(target_id) || grant_id || tab) return invalid;
  return {
    type: "compose",
    eventId,
    targetId: target_id.toLowerCase(),
    recommendationId: recommendation_id?.toLowerCase(),
  };
}
