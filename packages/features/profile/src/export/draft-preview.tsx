"use client";

import { useEffect, useState } from "react";
import type { ProfileData } from "@jiaoji/schema";
import { reviewVisible } from "@jiaoji/web-kit/lib/visible-review";
import { draftShareData } from "../public-data";
import { readContacts, type ShareContact } from "./details";
import { ShareOptions, ChoiceNote, type ChoiceProps } from "./options";
import { ShareSheet } from "./sheet";

type DraftProps = ChoiceProps & { profile: ProfileData; publicPage: boolean };
type Directory = { items?: ShareContact[]; failed?: boolean };

function useDraftContacts(enabled: boolean) {
  const [state, setState] = useState<Directory>({});
  const [attempt, retry] = useState(0);
  useEffect(() => {
    setState({});
    if (!enabled) return;
    return reviewVisible({
      read: (signal) => readContacts(AbortSignal.any([signal, AbortSignal.timeout(12000)])),
      accept: (items) => {
        setState({ items });
        return false;
      },
      fail: () => setState({ failed: true }),
      conceal: () => setState({}),
    });
  }, [enabled, attempt]);
  return { ...state, retry: () => retry((n) => n + 1) };
}

function DraftPaper({ profile, choices, publicPage }: DraftProps) {
  const { items, failed, retry } = useDraftContacts(choices.contacts);
  return (
    <>
      {choices.contacts &&
        (failed ? (
          <p role="alert">
            联系方式暂时无法核对。
            <button type="button" onClick={retry}>
              重试
            </button>
          </p>
        ) : !items ? (
          <p role="status">正在核对联系方式…</p>
        ) : !items.length ? (
          <p>还没有愿意交换的联系方式，图中不会显示。</p>
        ) : null)}
      <ShareSheet
        profile={profile}
        contacts={choices.contacts ? (items ?? []) : []}
        pendingCode={publicPage && choices.qr}
      />
    </>
  );
}

export function DraftSharePreview(props: DraftProps) {
  const preview = draftShareData(props.profile);
  if (!preview) return <p role="alert">无法核对这份分享版，请重新加载预览。</p>;
  return (
    <div className="draft-share">
      <ShareOptions {...props} />
      <ChoiceNote choices={props.choices} publicPage={props.publicPage} />
      <DraftPaper
        key={preview.owner.handle ?? preview.owner.displayName}
        {...props}
        profile={preview}
      />
    </div>
  );
}
