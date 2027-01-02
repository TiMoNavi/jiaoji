/**
 * 画像领域服务（任务 21）：事实、草稿、版本、确认、发布。
 *
 * - 草稿 = facts 表里没撤回的事实 + layouts 表最新一版版式；每次写入都落一版新的 layouts，版本号就是 draft_version。
 * - AI 只能写草稿（profile.propose）。把事实变成“已确认”只有三条路：本人在卡片上点选（pick）、点“对”（confirm）、自己在界面上改（userEdit）。
 *   模型自己调用 confirm / pick 时，必须是本人在卡片之后回过话。
 * - 发布 = 冻结一组事实修订号 + 一个版式修订号；发布只能由本人点击，没有 AI 工具。
 * - 联系方式永远不进事实（D23）：写入时拦下，让本人去联系方式面板填。
 */

export { type Card, type ProposeContext, type ServiceOptions } from "./service/types";
export { publicationDate, unpublish } from "./service/publication-status";
export { createProfileService, type ProfileService } from "./service/create";
