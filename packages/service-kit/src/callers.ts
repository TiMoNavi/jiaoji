/** 每个凭据对应一个进程。目标按模块区分，未列出的业务方法一律不放行。 */
import { SERVICE_HOSTS, type ServiceHost, type ServiceModule } from "@jiaoji/schema/service-groups";
export type ServiceName = ServiceModule | "api";
type Outgoing = Partial<Record<ServiceModule, readonly string[]>>;
const identity = ["authenticate", "cards", "isDeleting"] as const;

const rights: Record<ServiceHost | "api", Outgoing> = {
  identity: {},
  file: { identity },
  event: {
    identity: [...identity, "digest", "verified"],
    onboarding: ["onboarding", "saveOnboarding"],
    file: [
      "reserve",
      "upload",
      "inspect",
      "complete",
      "cancel",
      "list",
      "link",
      "remove",
      "removeScope",
    ],
  },
  contact: {
    identity,
    event: ["gates"],
    signup: ["roster", "memberships"],
    notify: ["deliveryCandidate", "settleDelivery"],
  },
  profile: {
    identity: [...identity, "byHandle", "defaultMatchConsent", "matchConsented"],
    file: ["savePhoto", "checkPhotos", "readPhoto"],
    material: ["texts", "digest", "avatarImage"],
    event: ["context"],
    signup: ["currentEvent", "standing", "activeMembers", "sharedEvent"],
    contact: ["connected"],
  },
  match: {
    identity,
    event: ["gates", "context", "retentionDue"],
    signup: ["roster", "membership", "standing", "matchEvent", "memberships", "counts"],
    activity: ["publicationTargets", "cards", "teamContext", "pool", "projects", "attendance"],
    roster: ["cleanup"],
    profile: ["matchEvidence", "matchPage", "publishedAt", "publishedUserIds"],
    contact: ["pendingIntroductions", "incomingSource", "meetingSource"],
  },
  agent: {
    identity,
    event: ["gates", "retentionDue", "chatAccess", "createChatDraft", "chat"],
    signup: ["matchEvent", "currentEvent", "standing"],
    activity: ["enabledKinds", "creationSource", "automationAccess"],
    material: ["avatarImage"],
    profile: ["interviewSelection", "storySources", "publishedUserIds", "ownDraftExcerpt"],
    match: ["sessionVisible", "applicationFacts", "skillChart"],
  },
  api: {
    identity: [
      "authenticate",
      "cards",
      "byHandle",
      "account",
      "rename",
      "avatar",
      "saveAvatar",
      "removeAvatar",
    ],
    agent: ["find"],
    material: ["avatarImage"],
    event: ["memberHome"],
    activity: ["home", "report"],
    signup: [
      "membership",
      "sharedEvent",
      "standing",
      "report",
      "roster",
      "join",
      "members",
      "people",
    ],
    notify: ["summary", "targets", "page", "open"],
    roster: ["summary", "reconciliation"],
    assistant: ["matchEnabled"],
    profile: ["home", "publishedSummary", "publishedAt", "publishedUserIds", "unpublish"],
    match: ["feedbackSummary", "recommendationSource"],
    contact: [
      "pending",
      "introductions",
      "list",
      "add",
      "update",
      "remove",
      "visibleTo",
      "contactSection",
      "confirmRead",
      "contactImage",
      "qrSettings",
      "setQrAudience",
      "qrStatus",
      "saveQr",
      "removeQr",
      "submitIntroduction",
      "notificationTarget",
      "availableIntroductions",
    ],
  },
};

const clients = ["api", ...SERVICE_HOSTS] as const;
const methods: Partial<Record<ServiceName, Outgoing>> = rights;
export const SERVICE_CALLS: Record<string, readonly string[]> = Object.fromEntries(
  clients.map((client) => [
    client,
    [...Object.keys(rights[client]), ...(client === "agent" ? ["tools"] : [])].sort(),
  ]),
);

const toolProviders: ServiceName[] = ["material", "profile", "event", "activity", "match"];
export function allowedCallers(callee: ServiceName, kind: "api" | "tools"): ServiceName[] {
  if (kind === "tools") return toolProviders.includes(callee) ? ["agent"] : [];
  if (callee === "api") return [];
  return clients.filter((client) => rights[client][callee]?.length);
}

export function permitted(self: ServiceName, name: ServiceName, method?: string) {
  return self !== "api" && !!method && methods[name]?.[self]?.includes(method) === true;
}
