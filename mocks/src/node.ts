import { setupServer } from "msw/node";
import type { MockApiOptions } from "./msw/handlers";
import { createHandlers } from "./msw/handlers";

export function createMockServer(opts: MockApiOptions = {}) {
  return setupServer(...createHandlers({ sseDelayMs: 0, ...opts }));
}
