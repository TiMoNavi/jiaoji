import type { eventPosts } from "../db";

export type PostRow = typeof eventPosts.$inferSelect;
