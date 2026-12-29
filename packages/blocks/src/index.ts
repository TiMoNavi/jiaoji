/**
 * @jiaoji/blocks：积木的渲染、模板和（后续的）编辑器。
 * 积木的 schema 只在 @jiaoji/schema 中定义一份，这里按 type 实现对应的 render。
 * 样式：在应用入口 import "@jiaoji/blocks/styles.css"。
 */
export { PersonSheet, PersonSlip } from "./person-cards/cards";
export { ProfilePage, type ProfilePageProps } from "./profile-page";
export type { LiveContact } from "./amber/types";
export { buildPageModel, type PageModel, type Section } from "./model";
export { RENDERERS } from "./blocks";
export { defaultMediaUrl, type ContactChannel, type RenderContext } from "./context";
export { thinProfile } from "./samples/thin";
export {
  labDraftToProfile,
  type LabConversion,
  type LabFact,
  type LabLens,
  type LabState,
  type SkippedFact,
} from "./lab-adapter";
export { MEDIA_SAMPLES, SAMPLE_CHANNELS } from "./samples/media";
export { SectionPreview } from "./section-preview";
export { sampleProfile, type SampleFactSeed } from "./samples/media";
export {
  MAX_SECTIONS,
  checkComposition,
  DEFAULT_COMPOSITION,
  resolveComposition,
  normalize,
  similar,
  type CompositionConfig,
  type CompositionIssue,
  type CompositionOptions,
  type RuleId,
} from "./composition";
export { AmberPage, type AmberPageProps } from "./amber/page";
export { DEFAULT_AMBER_OPTIONS, amberIcon, toAmberData, type AmberOptions } from "./amber/adapter";
export { DEFAULT_ORDER, type AmberData, type AmberModule } from "./amber/types";
