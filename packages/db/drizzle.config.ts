import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgres://jiaoji:jiaoji@localhost:5432/jiaoji",
  },
  strict: true,
  verbose: true,
});
