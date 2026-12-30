import { blockDefinition, RecordConfig, type RecordKind } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { ActivityModule } from "../framework";
import { actionsFor } from "./actions";
import { manageSettings, mergeSettings } from "./image";
import { checkChange, missing, validateSettings, type Description, type State } from "./model";
import { home, report, summary } from "./public";
import { imageOf, recordsView } from "./read";

function definition(kind: RecordKind): Description {
  const block = blockDefinition(kind);
  if ((block.engine !== "records" && block.engine !== "external") || !block.collection)
    throw new Error("缺少记录规则");
  return { ...block, kind, collection: block.collection };
}

function imageQueries(description: Description): ActivityModule<RecordConfig, State>["queries"] {
  if (!description.settings.some((field) => field.key === "image")) return;
  return {
    image: {
      versioned: true,
      roles: ["member", "organizer"],
      liveOnly: true,
      run: (context) => imageOf(context),
    },
    preview: { versioned: true, roles: ["organizer"], run: (context) => imageOf(context, true) },
  };
}

/** 生成索引只传板块代号。新增说明不运行附件或第三方脚本。 */
export default function makeRecords(kind: RecordKind): ActivityModule<RecordConfig, State> {
  const description = definition(kind);
  return {
    kind,
    version: description.version,
    title: description.title,
    needs: {},
    provides: [],
    config: RecordConfig,
    defaultConfig: () => ({ opens_at: null, closes_at: null }),
    initialState: () => ({ rows: [], sealed: false }),
    manageSettings,
    mergeSettings,
    checkChange,
    validate: (config) => validateSettings(description, config),
    setupIssues({ row }) {
      const action = missing(description, RecordConfig.parse(row.config));
      return action ? [{ field: "config", action }] : [];
    },
    onEdit({ state, after }) {
      const issue = missing(description, after.config);
      if (after.open && issue) throw new AppError("validation_failed", issue);
      return { state };
    },
    copySettings: () => ({ opens_at: null, closes_at: null }),
    actions: actionsFor(description),
    queries: imageQueries(description),
    view: (context) => recordsView(description, context),
    progress: (view, snapshot) => home(description, view, snapshot),
    assistantData: (view, tool, now) => summary(description, view, tool, now),
    report:
      description.collection.cardinality === "none"
        ? undefined
        : async (context) => report(description, context),
    forget: (state, userId) => ({
      ...state,
      rows: state.rows.filter((row) => row.author !== userId),
    }),
  };
}
