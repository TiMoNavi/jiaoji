"use client";

import { Loading, Skeleton } from "../common/feedback";

/* ---------- Chats in the sidebar ---------- */

/** The chats while they load: a label and gray rows for each section, in the rows' own size */
export function ChatsSkeleton() {
  return (
    <Loading label="Loading chats" className="ui-as-chats-skel">
      {[
        [56, [148]],
        [52, [118, 132, 156, 112, 96, 108]],
        [36, [124, 104]],
      ].map(([label, rows], g) => (
        <div key={g} data-skel="">
          <span className="ui-as-side__label">
            <Skeleton width={label as number} height={8} />
          </span>
          {(rows as number[]).map((w, i) => (
            <span key={i} className="ui-as-side__item">
              <Skeleton width={w} height={10} />
            </span>
          ))}
        </div>
      ))}
    </Loading>
  );
}
