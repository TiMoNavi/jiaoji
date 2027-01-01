import { visitorFallback, visitorPhoto } from "@jiaoji/api-client";
import { Uuid, type ProfileData } from "@jiaoji/schema";
import { SMALL_DEFAULT_AVATAR } from "@jiaoji/web-kit/lib/me";

type CardProfile = Pick<ProfileData, "owner" | "meta">;

// 名单不携带照片或授权。只使用点开这个人后，已发布主页为当前访问者返回的地址。
export function memberPhoto(handle?: string | null, page?: CardProfile) {
  const image = page?.owner.avatar;
  if (!handle || page?.owner.handle !== handle || !page.meta.publishedNo || !image?.src)
    return visitorFallback;
  const { src, mediaId } = image;
  const { view } = page.meta;
  if (!view) return visitorFallback;
  if (
    view === "owner" &&
    Uuid.safeParse(mediaId).success &&
    src === "/api/me/profile/media/" + mediaId
  )
    return src;

  const [base, eventId] = src.split("?event_id=");
  if (view === "event" && mediaId && eventId === undefined) return visitorFallback;
  if (
    eventId !== undefined &&
    ((view !== "event" && view !== "connected") ||
      !mediaId ||
      !Uuid.safeParse(eventId).success ||
      src !== base + "?event_id=" + eventId)
  )
    return visitorFallback;
  const allowed = visitorPhoto(base);
  return allowed?.handle === handle && allowed.mediaId === mediaId ? src : visitorFallback;
}

export function restorePortrait(image: Pick<HTMLImageElement, "src" | "getAttribute">) {
  if (image.getAttribute("src") !== visitorFallback) image.src = visitorFallback;
}

type MemberPortraitProps = {
  size: number;
  className?: string;
  handle?: string | null;
  page?: CardProfile | null;
};

export function MemberPortrait({ size, className, handle, page }: MemberPortraitProps) {
  const src = memberPhoto(handle, page ?? undefined);
  return (
    <img
      key={src}
      alt=""
      className={className}
      srcSet={src === visitorFallback ? SMALL_DEFAULT_AVATAR : undefined}
      src={src}
      width={size}
      height={size}
      style={{ flex: "none", objectFit: "cover", borderRadius: "50%" }}
      draggable={false}
      onError={(event) => restorePortrait(event.currentTarget)}
    />
  );
}
