"use client";

import type { FolderState } from "./state";
import { Fragment } from "react";
import { Icon } from "../common/icons";
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  GridViewIcon,
  ListViewIcon,
  Search01Icon,
  Sorting05Icon,
} from "@hugeicons/core-free-icons";
import { MOD, keep } from "../editing/keys";
import { MenuTool, Tool, Toolbar } from "../editing/toolbar";

function renderBreadcrumbs(shell: FolderState) {
  const { crumbs } = shell.headings;
  const { go } = shell.move;
  const { path } = shell.pathState;
  return (
    <span className="ui-asw-fd__crumbs">
      {crumbs.map((c, i) => (
        <Fragment key={`${i}-${c}`}>
          {i > 0 && (
            <span className="ui-asw-fd__sep" aria-hidden="true">
              <Icon icon={ArrowRight01Icon} size={12} />
            </span>
          )}
          <button
            type="button"
            className="ui-asw-fd__crumb"
            data-tool
            data-tip={i === crumbs.length - 1 ? undefined : `Go to ${c}`}
            aria-current={i === crumbs.length - 1 ? "location" : undefined}
            title={c}
            onMouseDown={keep}
            onClick={() => i < crumbs.length - 1 && go(path.slice(0, i), "push", path[i])}
          >
            {c}
          </button>
        </Fragment>
      ))}
    </span>
  );
}

function renderFolderActions(shell: FolderState) {
  const { view, setView } = shell.pathState;
  const { sortItems } = shell.sorting;
  return (
    <span className="ui-asw-tb__group">
      <Tool
        icon={ListViewIcon}
        label="As list"
        pressed={view === "list"}
        onClick={() => setView("list")}
      />
      <Tool
        icon={GridViewIcon}
        label="As icons"
        pressed={view === "icons"}
        onClick={() => setView("icons")}
      />
      <MenuTool icon={Sorting05Icon} label="Sort by" items={sortItems} align="end" />
    </span>
  );
}

export function renderFolderToolbar(shell: FolderState) {
  const { hist } = shell.pathState;
  const { goBack, goFwd } = shell.routing;
  return (
    <Toolbar label="Folder" className="ui-asw-fd__tools">
      <span className="ui-asw-tb__group">
        <Tool
          icon={ArrowLeft01Icon}
          label="Back"
          keys={`${MOD}[`}
          disabled={!hist.back.length}
          onClick={goBack}
        />
        <Tool
          icon={ArrowRight01Icon}
          label="Forward"
          keys={`${MOD}]`}
          disabled={!hist.fwd.length}
          onClick={goFwd}
        />
      </span>
      {renderBreadcrumbs(shell)}
      {renderFolderActions(shell)}
    </Toolbar>
  );
}

export function renderFolderSearch(shell: FolderState) {
  const { searchRef, q, uid, setQ, listRef } = shell.pathState;
  const { crumbs } = shell.headings;
  const { cur } = shell.userState;
  const { names } = shell.visible;
  const { pick } = shell.selection;
  return (
    <label className="ui-asw-fd__search">
      <Icon icon={Search01Icon} size={14} />
      <input
        ref={searchRef}
        type="search"
        value={q}
        placeholder={`Search ${crumbs[crumbs.length - 1]}`}
        aria-label={`Search ${crumbs[crumbs.length - 1]}`}
        aria-controls={`${uid}-list`}
        spellCheck={false}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && q) {
            e.preventDefault();
            e.stopPropagation();
            setQ("");
          } else if (e.key === "ArrowDown" || e.key === "Enter") {
            e.preventDefault();
            if (!cur && names[0]) pick(names[0], {});
            listRef.current?.focus();
          }
        }}
      />
    </label>
  );
}

export function renderFolderLabels(shell: FolderState) {
  const { view } = shell.pathState;
  const { showDate } = shell.sorting;
  const { head } = shell.headings;
  if (view !== "list") return null;
  return (
    <div className="ui-asw-fd__head" data-date={showDate || undefined}>
      {head("name", "Name")}
      {head("size", "Size")}
      {showDate && head("modified", "Modified")}
    </div>
  );
}
