/**
 * JS 常量供生成图像等无法读取 CSS 的场景使用。浏览器通过主题 CSS 读取令牌。
 */
export const tokens = {
  primary: "#5b3df5",
  lime: "#d9f85f",
  foreground: "#13111c",
  muted: "#f7f5ff",
  mutedForeground: "#6e6c7e",
  radius: "0.75rem",
} as const;

export * from "./avatar";
export * from "./badge";
export * from "./button";
export * from "./card";
export * from "./dialog";
export * from "./illustrated-avatar";
export * from "./input";
export * from "./label";
export { cn } from "./utils";
