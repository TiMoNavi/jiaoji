import type { ImageRef } from "@jiaoji/schema";

/**
 * 联系渠道：由联系方式服务（任务 24）按访问者的权限筛好之后传进来，**不在 profileData 里**。
 * 渲染端只负责画，不判定权限、不记录；推荐链路不读取它（D23）。
 */
export interface ContactChannel {
  id: string;
  kind: "wechat" | "feishu" | "community" | "email" | "phone" | "link" | "other";
  label: string;
  /** 二维码图片（微信、飞书、社群）。没有图时用示意占位 */
  qr?: ImageRef;
  /** 文本形式的联系方式（邮箱、手机号） */
  value?: string;
  href?: string;
  note?: string;
}

/** 渲染所需的外部信息。服务端组件不能用 React Context，所以逐层传 props。 */
export interface RenderContext {
  owner: { displayName: string; handle?: string; avatar?: ImageRef };
  /** mediaId → 图片地址。正式环境指向我们自己的媒体服务，公开页不引用第三方地址（03 §4.2） */
  mediaUrl: (mediaId: string) => string;
  /** 本人视图：草稿内容会被标出来 */
  ownerView: boolean;
  /** 还不知道本人的名字（占位名） */
  unnamed: boolean;
  /** 已按访问者权限筛过的联系渠道；空数组 = 这位访客看不到任何渠道 */
  channels: ContactChannel[];
}

export const defaultMediaUrl = (mediaId: string) => `/media/${mediaId}`;

/** 访谈还没问到名字时的占位名。渲染端据此不把它当标题用 */
export const UNNAMED_OWNER = "（访谈中的你）";
