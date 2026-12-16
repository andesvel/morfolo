import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

/**
 * On macOS 27, Playwright's Firefox can't create its folder in the real
 * ~/Library/Application Support and exits, so there it gets a home of its own.
 */
function firefoxEnv(): Record<string, string | undefined> | undefined {
  if (process.platform !== "darwin") return undefined;
  const home = join(tmpdir(), "morfolo-firefox-home");
  mkdirSync(home, { recursive: true });
  return { ...process.env, CFFIXED_USER_HOME: home };
}

// Tests run in real browsers: the engine needs Workers, OffscreenCanvas,
// Cache Storage and WebAssembly, none of which a DOM emulation provides.
export default defineConfig({
  optimizeDeps: { exclude: ["@ffmpeg/ffmpeg"] },
  test: {
    include: ["test/**/*.test.ts"],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [
        { browser: "chromium" },
        { browser: "firefox", provider: playwright({ launchOptions: { env: firefoxEnv() } }) },
        { browser: "webkit" },
      ],
    },
  },
});
