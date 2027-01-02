"use client";

import type { DocumentEditorState, DocumentProps } from "./state";
import type { useDocumentRefs } from "./model-state";
import { DOC_BLOCKS } from "./model";
import type { MenuItem } from "../menus/items";
import {
  CheckListIcon,
  LeftToRightListBulletIcon,
  LeftToRightListNumberIcon,
  MoreHorizontalIcon,
  Redo02Icon,
  RemoveFormattingIcon,
  SourceCodeIcon,
  TextBoldIcon,
  TextItalicIcon,
  TextStrikethroughIcon,
  TextUnderlineIcon,
  Undo02Icon,
} from "@hugeicons/core-free-icons";
import { MOD, SHIFT } from "../editing/keys";
import { MenuTool, Tool, Toolbar } from "../editing/toolbar";
import { renderLink } from "./link";

export function documentLayout(options: DocumentProps, refs: ReturnType<typeof useDocumentRefs>) {
  const { width } = options;
  const { st } = refs;
  const roomy = width >= 470;
  const showBlockText = width >= 330;
  const blockNow = DOC_BLOCKS.find((b) => b.id === st.block) ?? DOC_BLOCKS[0];
  return { roomy, showBlockText, blockNow };
}

function compactFormats(shell: DocumentEditorState): MenuItem[] {
  const { list } = shell.lists;
  return [
    {
      label: "Bulleted list",
      icon: LeftToRightListBulletIcon,
      shortcut: `${SHIFT}${MOD}8`,
      onSelect: () => list("ul"),
    },
    {
      label: "Numbered list",
      icon: LeftToRightListNumberIcon,
      shortcut: `${SHIFT}${MOD}7`,
      onSelect: () => list("ol"),
    },
    {
      label: "Checklist",
      icon: CheckListIcon,
      shortcut: `${SHIFT}${MOD}9`,
      onSelect: () => list("check"),
    },
  ];
}

function moreFormats(shell: DocumentEditorState): MenuItem[] {
  const { roomy } = shell.layout;
  const { run } = shell.commands;
  const { code } = shell.codeStyle;
  const { clear } = shell.marks;
  return [
    ...(roomy ? [] : compactFormats(shell)),
    {
      label: "Strikethrough",
      icon: TextStrikethroughIcon,
      shortcut: `${SHIFT}${MOD}X`,
      divider: !roomy,
      onSelect: () => run("strikeThrough"),
    },
    { label: "Inline code", icon: SourceCodeIcon, shortcut: `${MOD}E`, onSelect: code },
    { label: "Clear formatting", icon: RemoveFormattingIcon, divider: true, onSelect: clear },
  ];
}

function renderFormatTools(shell: DocumentEditorState) {
  const { run } = shell.commands;
  return (
    <span className="ui-asw-tb__group">
      <Tool icon={Undo02Icon} label="Undo" keys={`${MOD}Z`} onClick={() => run("undo")} />
      <Tool icon={Redo02Icon} label="Redo" keys={`${SHIFT}${MOD}Z`} onClick={() => run("redo")} />
    </span>
  );
}

function renderBlockTools(shell: DocumentEditorState) {
  const { blockNow, showBlockText } = shell.layout;
  const { st } = shell.refs;
  const { block } = shell.commands;
  return (
    <span className="ui-asw-tb__group">
      <MenuTool
        icon={blockNow.icon}
        label="Block style"
        text={showBlockText ? blockNow.label : undefined}
        items={DOC_BLOCKS.map((b) => ({
          label: b.label,
          icon: b.icon,
          checked: b.id === st.block,
          onSelect: () => block(b.id),
        }))}
      />
    </span>
  );
}

function renderMarkTools(shell: DocumentEditorState) {
  const { st } = shell.refs;
  const { run } = shell.commands;
  return (
    <>
      {" "}
      <Tool
        icon={TextBoldIcon}
        label="Bold"
        keys={`${MOD}B`}
        pressed={st.bold}
        onClick={() => run("bold")}
      />
      <Tool
        icon={TextItalicIcon}
        label="Italic"
        keys={`${MOD}I`}
        pressed={st.italic}
        onClick={() => run("italic")}
      />
      <Tool
        icon={TextUnderlineIcon}
        label="Underline"
        keys={`${MOD}U`}
        pressed={st.underline}
        onClick={() => run("underline")}
      />
    </>
  );
}

function renderExtraMarks(shell: DocumentEditorState) {
  const { roomy } = shell.layout;
  const { st } = shell.refs;
  const { run } = shell.commands;
  const { code } = shell.codeStyle;
  if (!roomy) return null;
  return (
    <>
      <Tool
        icon={TextStrikethroughIcon}
        label="Strikethrough"
        keys={`${SHIFT}${MOD}X`}
        pressed={st.strike}
        onClick={() => run("strikeThrough")}
      />
      <Tool
        icon={SourceCodeIcon}
        label="Inline code"
        keys={`${MOD}E`}
        pressed={st.code}
        onClick={code}
      />
    </>
  );
}

function renderListTools(shell: DocumentEditorState) {
  const { roomy } = shell.layout;
  const { st } = shell.refs;
  const { list } = shell.lists;
  if (!roomy) return null;
  return (
    <span className="ui-asw-tb__group">
      <Tool
        icon={LeftToRightListBulletIcon}
        label="Bulleted list"
        keys={`${SHIFT}${MOD}8`}
        pressed={st.ul}
        onClick={() => list("ul")}
      />
      <Tool
        icon={LeftToRightListNumberIcon}
        label="Numbered list"
        keys={`${SHIFT}${MOD}7`}
        pressed={st.ol}
        onClick={() => list("ol")}
      />
      <Tool
        icon={CheckListIcon}
        label="Checklist"
        keys={`${SHIFT}${MOD}9`}
        pressed={st.check}
        onClick={() => list("check")}
      />
    </span>
  );
}

export function renderDocToolbar(shell: DocumentEditorState) {
  const { roomy } = shell.layout;
  const { clear } = shell.marks;
  return (
    <Toolbar label="Formatting" className="ui-asw-dc__tools">
      {renderFormatTools(shell)}
      {renderBlockTools(shell)}
      <span className="ui-asw-tb__group">
        {renderMarkTools(shell)}
        {renderLink(shell)}
        {renderExtraMarks(shell)}
      </span>
      {renderListTools(shell)}
      <span className="ui-asw-tb__group">
        {roomy ? (
          <Tool icon={RemoveFormattingIcon} label="Clear formatting" onClick={clear} />
        ) : (
          <MenuTool
            icon={MoreHorizontalIcon}
            label="More formatting"
            items={moreFormats(shell)}
            align="end"
          />
        )}
      </span>
    </Toolbar>
  );
}
