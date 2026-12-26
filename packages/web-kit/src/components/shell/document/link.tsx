"use client";

import type { documentFocus, editCommands } from "./commands";
import type { useDocumentContent, useDocumentRefs } from "./model-state";
import { esc } from "./model";
import type { DocumentEditorState } from "./state";
import { Tool } from "../editing/toolbar";
import { Link01Icon } from "@hugeicons/core-free-icons";
import { MOD } from "../editing/keys";
import { Popover } from "../common/search";

export function editLinks(
  focus: ReturnType<typeof documentFocus>,
  content: ReturnType<typeof useDocumentContent>,
  refs: ReturnType<typeof useDocumentRefs>,
  commands: ReturnType<typeof editCommands>,
) {
  const { restore } = focus;
  const { near } = content;
  const { setLink } = refs;
  const { changed } = commands;
  const openLink = (fromKey: boolean) => {
    if (!fromKey) restore();
    const a = near("a");
    setLink({ url: a?.getAttribute("href") ?? "", had: !!a, fromKey });
  };
  const applyLink = (url: string) => {
    const u = url.trim();
    setLink(null);
    restore();
    const s = window.getSelection();
    const a = near("a");
    if (a && s) {
      const r = document.createRange();
      r.selectNodeContents(a);
      s.removeAllRanges();
      s.addRange(r);
    }
    if (!u) document.execCommand("unlink");
    else {
      const href = /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(u) ? u : `https://${u}`;
      if (s?.isCollapsed)
        document.execCommand("insertHTML", false, `<a href="${esc(href)}">${esc(u)}</a>`);
      else document.execCommand("createLink", false, href);
    }
    changed();
  };
  /** "# " at the start of a line makes a heading, "- " a list … – the marks themselves go */
  return { openLink, applyLink };
}

function renderLinkForm(shell: DocumentEditorState) {
  const { link } = shell.refs;
  const { applyLink } = shell.links;
  if (!link) return null;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        applyLink(new FormData(e.currentTarget).get("url")?.toString() ?? "");
      }}
    >
      <input
        name="url"
        type="text"
        inputMode="url"
        autoFocus
        defaultValue={link.url}
        placeholder="Paste or type a link"
        aria-label="Link address"
        spellCheck={false}
      />
      {link.had && (
        <button
          type="button"
          className="ui-asw-btn ui-asw-btn--quiet"
          onClick={() => applyLink("")}
        >
          Remove
        </button>
      )}
      <button type="submit" className="ui-asw-btn">
        Apply
      </button>
    </form>
  );
}

export function renderLink(shell: DocumentEditorState) {
  const { st, link, setLink } = shell.refs;
  const { openLink } = shell.links;
  const { restore } = shell.focus;
  return (
    <span className="ui-as-anchor">
      <Tool
        icon={Link01Icon}
        label="Link"
        keys={`${MOD}K`}
        pressed={st.link}
        onClick={() => (link ? setLink(null) : openLink(false))}
      />
      <Popover
        open={!!link}
        onClose={() => {
          const back = link?.fromKey;
          setLink(null);
          if (back) window.setTimeout(restore);
        }}
        className="ui-asw-linkpop"
      >
        {renderLinkForm(shell)}{" "}
      </Popover>
    </span>
  );
}
