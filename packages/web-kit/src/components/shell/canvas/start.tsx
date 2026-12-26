"use client";

import { Icon } from "../common/icons";
import { type ReactNode, useState } from "react";
import type { ShellArtifact } from "./content";
import { ArrowUpRight01Icon, MoreHorizontalIcon, Search01Icon } from "@hugeicons/core-free-icons";
import { firstChar } from "../layout/limits";
import { workspaceCss } from "../styles/workspace";

/* ---------- Styles ---------- */

/* ---------- Workspace: the work area's default content ---------- */
export type WorkspaceTool = {
  id: string;
  label: string;
  icon: Parameters<typeof Icon>[0]["icon"];
  shortcut?: string;
};

export type WorkspaceSource = {
  id: string;
  title: string;
  source: string;
  mark?: ReactNode;
  /** In a New tab of the workspace: opens this artifact (by file name) in that tab */
  artifact?: string;
};

export const defaultTools: WorkspaceTool[] = [];

export const defaultSources: WorkspaceSource[] = [];

export const sampleArtifacts: Record<string, ShellArtifact> = {};

export const sampleSources: WorkspaceSource[] = [];

export type WorkspacePanelProps = {
  tools?: WorkspaceTool[];
  sources?: WorkspaceSource[];
  /** A tool or a suggestion was opened */
  onOpen?: (id: string) => void;
};

function renderWorkspaceTools(tools: WorkspaceTool[], onOpen: WorkspacePanelProps["onOpen"]) {
  return (
    <section className="ui-asw__section" aria-label="Tools">
      <h3 className="ui-asw__label">Tools</h3>
      {tools.length === 0 && <p className="ui-asw__empty">No tools connected yet</p>}
      {tools.length > 0 && (
        <div className="ui-asw__list">
          {tools.map((tool) => (
            <div key={tool.id} className="ui-asw__row">
              <button type="button" className="ui-asw__open" onClick={() => onOpen?.(tool.id)}>
                <span className="ui-asw__tile">
                  <Icon icon={tool.icon} size={15} />
                </span>
                <span className="ui-asw__name" title={tool.label}>
                  {tool.label}
                </span>
                {tool.shortcut && <kbd className="ui-asw__kbd">{tool.shortcut}</kbd>}
              </button>
              <button type="button" className="ui-asw__more" aria-label={`More for ${tool.label}`}>
                <Icon icon={MoreHorizontalIcon} size={15} />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function renderWorkspaceSources(sources: WorkspaceSource[], onOpen: WorkspacePanelProps["onOpen"]) {
  return (
    <section className="ui-asw__section" aria-label="Suggested">
      <h3 className="ui-asw__label">Suggested</h3>
      {sources.length === 0 && <p className="ui-asw__empty">Nothing suggested right now</p>}
      {sources.length > 0 && (
        <div className="ui-asw__list">
          {sources.map((item) => (
            <button
              key={item.id}
              type="button"
              className="ui-asw__row ui-asw__open ui-asw__source"
              onClick={() => onOpen?.(item.id)}
            >
              <span className="ui-asw__tile ui-asw__tile--mark">
                {item.mark ?? firstChar(item.title).toUpperCase()}
              </span>
              <span className="ui-asw__text">
                <span className="ui-asw__name" title={item.title}>
                  {item.title}
                </span>
                <span className="ui-asw__meta" title={item.source}>
                  {item.source}
                </span>
              </span>
              <span className="ui-asw__go">
                <Icon icon={ArrowUpRight01Icon} size={14} />
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function WorkspacePanel({
  tools = defaultTools,
  sources = defaultSources,
  onOpen,
}: WorkspacePanelProps) {
  const [query, setQuery] = useState("");
  return (
    <div className="ui-asw">
      <style href="ui-app-shell-workspace" precedence="default">
        {workspaceCss}
      </style>
      <label className="ui-asw__address">
        <Icon icon={Search01Icon} size={14} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search or enter URL"
          aria-label="Search or enter URL"
        />
      </label>
      {renderWorkspaceTools(tools, onOpen)}
      {renderWorkspaceSources(sources, onOpen)}
    </div>
  );
}
