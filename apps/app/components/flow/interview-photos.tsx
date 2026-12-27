import { useEffect, useRef, useState } from "react";
import { ArrowRight, ImagePlus } from "lucide-react";
import { errorText } from "@jiaoji/api-client";
import { Audience, type ProfileData } from "@jiaoji/schema";
import {
  audiences,
  photoTargets,
  removePhoto,
  selectPhoto,
  type PhotoTarget,
} from "@jiaoji/feature-profile/panel";
import { listMaterials, type MaterialItem } from "@jiaoji/web-kit/lib/materials";
import {
  materialAfterRemoval,
  photoSelection,
  resolvePhotoSelection,
  type PhotoMaterial,
} from "@/lib/interview-photo-selection";
import { useUploads } from "./use-uploads";
import { InterviewLead } from "./interview-lead";
import type { Interview } from "./use-interview";

type Props = { interview: Interview; profile: ProfileData };
type Photo = { id: string; label: string; src?: string };

function readablePhotos(items: MaterialItem[]): Photo[] {
  return items.flatMap((row) =>
    row.kind === "photo" && row.status === "ready"
      ? [{ id: row.id, label: row.title || "已处理照片" }]
      : [],
  );
}

function usePhotoSelection(slots: PhotoTarget[]) {
  const [selected, setSelected] = useState(() => photoSelection(slots[0]!));
  const { slot, selection } = resolvePhotoSelection(slots, selected);
  if (selection !== selected) setSelected(selection);
  const choose = (material: PhotoMaterial) => setSelected({ ...selection, material });
  function select(key: string) {
    const next = slots.find((row) => row.key === key);
    if (next) setSelected(photoSelection(next, selection.material));
  }
  return { slot, select, material: selection.material, choose };
}

function useLibrary({ material, choose }: ReturnType<typeof usePhotoSelection>) {
  const uploads = useUploads();
  const [ready, setReady] = useState<Photo[]>([]);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true;
    void listMaterials().then(
      (items) => {
        if (!live) return;
        setReady(readablePhotos(items));
        setError("");
      },
      (failure) => {
        if (live) setError(errorText(failure));
      },
    );
    return () => {
      live = false;
    };
  }, [revision]);
  const recent: Photo[] = uploads.good.flatMap((item) =>
    item.kind === "photo" && item.materialId
      ? [{ id: item.materialId, label: item.name, src: item.preview }]
      : [],
  );
  const options = [
    ...recent,
    ...ready.filter((row) => !recent.some((photo) => photo.id === row.id)),
  ];
  const latest = uploads.rows.at(-1);
  const id = material === "upload" ? !latest?.error && latest?.materialId : material?.id;
  const photo = options.find((row) => row.id === id);
  const retry = () => refresh((value) => value + 1);
  return { uploads, error, retry, options, photo, material, choose, input };
}

type Library = ReturnType<typeof useLibrary>;

