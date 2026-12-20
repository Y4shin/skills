import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The loop integration tests drive whole chains through many git
    // subprocesses, and the Windows runner needs more than the 5s default.
    testTimeout: 30_000,
  },
});
