"use client";

import type { ShellState } from "../state";
import { SetupGuide } from "@/components/aui/setup-guide-clean";
import { Icon } from "../common/icons";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { cheer } from "../layout/limits";

export function renderSetup(shell: ShellState) {
  const { back, sideCards, setup } = shell.options;
  const { total, done, setDone } = shell.progress;
  const { closedHeight, guideHeight } = shell.guideSize;
  const { guide, guideInner, setGuideOpen } = shell.guideState;
  return (
    !back &&
    sideCards &&
    total > 0 && (
      <div className="ui-as-guide-slot" style={closedHeight ? { height: closedHeight } : undefined}>
        <div
          className="ui-as-guide"
          data-open={guide !== "closed" || undefined}
          data-state={guide}
          style={{ height: (guide === "open" ? guideHeight : closedHeight) || undefined }}
        >
          <div ref={guideInner} className="ui-as-guide__inner">
            {guide !== "closed" ? (
              <div className="ui-as-guide__content" key="guide">
                <SetupGuide
                  title="Getting started"
                  groups={setup.map((g) => ({
                    ...g,
                    tasks: g.tasks.map((t) => ({ ...t, done: done.includes(t.id) })),
                  }))}
                  onChange={setDone}
                  onClose={() => setGuideOpen(false)}
                />
              </div>
            ) : (
              renderSteps(shell)
            )}
          </div>
        </div>
      </div>
    )
  );
}

function renderSteps(shell: ShellState) {
  const { setGuideOpen } = shell.guideState;
  const { pct } = shell.progress;
  return (
    <button
      type="button"
      className="ui-as-steps ui-as-guide__content"
      key="summary"
      aria-expanded={false}
      onClick={() => setGuideOpen(true)}
    >
      <span className="ui-as-steps__title">
        Getting started
        <Icon icon={ArrowRight01Icon} size={13} />
      </span>
      <span className="ui-as-steps__sub">
        {pct}% done · <span className="ui-as-steps__cheer">{cheer(pct)}</span>
      </span>
      <span className="ui-as-steps__bar">
        <i style={{ width: `${Math.max(pct, 4)}%` }} />
      </span>
    </button>
  );
}
