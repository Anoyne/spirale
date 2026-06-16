import { execFileSync } from "node:child_process";
import { existsSync as fsExistsSync } from "node:fs";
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
    if (!fsExistsSync(execPath)) {
      logger.info({ execPath }, "Playwright Chromium binary not found — installing...");
      execFileSync("npx", ["playwright", "install", "chromium"], { stdio: "inherit" });
      logger.info("Playwright Chromium installed successfully");
    } else {
      logger.info({ execPath }, "Playwright Chromium binary found");
    }
  } catch (err) {
    logger.warn({ err }, "Could not verify/install Playwright Chromium — tests may fail");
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
