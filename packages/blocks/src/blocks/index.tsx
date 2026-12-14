import { WordBlock } from "./cloud";
import { AskMe, Quote, Stack, Stats } from "./extra";
import type { ComponentType } from "react";
import type { BlockProps } from "../types";
import { About, Cover } from "./identity";
import { Experience, Featured, Projects } from "./ability";
import { Collaboration, Offers, Seeking } from "./collab";
import { Gallery, Interests } from "./personal";
import { Contact, Links, Text } from "./social";

/** 积木类型 → 渲染器。新增积木：在这里登记（06 第 6 节第 5 步） */
export const RENDERERS: Record<string, ComponentType<BlockProps>> = {
  cover: Cover,
  about: About,
  experience: Experience,
  projects: Projects,
  featured: Featured,
  offers: Offers,
  seeking: Seeking,
  collaboration: Collaboration,
  interests: Interests,
  gallery: Gallery,
  links: Links,
  contact: Contact,
  text: Text,
  stats: Stats,
  ask_me: AskMe,
  stack: Stack,
  quote: Quote,
  strengths: WordBlock,
  traits: WordBlock,
};
