/**
 * 默认头像图片加载失败时显示的兜底图。中性的 2D 低分辨率像素风：戴针织帽、穿连帽衫，没有性别和年龄暗示。
 * 画布是 30×40 的像素网格（3:4），只用色块拼成，没有渐变和外部图片。
 * 方形 / 圆形的头像框取画布上半部分（`crop="square"`），长方形取整幅（`crop="tall"`）。
 * 由 scratchpad 里的生成脚本画出，要改样子就改脚本再重新生成，不要手改下面的路径。
 */
export function PixelAvatar({
  crop = "square",
  className,
}: {
  crop?: "square" | "tall";
  className?: string;
}) {
  return (
    <svg
      className={className}
      data-placeholder="avatar"
      viewBox={crop === "tall" ? "0 0 30 40" : "0 4 30 30"}
      preserveAspectRatio="xMidYMid slice"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="30" height="40" fill="#f6efdd" />
      <path
        fill="#f1c363"
        d="M11 3h2v1h-2zM10 4h1v1h-1zM8 5h1v1h-1zM7 6h2v1h-2zM7 7h1v1h-1zM7 8h1v1h-1z"
      />
      <path
        fill="#e3a63f"
        d="M13 3h3v1h-3zM11 4h1v1h-1zM13 4h2v1h-2zM16 4h2v1h-2zM10 5h2v1h-2zM13 5h2v1h-2zM16 5h2v1h-2zM19 5h1v1h-1zM10 6h2v1h-2zM13 6h2v1h-2zM16 6h2v1h-2zM19 6h2v1h-2zM8 7h1v1h-1zM10 7h2v1h-2zM13 7h2v1h-2zM16 7h2v1h-2zM19 7h2v1h-2zM8 8h1v1h-1zM10 8h2v1h-2zM13 8h2v1h-2zM16 8h2v1h-2zM19 8h2v1h-2zM7 10h2v1h-2zM10 10h2v1h-2zM13 10h2v1h-2zM16 10h2v1h-2zM19 10h2v1h-2zM7 11h2v1h-2zM10 11h2v1h-2zM13 11h2v1h-2zM16 11h2v1h-2zM19 11h2v1h-2z"
      />
      <path
        fill="#c98a2b"
        d="M16 3h3v1h-3zM9 4h1v1h-1zM12 4h1v1h-1zM15 4h1v1h-1zM19 4h2v1h-2zM9 5h1v1h-1zM12 5h1v1h-1zM15 5h1v1h-1zM18 5h1v1h-1zM20 5h1v1h-1zM9 6h1v1h-1zM12 6h1v1h-1zM15 6h1v1h-1zM18 6h1v1h-1zM22 6h1v1h-1zM9 7h1v1h-1zM12 7h1v1h-1zM15 7h1v1h-1zM18 7h1v1h-1zM22 7h1v1h-1zM6 8h1v1h-1zM9 8h1v1h-1zM12 8h1v1h-1zM15 8h1v1h-1zM18 8h1v1h-1zM21 8h3v1h-3zM6 9h1v1h-1zM8 9h1v1h-1zM10 9h1v1h-1zM12 9h1v1h-1zM14 9h1v1h-1zM16 9h1v1h-1zM18 9h1v1h-1zM20 9h1v1h-1zM22 9h1v1h-1zM6 10h1v1h-1zM9 10h1v1h-1zM12 10h1v1h-1zM15 10h1v1h-1zM18 10h1v1h-1zM21 10h3v1h-3zM6 11h1v1h-1zM9 11h1v1h-1zM12 11h1v1h-1zM15 11h1v1h-1zM18 11h1v1h-1zM21 11h3v1h-3zM6 12h1v1h-1zM9 12h1v1h-1zM12 12h1v1h-1zM15 12h1v1h-1zM18 12h1v1h-1zM21 12h1v1h-1z"
      />
      <path
        fill="#a86f1f"
        d="M18 4h1v1h-1zM21 5h1v1h-1zM21 6h1v1h-1zM21 7h1v1h-1zM7 9h1v1h-1zM9 9h1v1h-1zM11 9h1v1h-1zM13 9h1v1h-1zM15 9h1v1h-1zM17 9h1v1h-1zM19 9h1v1h-1zM21 9h1v1h-1zM23 9h1v1h-1zM7 12h2v1h-2zM10 12h2v1h-2zM13 12h2v1h-2zM16 12h2v1h-2zM19 12h2v1h-2zM22 12h2v1h-2z"
      />
      <path
        fill="#a8743f"
        d="M6 13h1v1h-1zM8 13h4v1h-4zM13 13h4v1h-4zM18 13h3v1h-3zM7 14h4v1h-4zM12 14h2v1h-2zM17 14h4v1h-4zM6 15h4v1h-4zM14 15h1v1h-1zM19 15h1v1h-1zM6 16h3v1h-3zM6 17h2v1h-2zM6 18h1v1h-1zM8 25h1v1h-1zM8 26h1v1h-1zM20 26h1v1h-1z"
      />
      <path
        fill="#86582f"
        d="M7 13h1v1h-1zM12 13h1v1h-1zM17 13h1v1h-1zM21 13h3v1h-3zM6 14h1v1h-1zM11 14h1v1h-1zM16 14h1v1h-1zM21 14h3v1h-3zM10 15h1v1h-1zM15 15h1v1h-1zM20 15h4v1h-4zM21 16h3v1h-3zM22 17h2v1h-2zM7 18h1v1h-1zM22 18h2v1h-2zM6 19h1v1h-1zM23 19h1v1h-1zM6 22h2v1h-2zM22 22h2v1h-2zM7 23h1v1h-1zM22 23h1v1h-1zM7 24h1v1h-1zM22 24h1v1h-1zM21 25h1v1h-1zM9 26h1v1h-1zM21 26h1v1h-1z"
      />
      <path
        fill="#f5c79c"
        d="M14 14h2v1h-2zM11 15h3v1h-3zM16 15h3v1h-3zM9 16h12v1h-12zM8 17h14v1h-14zM8 18h14v1h-14zM7 19h4v1h-4zM12 19h6v1h-6zM19 19h4v1h-4zM6 20h5v1h-5zM12 20h6v1h-6zM19 20h5v1h-5zM7 21h16v1h-16zM8 22h1v1h-1zM11 22h3v1h-3zM16 22h3v1h-3zM21 22h1v1h-1zM8 23h1v1h-1zM11 23h1v1h-1zM13 23h4v1h-4zM18 23h1v1h-1zM21 23h1v1h-1zM8 24h5v1h-5zM17 24h5v1h-5zM9 25h12v1h-12zM11 27h8v1h-8zM12 28h6v1h-6zM11 29h8v1h-8zM12 30h6v1h-6z"
      />
      <path fill="#35282a" d="M11 19h1v1h-1zM18 19h1v1h-1zM11 20h1v1h-1zM18 20h1v1h-1z" />
      <path
        fill="#e8aa80"
        d="M6 21h1v1h-1zM23 21h1v1h-1zM14 22h2v1h-2zM10 26h10v1h-10zM13 31h4v1h-4z"
      />
      <path fill="#ee9c8a" d="M9 22h2v1h-2zM19 22h2v1h-2zM9 23h2v1h-2zM19 23h2v1h-2z" />
      <path fill="#d17b68" d="M12 23h1v1h-1zM17 23h1v1h-1zM13 24h4v1h-4z" />
      <path
        fill="#6aa5b4"
        d="M7 27h4v1h-4zM6 28h6v1h-6zM6 29h5v1h-5zM7 30h5v1h-5zM8 31h3v1h-3zM12 31h1v1h-1zM5 32h1v1h-1zM9 32h2v1h-2zM12 32h1v1h-1zM4 33h1v1h-1zM3 34h1v1h-1zM2 35h1v1h-1zM1 36h1v1h-1zM1 37h1v1h-1zM1 38h1v1h-1zM1 39h1v1h-1z"
      />
      <path
        fill="#3a7487"
        d="M19 27h4v1h-4zM18 28h6v1h-6zM19 29h5v1h-5zM18 30h6v1h-6zM17 31h1v1h-1zM19 31h6v1h-6zM17 32h1v1h-1zM19 32h2v1h-2zM22 32h3v1h-3zM23 33h3v1h-3zM5 34h1v1h-1zM24 34h3v1h-3zM5 35h1v1h-1zM24 35h4v1h-4zM5 36h1v1h-1zM24 36h1v1h-1zM26 36h3v1h-3zM4 37h1v1h-1zM25 37h4v1h-4zM4 38h1v1h-1zM25 38h4v1h-4zM4 39h1v1h-1zM25 39h4v1h-4z"
      />
      <path
        fill="#4c8c9e"
        d="M6 30h1v1h-1zM5 31h3v1h-3zM6 32h3v1h-3zM13 32h4v1h-4zM21 32h1v1h-1zM5 33h3v1h-3zM22 33h1v1h-1zM4 34h1v1h-1zM6 34h5v1h-5zM12 34h6v1h-6zM19 34h5v1h-5zM3 35h2v1h-2zM6 35h5v1h-5zM12 35h6v1h-6zM19 35h5v1h-5zM2 36h3v1h-3zM6 36h5v1h-5zM12 36h6v1h-6zM19 36h5v1h-5zM25 36h1v1h-1zM2 37h2v1h-2zM5 37h6v1h-6zM12 37h6v1h-6zM19 37h6v1h-6zM2 38h2v1h-2zM5 38h6v1h-6zM12 38h6v1h-6zM19 38h6v1h-6zM2 39h2v1h-2zM5 39h20v1h-20z"
      />
      <path
        fill="#e9dfc4"
        d="M11 31h1v1h-1zM18 31h1v1h-1zM11 32h1v1h-1zM18 32h1v1h-1zM11 33h1v1h-1zM18 33h1v1h-1zM11 34h1v1h-1zM18 34h1v1h-1zM11 35h1v1h-1zM18 35h1v1h-1zM11 36h1v1h-1zM18 36h1v1h-1z"
      />
      <path fill="#2f5d6e" d="M8 33h3v1h-3zM12 33h6v1h-6zM19 33h3v1h-3z" />
      <path
        fill="#efe6cf"
        d="M0 36h1v1h-1zM29 36h1v1h-1zM0 37h1v1h-1zM29 37h1v1h-1zM0 38h1v1h-1zM29 38h1v1h-1zM0 39h1v1h-1zM29 39h1v1h-1z"
      />
      <path fill="#c9bd9c" d="M11 37h1v1h-1zM18 37h1v1h-1zM11 38h1v1h-1zM18 38h1v1h-1z" />
    </svg>
  );
}

/**
 * 默认卡通头像图片位置（apps/app/public/avatars/ 下，三种尺寸各一张）和联系面板的“Hi!”插画。
 * 图片文件不在这个包里：页面通过地址引用，换图只要换文件；也可以在渲染选项里传别的地址。
 * 像素小人垫在图片下方，图片尚未就绪或加载失败时会露出来。
 */
export interface DefaultAvatarUrls {
  square: string;
  circle: string;
  rect: string;
  /** 联系面板里的插画（挥手 Hi!） */
  contact: string;
}
export const DEFAULT_AVATAR_URLS: DefaultAvatarUrls = {
  square: "/avatars/default-square.png",
  circle: "/avatars/default-circle.png",
  rect: "/avatars/default-rect.png",
  contact: "/avatars/contact-hi.png",
};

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
  return (
    <span className={`default-avatar ${className ?? ""}`.trim()} data-shape={shape}>
      <PixelAvatar crop={shape === "rect" ? "tall" : "square"} />
      <img src={src ?? DEFAULT_AVATAR_URLS[shape]} alt="" loading="lazy" decoding="async" />
    </span>
  );
}
