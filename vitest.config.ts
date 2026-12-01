import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const alias = { "@": fileURLToPath(new URL("./src", import.meta.url)) };

export default defineConfig({
  test: {
    env: {
      APP_SECRET: "test-secret-test-secret-test-secret-0123",
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/docsentry_test",
      APP_URL: "http://localhost:3000",
    },
    projects: [
      { extends: true, resolve: { alias }, test: { name: "unit", include: ["tests/unit/**/*.test.ts"], environment: "node" } },
      {
        extends: true,
        resolve: { alias },
        test: {
          name: "db",
          include: ["tests/db/**/*.test.ts"],
          environment: "node",
          fileParallelism: false,
          globalSetup: ["tests/db/globalSetup.ts"],
          testTimeout: 20000,
        },
      },
    ],
  },
});
