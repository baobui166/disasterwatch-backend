import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // `import` runs before any code in a test file, so a test cannot set this
    // itself before the auth config reads it. The value does not matter here.
    env: { PASSWORD_PEPPER: "test-pepper" },
  },
});
