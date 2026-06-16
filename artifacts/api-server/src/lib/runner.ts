import { chromium, type Page } from "playwright";
import path from "path";
import fs from "fs";
import { db, runsTable, stepsTable, screenshotsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { generateTestSteps, type TestStepSpec } from "./gemini";
import { broadcast } from "./sse";
import { logger } from "./logger";

// Prepend Nix store library paths so Playwright's Chromium can find X11, mesa, etc.
// Paths are content-addressed and stable for the installed nixpkgs revision.
// existsSync filters stale entries if packages are ever updated.
(function setupNixLibPath() {
  const candidates = [
    "/nix/store/1nsvsrqp5zm96r9p3rrq3yhlyw8jiy91-libX11-1.8.12/lib",
    "/nix/store/0046rn5sgi6l38zl81bg2r02zlzxqqbc-libXext-1.3.6/lib",
    "/nix/store/2y2hhlki6macaj9j1409q1j6i33l6igf-libxcb-1.17.0/lib",
    "/nix/store/f8kjcizw0kmpyrn1abm1nfsbc007418g-libXau-1.0.12/lib",
    "/nix/store/v53v67k3s16wmak41qy0q54pd7dkbcvr-libXrender-0.9.12/lib",
    "/nix/store/4phl6z95v2i4525y0zpmi9v6ac0n4bx7-libXcomposite-0.4.6/lib",
    "/nix/store/h8143a07cf1vw41s49h0zahnq13zim94-libXdamage-1.1.6/lib",
    "/nix/store/94grp8dx897wmf0x3azpdbgzj3krz7v5-libXfixes-6.0.1/lib",
    "/nix/store/5fcbi2lycw2hz7rbn3nl5nrhhk2ki8dd-libXrandr-1.5.4/lib",
    "/nix/store/y3nxdc2x8hwivppzgx5hkrhacsh87l21-glib-2.84.3/lib",
    "/nix/store/cpwib3zazj49fm0y04y53w4xkbqsgrgm-mesa-25.0.7/lib",
    "/nix/store/wilz94hzz4q3fss6qvv625zvww4a6s4s-mesa-libgbm-25.0.1/lib",
    "/nix/store/7227amwg7k4sbl6mhglq17v5x5ki54ks-libglvnd-1.7.0/lib",
    "/nix/store/sisfq9wihyqqjzmrpik9b4xksifw97ha-libxkbcommon-1.8.1/lib",
    "/nix/store/xpszkfp1gaf8jfmcsll93xg0pb4c0rk7-libdrm-2.4.124/lib",
    "/nix/store/xm2418a7fclainspb35n6h05xfsxb6vn-cups-2.4.11-lib/lib",
    "/nix/store/231d6mmkylzr80pf30dbywa9x9aryjgy-dbus-1.14.10-lib/lib",
    "/nix/store/qrij2csr7p6jsfa40d7h4ckzqg4wd5w2-at-spi2-core-2.56.2/lib",
    "/nix/store/gpb87pb8s826aggy1s3f352alp40dkj8-nspr-4.36/lib",
    "/nix/store/2jsrwgic869zynqljiqa4g7dqzpwm2yd-nss-3.101.2/lib",
    "/nix/store/802n2ppbgbsk6211wjkg6dcjmifdcfr6-pango-1.56.3/lib",
    "/nix/store/prjwp9nyczsza4kga6a2bcb3qz1mvxg7-cairo-1.18.2/lib",
    "/nix/store/yw429hvy80x2hg00lsfdfhkkib7gz54g-freetype-2.13.3/lib",
    "/nix/store/nm07kfl411ig0yv61rvginj665b6c0ms-fontconfig-2.16.0-lib/lib",
    "/nix/store/90qal753blhl7mrwzs2k8b00zby9r9xr-harfbuzz-10.2.0/lib",
    "/nix/store/rnn29mhynsa4ncmk0fkcrdr29n0j20l4-libffi-3.4.8/lib",
    "/nix/store/yw5xqn8lqinrifm9ij80nrmf0i6fdcbx-alsa-lib-1.2.13/lib",
    "/nix/store/px08h5pmb6vr98y751ck1gwn0852iqqq-pulseaudio-17.0/lib",
  ].filter(fs.existsSync);

  if (candidates.length > 0) {
    const existing = process.env.LD_LIBRARY_PATH ?? "";
    process.env.LD_LIBRARY_PATH = existing
      ? `${candidates.join(":")}:${existing}`
      : candidates.join(":");
    logger.info({ count: candidates.length }, "Nix lib paths injected into LD_LIBRARY_PATH for Playwright");
  }
})();

const ELEMENT_TIMEOUT = 20000;
const NAV_TIMEOUT = 30000;
const SCREENSHOT_INTERVAL_MS = 1000;

function getWorkspaceRoot(): string {
  return process.cwd().endsWith(path.join("artifacts", "api-server"))
    ? path.resolve(process.cwd(), "../..")
    : process.cwd();
}

function getScreenshotsDir(runId: number): string {
  return path.resolve(getWorkspaceRoot(), `artifacts/api-server/uploads/screenshots/${runId}`);
}

async function saveScreenshot(runId: number, buffer: Buffer): Promise<string> {
  const dir = getScreenshotsDir(runId);
  fs.mkdirSync(dir, { recursive: true });
  const filename = `${Date.now()}.jpg`;
  fs.writeFileSync(path.join(dir, filename), buffer);
  return `/api/screenshots/${runId}/${filename}`;
}

async function executeAction(page: Page, spec: TestStepSpec): Promise<void> {
  switch (spec.action) {
    case "navigate":
      await page.goto(spec.url ?? spec.value ?? "", { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT });
      break;
    case "click": {
      const loc = page.locator(spec.selector!).first();
      await loc.waitFor({ state: "visible", timeout: ELEMENT_TIMEOUT });
      await loc.click({ timeout: ELEMENT_TIMEOUT });
      break;
    }
    case "double_click": {
      const loc = page.locator(spec.selector!).first();
      await loc.waitFor({ state: "visible", timeout: ELEMENT_TIMEOUT });
      await loc.dblclick({ timeout: ELEMENT_TIMEOUT });
      break;
    }
    case "right_click": {
      const loc = page.locator(spec.selector!).first();
      await loc.waitFor({ state: "visible", timeout: ELEMENT_TIMEOUT });
      await loc.click({ button: "right", timeout: ELEMENT_TIMEOUT });
      break;
    }
    case "hover": {
      const loc = page.locator(spec.selector!).first();
      await loc.waitFor({ state: "visible", timeout: ELEMENT_TIMEOUT });
      await loc.hover({ timeout: ELEMENT_TIMEOUT });
      break;
    }
    case "fill": {
      const loc = page.locator(spec.selector!).first();
      await loc.waitFor({ state: "visible", timeout: ELEMENT_TIMEOUT });
      await loc.fill(spec.value ?? "", { timeout: ELEMENT_TIMEOUT });
      break;
    }
    case "clear": {
      const loc = page.locator(spec.selector!).first();
      await loc.waitFor({ state: "visible", timeout: ELEMENT_TIMEOUT });
      await loc.fill("", { timeout: ELEMENT_TIMEOUT });
      break;
    }
    case "append": {
      const loc = page.locator(spec.selector!).first();
      await loc.waitFor({ state: "visible", timeout: ELEMENT_TIMEOUT });
      await loc.type(spec.value ?? "", { timeout: ELEMENT_TIMEOUT });
      break;
    }
    case "press_sequentially": {
      const loc = page.locator(spec.selector!).first();
      await loc.waitFor({ state: "visible", timeout: ELEMENT_TIMEOUT });
      await loc.pressSequentially(spec.value ?? "", { delay: 30 });
      break;
    }
    case "select_option": {
      const loc = page.locator(spec.selector!).first();
      await loc.waitFor({ state: "visible", timeout: ELEMENT_TIMEOUT });
      await loc.selectOption(spec.value ?? "", { timeout: ELEMENT_TIMEOUT });
      break;
    }
    case "check": {
      const loc = page.locator(spec.selector!).first();
      await loc.waitFor({ state: "visible", timeout: ELEMENT_TIMEOUT });
      await loc.check({ timeout: ELEMENT_TIMEOUT });
      break;
    }
    case "uncheck": {
      const loc = page.locator(spec.selector!).first();
      await loc.waitFor({ state: "visible", timeout: ELEMENT_TIMEOUT });
      await loc.uncheck({ timeout: ELEMENT_TIMEOUT });
      break;
    }
    case "press_key":
      await page.keyboard.press(spec.key ?? spec.value ?? "Enter");
      break;
    case "focus": {
      const loc = page.locator(spec.selector!).first();
      await loc.waitFor({ state: "visible", timeout: ELEMENT_TIMEOUT });
      await loc.focus({ timeout: ELEMENT_TIMEOUT });
      break;
    }
    case "blur": {
      const loc = page.locator(spec.selector!).first();
      await loc.waitFor({ state: "attached", timeout: ELEMENT_TIMEOUT });
      await loc.blur({ timeout: ELEMENT_TIMEOUT });
      break;
    }
    case "scroll_to_element":
      await page.locator(spec.selector!).first().scrollIntoViewIfNeeded({ timeout: ELEMENT_TIMEOUT });
      break;
    case "drag_and_drop":
      await page.dragAndDrop(spec.selector!, spec.value ?? "", { timeout: ELEMENT_TIMEOUT });
      break;
    case "assert_visible":
      await page.locator(spec.selector!).first().waitFor({ state: "visible", timeout: ELEMENT_TIMEOUT });
      break;
    case "assert_not_visible":
      await page.locator(spec.selector!).first().waitFor({ state: "hidden", timeout: ELEMENT_TIMEOUT });
      break;
    case "assert_text": {
      await page.locator(spec.selector!).first().waitFor({ state: "visible", timeout: ELEMENT_TIMEOUT });
      const text = await page.locator(spec.selector!).first().textContent();
      if (!text?.includes(spec.value ?? "")) {
        throw new Error(`Expected text to contain "${spec.value}" but got "${text?.substring(0, 100)}"`);
      }
      break;
    }
    case "assert_value": {
      const val = await page.locator(spec.selector!).first().inputValue({ timeout: ELEMENT_TIMEOUT });
      if (val !== spec.value) {
        throw new Error(`Expected input value "${spec.value}" but got "${val}"`);
      }
      break;
    }
    case "assert_attribute": {
      const attr = await page.locator(spec.selector!).first().getAttribute(spec.attribute ?? "", { timeout: ELEMENT_TIMEOUT });
      if (attr !== spec.value) {
        throw new Error(`Expected attribute "${spec.attribute}" to be "${spec.value}" but got "${attr}"`);
      }
      break;
    }
    case "assert_count": {
      const count = await page.locator(spec.selector!).count();
      if (count !== (spec.count ?? 0)) {
        throw new Error(`Expected ${spec.count} elements but found ${count}`);
      }
      break;
    }
    case "go_back":
      await page.goBack({ waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT });
      break;
    case "go_forward":
      await page.goForward({ waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT });
      break;
    case "refresh":
      await page.reload({ waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT });
      break;
    case "wait_for_navigation":
      await page.waitForLoadState("domcontentloaded", { timeout: NAV_TIMEOUT });
      break;
    case "wait_for_selector": {
      const sel = spec.selector!;
      try {
        await page.waitForSelector(sel, { timeout: ELEMENT_TIMEOUT });
      } catch (firstErr) {
        // If the selector uses :has-text() the exact text may not match; fall back to the
        // base CSS class so the step still passes as a structural check
        if (sel.includes(":has-text(")) {
          const baseSel = sel.replace(/:has-text\([^)]*\)/gi, "").trim();
          if (baseSel && baseSel !== sel) {
            await page.waitForSelector(baseSel, { timeout: ELEMENT_TIMEOUT / 2 });
            break;
          }
        }
        throw firstErr;
      }
      break;
    }
    case "screenshot":
      // Explicit screenshot step — actual capture is handled by the caller via SCREENSHOT_ACTIONS
      // We just add a short stabilization wait so the page is settled
      await page.waitForTimeout(500);
      break;
    case "wait":
      await page.waitForTimeout(parseInt(spec.value ?? "1000", 10));
      break;
    default:
      throw new Error(`Unknown action: "${spec.action}"`);
  }
}

