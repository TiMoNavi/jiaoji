"use client";

/** Text to the clipboard – quietly, where the browser doesn't allow it */
export const toClipboard = (text: string) => {
  try {
    navigator.clipboard?.writeText(text).catch(() => {});
  } catch {
    /* nothing to do */
  }
};

/** Text from the clipboard, or null where the browser keeps it to itself */
export const fromClipboard = async () => {
  try {
    return await navigator.clipboard.readText();
  } catch {
    return null;
  }
};
