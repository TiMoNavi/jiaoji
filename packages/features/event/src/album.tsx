"use client";

import { CloudState, PropIcon, blockProp } from "@jiaoji/web-kit/sky";
import type { EventPhotos } from "@jiaoji/schema";
import { useEffect, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import { Lightbox } from "./lightbox";
import { PhotoPost } from "./photo-post";
import { imageUrl, instancePath, plazaRequest } from "./plaza-api";
import { usePlazaRefresh } from "./plaza-refresh";
import "./plaza-surface.css";

type Photos = EventPhotos["items"];
type Group = { date: string; start: number; items: Photos };

function groupPhotos(photos: Photos) {
  const groups: Group[] = [];
  photos.forEach((photo, index) => {
    const date = new Date(photo.created_at).toLocaleDateString("zh-CN", { dateStyle: "long" });
    const last = groups.at(-1);
    if (last?.date === date) last.items.push(photo);
    else groups.push({ date, start: index, items: [photo] });
  });
  return groups;
}

type AlbumProps = { eventId: string; instanceId?: string };
function useAlbum(eventId: string, instanceId?: string) {
  const [photos, setPhotos] = useState<Photos | null>(null);
  const [error, setError] = useState("");
  const [index, setIndex] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  function refresh() {
    setError("");
    setPhotos(null);
    setIndex(null);
    setVersion((current) => current + 1);
  }
  usePlazaRefresh(eventId, refresh);
  useEffect(() => {
    const controller = new AbortController();
    const path = instancePath(`/events/${eventId}/photos`, instanceId);
    plazaRequest<EventPhotos>(path, "GET", undefined, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setPhotos(result.items);
      },
      (failure) => {
        if (!controller.signal.aborted) setError(errorText(failure));
      },
    );
    return () => controller.abort();
  }, [eventId, instanceId, version]);
  return { photos, error, index, setIndex, refresh };
}

function AlbumDay({
  group,
  urls,
  open,
}: {
  group: Group;
  urls: string[];
  open: (index: number) => void;
}) {
  return (
    <section className="pz-day">
      <h3>
        {group.date}
        <small>{group.items.length} 张</small>
      </h3>
      <ul className="pz-album">
        {group.items.map((photo, offset) => (
          <li key={photo.id}>
            <button
              type="button"
              aria-label={`查看第 ${group.start + offset + 1} 张照片`}
              onClick={() => open(group.start + offset)}
            >
              <img
                src={urls[group.start + offset]}
                width={photo.width}
                height={photo.height}
                alt=""
                loading="lazy"
              />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function EmptyAlbum({ notice }: { notice: string }) {
  return (
    <CloudState className="pz-empty" pose="card">
      {notice && <p role="status">{notice}</p>}
      <h3>相册还是空的</h3>
      <p>广场帖子里的图片会自动出现在这里。</p>
    </CloudState>
  );
}

function AlbumStatus({ error, refresh }: Pick<ReturnType<typeof useAlbum>, "error" | "refresh">) {
  if (error)
    return (
      <CloudState className="pz-note" role="alert">
        {error}{" "}
        <button className="pz-link" type="button" onClick={refresh}>
          重试
        </button>
      </CloudState>
    );
  return (
    <CloudState className="pz-note" role="status">
      正在打开相册…
    </CloudState>
  );
}

function AlbumContent(props: AlbumProps) {
  const { eventId, instanceId } = props;
  const { photos, error, index, setIndex, refresh } = useAlbum(eventId, instanceId);
  const [notice, setNotice] = useState("");
  if (!photos || error) return <AlbumStatus error={error} refresh={refresh} />;
  if (!photos.length) return <EmptyAlbum notice={notice} />;
  const urls = photos.map((photo) => imageUrl(eventId, photo.id, instanceId, true));
  const current = index === null ? undefined : photos[index];
  function removed() {
    setNotice("这张照片的原帖已不可见，相册已刷新。");
    refresh();
  }
  return (
    <div className="pz-album-page">
      {notice && <p role="status">{notice}</p>}
      <div className="pz-context">
        <PropIcon name={blockProp("album")} />
        <span>共 {photos.length} 张 · 来自本场广场，仅本场可见</span>
        <button type="button" className="pz-link" onClick={refresh}>
          刷新相册
        </button>
      </div>
      {groupPhotos(photos).map((group) => (
        <AlbumDay key={group.date} group={group} urls={urls} open={setIndex} />
      ))}
      <Lightbox
        images={index === null ? [] : urls}
        index={index ?? 0}
        onIndex={setIndex}
        onClose={() => setIndex(null)}
      >
        {current && <PhotoPost {...props} key={current.id} photo={current} onRemove={removed} />}
      </Lightbox>
    </div>
  );
}

export function Album({ eventId, instanceId }: AlbumProps) {
  return (
    <AlbumContent key={[eventId, instanceId].join("/")} eventId={eventId} instanceId={instanceId} />
  );
}
