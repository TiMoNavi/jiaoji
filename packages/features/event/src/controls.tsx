import type { ComponentProps } from "react";

/**
 * 活动页的输入框和标签。原来用 @jiaoji/ui（Tailwind 类），活动页并进原型的产品布局后没有 Tailwind，
 * 改成纯 CSS 类，样式在 event.css 的“表单”一节，跟原型的输入框一个风格。
 */
export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input {...props} className={className ? `ap-input ${className}` : "ap-input"} />;
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  return <label {...props} className={className ? `ap-label ${className}` : "ap-label"} />;
}
