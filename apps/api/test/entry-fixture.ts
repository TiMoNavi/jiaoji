import type { ServiceHost } from "@jiaoji/schema";

export const urls: Record<ServiceHost, string> = {
  identity: "http://identity",
  file: "http://file",
  event: "http://event",
  agent: "http://agent",
  match: "http://match",
  profile: "http://profile",
  contact: "http://contact",
};
