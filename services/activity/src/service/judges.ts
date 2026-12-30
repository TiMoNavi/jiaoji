import { ActivityKind } from "@jiaoji/schema";
import { MODULES } from "../registry";
import type { Row } from "./types";

type Admissions = ReadonlyMap<string, string>;

export function currentAppointments(row: Row, admissions: Admissions): Row {
  return MODULES[ActivityKind.parse(row.kind)].currentRow?.(row, admissions) ?? row;
}

export function appointedState(
  row: Pick<Row, "kind" | "config" | "state">,
  admissions: Admissions,
) {
  return (
    MODULES[ActivityKind.parse(row.kind)].bindState?.(row.state, row.config, admissions) ??
    row.state
  );
}
