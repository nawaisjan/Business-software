import { defineConfig } from "drizzle-kit";

/** MariaDB/MySQL migrations (server): src/schema-mysql (generated from src/schema) plus the server-only src/schema-server. */
export default defineConfig({
  dialect: "mysql",
  schema: ["./src/schema-mysql/index.ts", "./src/schema-server/index.ts"],
  out: "./migrations-mysql",
});
