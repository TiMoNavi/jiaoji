"use client";

import type { ShellState } from "../state";
import { Icon } from "../common/icons";
import { ArrowDown01Icon, ArrowLeft01Icon, UserIcon } from "@hugeicons/core-free-icons";
import { Dropdown } from "./dropdown";
import { firstChar } from "../layout/limits";

function renderBackLink(shell: ShellState) {
  const { back } = shell.options;
  const { go } = shell.sidebar;
  const backLink = back && (
    <button
      className="ui-as-side__back"
      type="button"
      aria-label={back.label ?? "Back to app"}
      onClick={() => go(back.label ?? "Back to app")}
    >
      <Icon icon={ArrowLeft01Icon} size={15} />
      <span>{back.title}</span>
    </button>
  );
  return backLink;
}

export function renderWorkspaceMenu(shell: ShellState) {
  const { workspaceActions } = shell.options;
  const { workspace } = shell.identity;
  const backLink = renderBackLink(shell);
  const workspaceItems = workspaceActions ?? [];
  const workspaceMenu = backLink || (
    <Dropdown
      className="ui-as-ws-menu"
      items={workspaceItems}
      trigger={({ open, toggle }) => (
        <button
          className="ui-as-side__workspace"
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={toggle}
        >
          <span className="ui-as-side__logo">{firstChar(workspace).toUpperCase()}</span>
          <span className="ui-as-side__name" title={workspace}>
            {workspace}
          </span>
          <Icon icon={ArrowDown01Icon} size={13} />
        </button>
      )}
    />
  );

  return workspaceMenu;
}

function renderAccountHeader(shell: ShellState) {
  const { showAvatar, userName, email } = shell.identity;
  const { user } = shell.options;
  return (
    <span className="ui-as-account">
      {showAvatar ? (
        <img src={user.avatar} alt="" width={30} height={30} />
      ) : (
        <span className="ui-as-user__initials">
          <Icon icon={UserIcon} size={14} />
        </span>
      )}
      <span className="ui-as-account__text">
        <b>{userName || "Account"}</b>
        <small>{email}</small>
      </span>
    </span>
  );
}

function renderAccountTrigger(shell: ShellState, open: boolean, toggle: () => void) {
  const { railNav, user } = shell.options;
  const { userName, showAvatar, setAvatarFailed } = shell.identity;
  const { rail } = shell.sidebar;
  return (
    <button
      type="button"
      className="ui-as-user"
      aria-haspopup="menu"
      aria-expanded={open}
      aria-label={railNav ? userName || "Account" : undefined}
      title={rail || railNav ? userName || "Account" : undefined}
      onClick={toggle}
    >
      {showAvatar ? (
        <img
          src={user.avatar}
          alt=""
          width={21}
          height={21}
          onError={() => setAvatarFailed(user.avatar ?? null)}
        />
      ) : (
        <span className="ui-as-user__initials">
          <Icon icon={UserIcon} size={12} />
        </span>
      )}
      <span className="ui-as-user__name" title={userName || undefined}>
        {userName || "Account"}
      </span>
      <Icon icon={ArrowDown01Icon} size={13} />
    </button>
  );
}

export function renderAccountMenu(shell: ShellState) {
  const { railNav, accountActions } = shell.options;
  const accountMenu = (
    <Dropdown
      side="top"
      className={railNav ? "ui-as-user-menu ui-as-rail__account" : "ui-as-user-menu"}
      header={renderAccountHeader(shell)}
      items={accountActions ?? []}
      trigger={({ open, toggle }) => renderAccountTrigger(shell, open, toggle)}
    />
  );
  return accountMenu;
}
