import { useEffect, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { ProfilePreviewQuery, type ProfileData } from "@jiaoji/schema";
import { ProfilePaper } from "@jiaoji/web-kit/profile/profile-paper";

type Reader = ProfilePreviewQuery["view"];
type Version = ProfilePreviewQuery["version"];
const labels: Record<Reader, string> = { owner: "本人", event: "同场", anyone: "访客" };

export function previewPath(view: Reader, version: Version, eventId?: string) {
  const query = ProfilePreviewQuery.safeParse({
    view,
    version,
    ...(view === "event" ? { event_id: eventId } : {}),
  });
  if (!query.success) throw new Error("请选择已入场的活动，再看同场版本。");
  return "/me/profile/preview?" + new URLSearchParams(query.data);
}

export async function readPreview(path: string, signal: AbortSignal) {
  const params = new URLSearchParams(path.split("?")[1]);
  const view = params.get("view");
  const result = await api<{ profile: ProfileData; viewer: Reader; version: Version }>(
    path,
    "GET",
    undefined,
    signal,
  );
  if (
    !result?.profile ||
    result.version !== params.get("version") ||
    result.viewer !== view ||
    result.profile.meta?.view !== view
  )
    throw new Error("无法确认读者范围，请重新加载预览。");
  return result.profile;
}

function useReader(path: string) {
  const [profile, show] = useState<ProfileData>();
  const [error, fail] = useState("");
  const [version, retry] = useState(0);
  useEffect(() => {
    const owner = new AbortController();
    const signal = AbortSignal.any([AbortSignal.timeout(15000), owner.signal]);
    void readPreview(path, signal).then(
      (page) => {
        if (!owner.signal.aborted) show(page);
      },
      (reason) => {
        if (!owner.signal.aborted) fail(errorText(reason));
      },
    );
    return () => owner.abort();
  }, [path, version]);
  return {
    profile,
    error,
    reload() {
      fail("");
      retry((old) => old + 1);
    },
  };
}

function ReaderPaper({ path }: { path: string }) {
  const { profile, error, reload } = useReader(path);
  if (error)
    return (
      <p className="pp-error" role="alert">
        {error}{" "}
        <button type="button" onClick={reload}>
          重试
        </button>
      </p>
    );
  if (!profile)
    return (
      <p className="pp-reader-state" role="status">
        正在读取这个范围可见的内容…
      </p>
    );
  if (!profile.facts.length)
    return (
      <p className="pp-reader-state">
        这个范围还没有可见的内容。回到「本人」核对确认状态和可见范围。
      </p>
    );
  return <ProfilePaper profile={profile} />;
}

type Props = {
  eventId?: string;
  draftVersion: number;
  published: number | null;
  owner: React.ReactNode;
};

function ReaderTabs({
  view,
  choose,
  eventId,
}: {
  view: Reader;
  choose: (v: Reader) => void;
  eventId?: string;
}) {
  return (
    <div role="group" aria-label="预览读者">
      {(Object.keys(labels) as Reader[]).map((item) => (
        <button
          type="button"
          key={item}
          aria-pressed={view === item}
          disabled={item === "event" && !eventId}
          onClick={() => choose(item)}
        >
          {labels[item]}
        </button>
      ))}
    </div>
  );
}
export function ReaderPreview({ eventId, draftVersion, published, owner }: Props) {
  const [selected, choose] = useState<Reader>("owner");
  const [previous, compare] = useState(false);
  const view = selected === "event" && !eventId ? "owner" : selected;
  const version = published && previous ? "published" : "draft";
  const path = previewPath(view, version, eventId);
  const author = view === "owner" && version === "draft";
  return (
    <>
      <div className="pp-readers">
        <ReaderTabs view={view} choose={choose} eventId={eventId} />
        {!!published && (
          <select
            aria-label="预览版本"
            value={version}
            onChange={(e) => compare(e.target.value === "published")}
          >
            <option value="draft">草稿</option>
            <option value="published">已发布</option>
          </select>
        )}
      </div>
      {author ? (
        owner
      ) : (
        <div className="pp-body">
          <p className="pp-reader-state">
            {version === "published"
              ? "当前发布版"
              : view === "anyone"
                ? "允许公开后，访客将看到已确认的公开内容。"
                : "同场成员只能看到你已确认并允许展示的内容。"}
          </p>
          <ReaderPaper key={path + ":" + draftVersion + ":" + published} path={path} />
        </div>
      )}
    </>
  );
}
