import { setupWorker } from "msw/browser";
import type { MockApiOptions } from "./msw/handlers";
import { createHandlers } from "./msw/handlers";

export function createMockWorker(opts: MockApiOptions = {}) {
  return setupWorker(...createHandlers(opts));
}
