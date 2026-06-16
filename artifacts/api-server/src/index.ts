import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import app from "./app";
import { logger } from "./lib/logger";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

async function ensureChromium(): Promise<void> {
  try {
    const { chromium } = await import("playwright");
    const execPath = chromium.executablePath();
    if (!existsSync(execPath)) {
      logger.info({ execPath }, "Playwright Chromium binary not found — installing...");
      // Resolve playwright CLI via require (works without npx in PATH)
      const requireFn = createRequire(import.meta.url);
      const playwrightDir = path.dirname(requireFn.resolve("playwright/package.json"));
      const playwrightCli = path.join(playwrightDir, "cli.js");
      execFileSync(process.execPath, [playwrightCli, "install", "chromium"], {
        stdio: "inherit",
        timeout: 120_000,
      });
      logger.info("Playwright Chromium installed successfully");
    } else {
      logger.info({ execPath }, "Playwright Chromium binary found");
    }
  } catch (err) {
    logger.error({ err }, "Failed to install Playwright Chromium — browser tests will fail");
  }
}

await ensureChromium();

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});
