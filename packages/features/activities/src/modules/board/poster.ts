import { posterText } from "@jiaoji/web-kit/poster";
import type { Adapter } from "../../poster/read";

export const projectPoster: Adapter = {
  host: "project",
  label: "项目海报",
  field: "entry_id",
  help: "旧作品未记录本次入场，或署名成员有变化时，请先重新提交作品，再分别确认署名。",
  material(item, id, event) {
    if (item.kind !== "board") return;
    const matches = item.data.entries.filter((entry) => entry.id === id);
    const [entry] = matches;
    if (matches.length !== 1 || !entry?.mine) return;
    const title = posterText(entry.title);
    if (!title) throw Error("项目名含联系方式，请先修改项目名再生成海报");
    return {
      subject: entry,
      values: {
        title,
        tagline: posterText(entry.tagline),
        progress: posterText(entry.progress),
        summary: posterText(entry.summary),
        headcount: `创作成员 · ${entry.members.length} 人`,
        location: posterText(event.info.location),
        exhibit: "作品详情",
      },
      lists: { gaps: entry.gaps.map(posterText).filter(Boolean) },
    };
  },
};