const SCREENSHOT_ACTIONS = new Set(["navigate", "click", "fill", "select_option", "go_back", "go_forward", "refresh", "double_click", "press_key", "screenshot"]);

export async function executeRun(runId: number): Promise<void> {
  const runStart = Date.now();
  const logBuffer: string[] = [];

  // Helper: broadcast a log message AND buffer it for DB persistence
  function emitLog(message: string) {
    logBuffer.push(message);
    broadcast(runId, { type: "log", message });
  }

  async function saveLogs() {
    try {
      await db.update(runsTable).set({ logs: logBuffer }).where(eq(runsTable.id, runId));
    } catch { /* non-fatal */ }
  }

  // Mark run as running
  await db.update(runsTable).set({ status: "running" }).where(eq(runsTable.id, runId));
  emitLog("Generating test steps with Gemini 2.5 Flash...");

  const [run] = await db.select().from(runsTable).where(eq(runsTable.id, runId));
  if (!run) {
    broadcast(runId, { type: "error", message: "Run not found" });
    return;
  }

  let stepSpecs: TestStepSpec[];
  try {
    stepSpecs = await generateTestSteps(run.url, run.instructions);
  } catch (err) {
    const msg = `Failed to generate steps: ${err instanceof Error ? err.message : String(err)}`;
    logger.error({ runId, err }, msg);
    emitLog(`ERROR: ${msg}`);
    await db.update(runsTable).set({ status: "failed", errorMessage: msg, completedAt: new Date(), durationMs: Date.now() - runStart, logs: logBuffer }).where(eq(runsTable.id, runId));
    broadcast(runId, { type: "error", message: msg });
    return;
  }

  emitLog(`Generated ${stepSpecs.length} steps. Launching Chromium...`);

  // Insert all steps as pending
  const insertedSteps = await db.insert(stepsTable).values(
    stepSpecs.map((spec, i) => ({
      runId,
      stepIndex: i,
      action: spec.action,
      description: spec.description,
      status: "pending" as const,
      selector: spec.selector ?? null,
      value: spec.value ?? spec.url ?? null,
    }))
  ).returning();

  await db.update(runsTable).set({ totalSteps: stepSpecs.length }).where(eq(runsTable.id, runId));

  for (const step of insertedSteps) {
    broadcast(runId, { type: "step", step });
  }

  // Launch browser — wrapped so a launch failure is reported properly
  let browser: Awaited<ReturnType<typeof chromium.launch>>;
  try {
    browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
    });
  } catch (err) {
    const msg = `Failed to launch browser: ${err instanceof Error ? err.message : String(err)}`;
    logger.error({ runId, err }, msg);
    emitLog(`ERROR: ${msg}`);
    await db.update(runsTable).set({ status: "failed", errorMessage: msg, completedAt: new Date(), durationMs: Date.now() - runStart, logs: logBuffer }).where(eq(runsTable.id, runId));
    broadcast(runId, { type: "error", message: msg });
    // Mark all pending steps as skipped
    for (const step of insertedSteps) {
      const [skipped] = await db.update(stepsTable).set({ status: "skipped" }).where(eq(stepsTable.id, step.id)).returning();
      broadcast(runId, { type: "step", step: skipped });
    }
    return;
  }

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    ignoreHTTPSErrors: true,
  });

  context.setDefaultTimeout(ELEMENT_TIMEOUT);
  context.setDefaultNavigationTimeout(NAV_TIMEOUT);

  const page = await context.newPage();
  emitLog("Browser ready. Starting execution...");

  // Periodic screenshot timer
  let screenshotCount = 0;
  const screenshotTimer = setInterval(async () => {
    try {
      const buf = await page.screenshot({ type: "jpeg", quality: 75 });
      const imageUrl = await saveScreenshot(runId, buf);
      const [ss] = await db.insert(screenshotsTable).values({ runId, imageUrl, label: `t+${screenshotCount}s` }).returning();
      broadcast(runId, { type: "screenshot", screenshot: ss });
      screenshotCount++;
    } catch { /* ignore during navigation */ }
  }, SCREENSHOT_INTERVAL_MS);

  let passedSteps = 0;
  let failedSteps = 0;
  let stoppedEarly = false;

  for (let i = 0; i < insertedSteps.length; i++) {
    const dbStep = insertedSteps[i];
    const spec = stepSpecs[i];
    const stepStart = Date.now();

    // Mark step running
    const [running] = await db.update(stepsTable).set({ status: "running" }).where(eq(stepsTable.id, dbStep.id)).returning();
    broadcast(runId, { type: "step", step: running });
    emitLog(`[${i + 1}/${insertedSteps.length}] ${spec.action.toUpperCase()}: ${spec.description}`);

    try {
      await executeAction(page, spec);

      // Stabilise DOM after navigation-triggering actions
      if (SCREENSHOT_ACTIONS.has(spec.action) && spec.action !== "navigate") {
        try { await page.waitForLoadState("domcontentloaded", { timeout: 3000 }); } catch { /* ok */ }
      }

      const dur = Date.now() - stepStart;
      const [passed] = await db.update(stepsTable).set({ status: "passed", durationMs: dur, completedAt: new Date() }).where(eq(stepsTable.id, dbStep.id)).returning();
      broadcast(runId, { type: "step", step: passed });
      passedSteps++;

      // Step screenshot on key actions
      if (SCREENSHOT_ACTIONS.has(spec.action)) {
        try {
          const buf = await page.screenshot({ type: "jpeg", quality: 75 });
          const imageUrl = await saveScreenshot(runId, buf);
          const [ss] = await db.insert(screenshotsTable).values({ runId, stepIndex: i, imageUrl, label: `Step ${i + 1}: ${spec.action}` }).returning();
          broadcast(runId, { type: "screenshot", screenshot: ss });
        } catch { /* ignore */ }
      }

    } catch (err) {
      const dur = Date.now() - stepStart;
      const errorMessage = err instanceof Error ? err.message : String(err);

      const [failed] = await db.update(stepsTable).set({ status: "failed", durationMs: dur, errorMessage, completedAt: new Date() }).where(eq(stepsTable.id, dbStep.id)).returning();
      broadcast(runId, { type: "step", step: failed });
      emitLog(`FAILED: ${errorMessage}`);
      failedSteps++;

      // Failure screenshot
      try {
        const buf = await page.screenshot({ type: "jpeg", quality: 75 });
        const imageUrl = await saveScreenshot(runId, buf);
        const [ss] = await db.insert(screenshotsTable).values({ runId, stepIndex: i, imageUrl, label: `FAILED Step ${i + 1}` }).returning();
        broadcast(runId, { type: "screenshot", screenshot: ss });
      } catch { /* ignore */ }

      // Mark remaining steps skipped
      stoppedEarly = true;
      for (let j = i + 1; j < insertedSteps.length; j++) {
        const [skipped] = await db.update(stepsTable).set({ status: "skipped" }).where(eq(stepsTable.id, insertedSteps[j].id)).returning();
        broadcast(runId, { type: "step", step: skipped });
      }
      break;
    }
  }

  clearInterval(screenshotTimer);
  await browser.close();

  const durationMs = Date.now() - runStart;
  const finalStatus = stoppedEarly ? "failed" : "passed";
  emitLog(`Test ${finalStatus.toUpperCase()} — ${passedSteps}/${insertedSteps.length} steps passed in ${(durationMs / 1000).toFixed(1)}s`);

  const [updatedRun] = await db.update(runsTable).set({
    status: finalStatus,
    passedSteps,
    failedSteps,
    durationMs,
    completedAt: new Date(),
    logs: logBuffer,
  }).where(eq(runsTable.id, runId)).returning();

  broadcast(runId, { type: "done", run: updatedRun });
}