function PhotoInput({ uploads, choose, input, portrait }: Library & { portrait: boolean }) {
  return (
    <>
      <button className="iv-upload" type="button" onClick={() => input.current?.click()}>
        {portrait ? (
          <img className="iv-face" src="/avatars/default-circle.png" alt="默认头像" />
        ) : (
          <ImagePlus aria-hidden size={22} />
        )}
        <span>
          上传照片 <small>JPG、PNG 或 WebP，最多 20 MB</small>
        </span>
      </button>
      <input
        ref={input}
        hidden
        type="file"
        aria-label="选择照片"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            choose("upload");
            uploads.addFiles([file]);
          }
          e.target.value = "";
        }}
      />
    </>
  );
}
function PhotoIssues({ uploads, material, choose }: Library) {
  function discard(key: number) {
    choose(materialAfterRemoval(material, key, uploads.rows.at(-1)?.key));
    uploads.remove(key);
  }
  return uploads.rows
    .filter((row) => row.status !== "ready" || row.error || row.kind !== "photo")
    .map((row) => (
      <div className="iv-inline" key={row.key}>
        <p role={row.error ? "alert" : "status"}>
          {row.name} · {row.error ?? (row.kind === "photo" ? row.text : "请上传照片")}
        </p>
        {row.error && (
          <button type="button" onClick={() => uploads.retry(row.key)}>
            重试
          </button>
        )}
        <button type="button" onClick={() => discard(row.key)}>
          移除
        </button>
      </div>
    ));
}
function GalleryInput(props: Library & { portrait: boolean }) {
  const { error, retry, options, photo, choose } = props;
  return (
    <>
      <PhotoInput {...props} />
      <PhotoIssues {...props} />
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={retry}>
            重新读取照片
          </button>
        </p>
      )}
      {options.length > 0 && (
        <label>
          可用照片
          <select value={photo?.id ?? ""} onChange={(e) => choose({ id: e.target.value })}>
            <option value="" disabled>
              请选择处理完成的照片
            </option>
            {options.map((row, index) => (
              <option key={row.id} value={row.id}>
                {index + 1} · {row.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {photo?.src && <img className="iv-new-photo" alt="这次选择的照片" src={photo.src} />}
    </>
  );
}

type SlotProps = { slot: PhotoTarget; library: Library; interview: Interview };
function usePlacement({ slot, library, interview }: SlotProps) {
  const [audience, setAudience] = useState<Audience>(slot.fact?.audience ?? "owner");
  const [others, confirm] = useState(false);
  const [caption, describe] = useState("");
  const [failure, setFailure] = useState("");
  const { submitting: pending, setSubmitting: setPending } = interview;
  const lock = useRef(false);
  const act = async (remove: boolean) => {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setFailure("");
    try {
      if (remove) await removePhoto(slot, interview.eventId);
      else
        await selectPhoto(
          slot,
          { audience, others, caption, materialId: library.photo?.id ?? "" },
          interview.eventId,
        );
      await interview.draft.refresh();
      confirm(false);
      describe("");
    } catch (reason) {
      setFailure(errorText(reason));
    } finally {
      lock.current = false;
      setPending(false);
    }
  };
  return { audience, setAudience, others, confirm, caption, describe, failure, pending, act };
}

function PhotoSettings({
  slot,
  state,
}: {
  slot: PhotoTarget;
  state: ReturnType<typeof usePlacement>;
}) {
  const { audience, setAudience, caption, describe } = state;
  return (
    <>
      {slot.purpose === "avatar" || slot.purpose === "gallery" ? (
        <label>
          可见范围
          <select
            aria-label="可见范围"
            value={audience}
            onChange={(e) => setAudience(Audience.parse(e.target.value))}
          >
            {Object.entries(audiences).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>配图与这条内容一起展示，当前范围为「{audiences[audience]}」。可以去「核对」修改。</p>
      )}
      {slot.purpose === "gallery" && (
        <label>
          照片说明（可选）
          <input maxLength={60} value={caption} onChange={(e) => describe(e.target.value)} />
        </label>
      )}
    </>
  );
}
function Placement({ slot, library, interview }: SlotProps) {
  const state = usePlacement({ slot, library, interview });
  const { others, confirm, pending, act } = state;
  const portrait = slot.purpose === "avatar" && !slot.image && !library.photo;
  return (
    <fieldset className="iv-fields" disabled={pending}>
      {slot.image && (
        <div className="iv-inline">
          {slot.image.src && (
            <img className="iv-current-photo" src={slot.image.src} alt="当前配图" />
          )}
          <span>正在使用 · {audiences[slot.fact?.audience ?? "owner"]}</span>
          <button type="button" onClick={() => void act(true)}>
            移除照片
          </button>
        </div>
      )}
      <GalleryInput {...library} portrait={portrait} />
      {library.photo && <PhotoSettings slot={slot} state={state} />}
      {library.photo && (
        <label className="iv-choice">
          <input type="checkbox" checked={others} onChange={(e) => confirm(e.target.checked)} />
          如果照片中有其他人，我已征得他们同意
        </label>
      )}
      {state.failure && <p role="alert">{state.failure} 请核对后重试。</p>}
      {(library.photo || library.uploads.rows.length > 0) && (
        <button
          className="tp-primary"
          type="button"
          disabled={!library.photo || library.uploads.busy}
          onClick={() => void act(false)}
        >
          {pending ? "保存中…" : slot.image ? "替换这张照片" : "使用这张照片"}
        </button>
      )}
    </fieldset>
  );
}

export function InterviewPhotos({ interview, profile }: Props) {
  const slots = photoTargets(profile);
  const selection = usePhotoSelection(slots);
  const { slot, select } = selection;
  const library = useLibrary(selection);
  return (
    <section className="iv-sheet iv-step iv-photo-step">
      <InterviewLead lead="给主页配张图" title="放一张你的照片？">
        作品照片也可以。不放就用默认头像。
      </InterviewLead>
      <label>
        放在哪里
        <select value={slot.key} disabled={interview.busy} onChange={(e) => select(e.target.value)}>
          {slots.map((row) => (
            <option key={row.key} value={row.key}>
              {row.label}
              {row.image ? " · 已选" : ""}
            </option>
          ))}
        </select>
      </label>
      <Placement
        key={slot.key + ":" + slot.image?.mediaId + ":" + library.photo?.id}
        slot={slot}
        interview={interview}
        library={library}
      />
      <button
        className="iv-next"
        type="button"
        disabled={interview.busy}
        onClick={interview.step.next}
      >
        {slots.some((row) => row.image) ? "去核对画像" : "先用默认头像"}{" "}
        <ArrowRight aria-hidden size={16} />
      </button>
    </section>
  );
}
