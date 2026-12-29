/** 展示顺序、文字与图片的区别均来自同一份说明。种类用作路径的一段，不存放个人资料。 */
export const CONTACT_METHODS = [
  { format: "text", kind: "wechat_id", name: "微信号", shortName: "微信" },
  { format: "text", kind: "phone", name: "手机号", shortName: "电话" },
  { format: "text", kind: "email", name: "邮箱", shortName: "邮箱" },
  { format: "qr", kind: "wechat", name: "微信二维码" },
  { format: "qr", kind: "social", name: "社交媒体二维码" },
] as const;
