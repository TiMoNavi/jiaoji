import type { EntryView } from "@jiaoji/schema";
import { Gaps } from "../activity-controls";

export function validProjectLink(text: string) {
  if (!text.trim()) return true;
  try {
    const url = new URL(text.trim());
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function ProjectDetails({ entry }: { entry: EntryView }) {
  return (
    <>
      {entry.tagline && <strong>{entry.tagline}</strong>}
      {entry.progress && <p className="ac-muted">进展 · {entry.progress}</p>}
      {entry.summary && <p className="ac-copy">{entry.summary}</p>}
      <Gaps gaps={entry.gaps} />
      {entry.url && validProjectLink(entry.url) && (
        <a className="ac-link" href={entry.url} target="_blank" rel="noopener noreferrer">
          打开演示链接 ↗
        </a>
      )}
    </>
  );
}
