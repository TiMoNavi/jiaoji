"use client";

import type { ShellState } from "../state";
import type { ShellGroup, ShellNavItem } from "./types";
import { Icon } from "../common/icons";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { shortCount } from "../layout/limits";

function renderFeature(shell: ShellState, item: ShellNavItem, i: number) {
  const { active } = shell.options;
  const { go } = shell.sidebar;
  if (!item.feature) return null;
  return (
    <button
      key={`${i}-${item.label}`}
      type="button"
      className="ui-as-side__item ui-as-side__feature"
      data-live={item.feature.live || undefined}
      aria-current={active === item.label ? "page" : undefined}
      title={item.label}
      onClick={() => go(item.label)}
    >
      <span className="ui-as-side__feature-kicker">
        {item.feature.live && <i aria-hidden="true" />}
        {item.feature.kicker}
      </span>
      <b>{item.label}</b>
      {item.feature.meta && <small>{item.feature.meta}</small>}
      <Icon icon={ArrowRight01Icon} size={16} />
    </button>
  );
}

function renderHistoryItem(shell: ShellState, item: ShellNavItem, i: number) {
  const { active } = shell.options;
  const { rail, go } = shell.sidebar;
  return (
    <div key={`${i}-${item.label}`} className="ui-as-side__history-row">
      <button
        type="button"
        className="ui-as-side__item ui-as-side__sub"
        aria-current={active === item.label ? "page" : undefined}
        title={rail ? item.label : undefined}
        onClick={() => go(item.label)}
      >
        <span className="ui-as-side__text" title={item.label}>
          {item.label}
        </span>
      </button>
      <button
        type="button"
        className="ui-as-side__history-delete"
        aria-label={`删除对话：${item.label}`}
        title="删除对话"
        onClick={item.onDelete}
      >
        ×
      </button>
    </div>
  );
}

function renderItem(shell: ShellState, item: ShellNavItem, i: number) {
  const { active } = shell.options;
  const { rail, go } = shell.sidebar;
  return (
    <button
      key={`${i}-${item.label}`}
      type="button"
      className={item.sub ? "ui-as-side__item ui-as-side__sub" : "ui-as-side__item"}
      aria-current={active === item.label ? "page" : undefined}
      title={rail ? item.label : undefined}
      onClick={() => go(item.label)}
    >
      {!item.sub && <Icon icon={item.icon} size={16} />}
      <span className="ui-as-side__text" title={item.label}>
        {item.label}
      </span>
      {!!item.count && item.count > 0 && (
        <span className="ui-as-side__count" title={item.count.toLocaleString()}>
          {shortCount(item.count)}
        </span>
      )}
    </button>
  );
}

export function renderGroup(shell: ShellState, group: ShellGroup, gi: number) {
  return (
    <div key={`${gi}-${group.label}`} className="ui-as-side__group">
      <span className="ui-as-side__label">{group.label}</span>
      {group.items.length === 0 && group.empty && (
        <span className="ui-as-side__empty">{group.empty}</span>
      )}
      {group.items.map((item, i) =>
        item.feature
          ? renderFeature(shell, item, i)
          : item.onDelete
            ? renderHistoryItem(shell, item, i)
            : renderItem(shell, item, i),
      )}
    </div>
  );
}
