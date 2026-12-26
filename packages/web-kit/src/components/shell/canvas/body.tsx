"use client";

import { Loading, Skeleton } from "../common/feedback";
import type { OpenTab, WorkArea } from "./types";
import { ArtifactView } from "./artifact";
import { WorkspacePanel, defaultSources } from "./start";

/** An artifact while the page loads: its head (glyph, name, when) and gray lines where the file goes */
function ArtifactSkeleton() {
  return (
    <Loading label="Loading the file" className="ui-as-art-skel">
      <div className="ui-as-art-skel__head" data-skel="">
        <Skeleton width={24} height={24} radius={6} />
        <span className="ui-as-art-skel__name">
          <Skeleton width={132} height={10} />
          <Skeleton width={56} height={8} />
        </span>
      </div>
      <div className="ui-as-art-skel__body" data-skel="">
        {[100, 92, 96, 64, 0, 100, 88, 72].map((w, i) =>
          w ? (
            <Skeleton key={i} width={`${w}%`} height={10} />
          ) : (
            <span key={i} className="ui-as-art-skel__gap" />
          ),
        )}
      </div>
    </Loading>
  );
}

function renderTabContent(ws: WorkArea, t: OpenTab) {
  const s = ws.state;
  const nt = s.newTab || {};
  return t.page !== undefined ? (
    s.page(t.page)?.content
  ) : t.artifact !== undefined && s.loading ? (
    <ArtifactSkeleton />
  ) : t.artifact !== undefined ? (
    <ArtifactView
      key={t.artifact}
      file={{ name: t.artifact, from: t.from }}
      artifact={ws.artifact(t.artifact)}
      edited={s.edited(t.artifact)}
      lookup={ws.artifact}
      memo={s.memo(t.artifact)}
      onMemo={(m) => s.setMemo(t.artifact!, m)}
      onChange={(next) => s.change(t.artifact!, next)}
      onSeed={s.seed}
      onOpen={(name) => ws.open(name, t.from)}
    />
  ) : (
    <WorkspacePanel
      tools={nt.tools}
      sources={nt.sources}
      onOpen={(id) => {
        const source = (nt.sources ?? defaultSources).find((x) => x.id === id);
        if (source?.artifact) s.openIn(t.key, source.artifact, source.source);
        nt.onOpen?.(id);
      }}
    />
  );
}

export function WorkAreaBody({ ws }: { ws: WorkArea }) {
  const s = ws.state;
  return (
    <>
      {s.tabs.map((t, i) => {
        const on = t.key === s.active;
        if (t.page === undefined && !on) return null;
        return (
          <div
            key={t.key}
            className="ui-asw-pane"
            role="tabpanel"
            id={`${s.uid}-pane-${i}`}
            aria-labelledby={`${s.uid}-tab-${i}`}
            hidden={!on}
          >
            {renderTabContent(ws, t)}
          </div>
        );
      })}
    </>
  );
}
