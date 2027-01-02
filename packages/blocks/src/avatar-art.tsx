/** 默认图按矩形、圆形、方形使用产品自带的卡通头像。 */
export interface DefaultAvatarUrls {
  square: string;
  circle: string;
  rect: string;
  /** 联系面板的插画 */
  contact: string;
}
export const DEFAULT_AVATAR_URLS: DefaultAvatarUrls = {
  square: "/avatars/default-square.png",
  circle: "/avatars/default-circle.png",
  rect: "/avatars/default-rect.png",
  contact: "/avatars/default-square.png",
};
export const SMALL_DEFAULT_PORTRAIT = "/_next/image?url=%2Favatars%2Fdefault-rect.png&w=256&q=75";

export type AvatarShape = "square" | "circle" | "rect";

/** 默认卡通头像：正方形 1:1、圆形、长方形 3:4。给没有上传头像的人用，也给别的界面（评论、列表）用 */
export function DefaultAvatar({
  shape = "square",
  className,
  src,
}: {
  shape?: AvatarShape;
  className?: string;
  /** 换成别的图（联系面板的插画就是这样用的） */
  src?: string;
}) {
  const small = shape === "rect" && src === SMALL_DEFAULT_PORTRAIT;
  return (
    <span className={`default-avatar ${className ?? ""}`.trim()} data-shape={shape}>
      <img
        srcSet={small ? src : undefined}
        src={small ? DEFAULT_AVATAR_URLS.rect : (src ?? DEFAULT_AVATAR_URLS[shape])}
        onError={small ? (event) => event.currentTarget.removeAttribute("srcset") : undefined}
        alt=""
        loading={shape === "rect" ? "eager" : "lazy"}
        decoding="async"
      />
    </span>
  );
}
