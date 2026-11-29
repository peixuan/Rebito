import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Suites create real databases and sync files on the same test disk.
    maxWorkers: Math.min(4, availableParallelism()),
    include: ["tests/**/*.test.ts", "scripts/*.test.mjs"],
    coverage: {
      provider: "v8",
      include: [
        "src/**/*.ts",
        "client/api.ts",
        "client/library-archive.ts",
        "client/nes-cheats/*.ts",
        "client/locale-preference.ts",
        "client/runtime/console-locale.ts",
        "client/runtime/console-controls.ts",
        "client/runtime/touch-input.ts",
        "client/runtime/progress.ts",
        "client/runtime/save-files.ts",
        "client/runtime/live-edit.ts",
        "client/runtime/snapshot-edit.ts",
        "client/runtime/snapshot-edit-session.ts",
        "client/runtime/console-state.ts",
        "client/runtime/console-state-loader.ts",
        "client/runtime/console-guard.ts",
        "client/runtime/progress-sync.ts",
        "client/runtime/progress-recovery.ts",
        "client/controls/numbers.ts",
        "client/controls/editor-fields.ts",
      ],
      exclude: [
        "src/server/main.ts",
        "src/server/create-account.ts",
        "src/library/import-game.ts",
        "src/storage/maintain-storage.ts",
      ],
      reporter: ["text", "lcov"],
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 85 },
    },
  },
});
