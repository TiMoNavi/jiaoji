"use client";

/** 相册：广场里大家发过的图片，新的在前。点开看大图。 */
import type { EventPhotos } from "@jiaoji/schema";
import { useEffect, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { Lightbox } from "./lightbox";
import { imageUrl } from "./plaza-api";

function useAlbum(eventId: string) {
  const [photos, setPhotos] = useState<EventPhotos["items"] | null>(null);
  const [error, setError] = useState("");
  const [viewing, setViewing] = useState<{ images: string[]; index: number }>({
    images: [],
    index: 0,
  });

  useEffect(() => {
    api<EventPhotos>(`/events/${eventId}/photos`).then(
      (result) => setPhotos(result.items),
      (failure) => setError(errorText(failure)),
    );
  }, [eventId]);
  return { photos, error, viewing, setViewing };
}

function EmptyAlbum() {
  return (
    <div className="pz-empty">
      <b aria-hidden="true">🖼️</b>
      <h3>相册还是空的</h3>
      <p>在广场发帖时加上图片，它们会自动汇集到这里。</p>
    </div>
  );
}

export function Album({ eventId }: { eventId: string }) {
  const { photos, error, viewing, setViewing } = useAlbum(eventId);
  if (error)
    return (
      <p className="pz-note" role="alert">
        {error}
      </p>
    );
  if (!photos) return <p className="pz-note">正在打开相册…</p>;
  if (photos.length === 0) return <EmptyAlbum />;
  const urls = photos.map((photo) => imageUrl(eventId, photo.id));
  return (
    <>
      <ul className="pz-album">
        {photos.map((photo, index) => (
          <li key={photo.id}>
            <button
              type="button"
              aria-label={`查看第 ${index + 1} 张照片`}
              onClick={() => setViewing({ images: urls, index })}
            >
              <img src={urls[index]} alt="" loading="lazy" />
            </button>
          </li>
        ))}
      </ul>
      <Lightbox
        images={viewing.images}
        index={viewing.index}
        onIndex={(index) => setViewing((current) => ({ ...current, index }))}
        onClose={() => setViewing({ images: [], index: 0 })}
      />
    </>
  );
}
