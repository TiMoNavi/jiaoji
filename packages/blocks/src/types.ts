import type { z } from "zod";
import type {
  aboutBlock,
  askMeBlock,
  quoteBlock,
  stackBlock,
  strengthsBlock,
  traitsBlock,
  statsBlock,
  collaborationBlock,
  coverBlock,
  experienceBlock,
  featuredBlock,
  galleryBlock,
  interestsBlock,
  linksBlock,
  offersBlock,
  projectsBlock,
  seekingBlock,
  textBlock,
  contactBlock,
  ProfileFact as Fact,
  LayoutNode,
} from "@jiaoji/schema";
import type { RenderContext } from "./context";
import type { PageModel, Section } from "./model";

type Item<B extends { item: z.ZodType | null }> = z.infer<NonNullable<B["item"]>>;
type Props<B extends { props: z.ZodType }> = z.infer<B["props"]>;

export type CoverItem = Item<typeof coverBlock>;
export type AboutItem = Item<typeof aboutBlock>;
export type ExperienceItem = Item<typeof experienceBlock>;
export type ProjectItem = Item<typeof projectsBlock>;
export type FeaturedItem = Item<typeof featuredBlock>;
export type OfferItem = Item<typeof offersBlock>;
export type SeekingItem = Item<typeof seekingBlock>;
export type CollaborationItem = Item<typeof collaborationBlock>;
export type InterestItem = Item<typeof interestsBlock>;
export type GalleryItem = Item<typeof galleryBlock>;
export type LinkItem = Item<typeof linksBlock>;
export type TextItem = Item<typeof textBlock>;
export type StatsItem = Item<typeof statsBlock>;
export type AskMeItem = Item<typeof askMeBlock>;
export type StackItem = Item<typeof stackBlock>;
export type QuoteItem = Item<typeof quoteBlock>;
export type WordItem = Item<typeof strengthsBlock> | Item<typeof traitsBlock>;

export type CoverProps = Props<typeof coverBlock>;
export type ContactProps = Props<typeof contactBlock>;
export type AboutProps = Props<typeof aboutBlock>;
export type ExperienceProps = Props<typeof experienceBlock>;

/** 每个积木渲染器收到的东西 */
export interface BlockProps {
  section: Section;
  model: PageModel;
  ctx: RenderContext;
  /** 栏目的变体（版式里没写时用积木的第一个变体） */
  variant: string;
  /** 版式里没有显式指定变体：渲染器可以按照片情况、条数自动选版式 */
  auto: boolean;
  /** 访问节点原始 props（已校验过） */
  props: LayoutNode["props"];
}

export type { Fact };
