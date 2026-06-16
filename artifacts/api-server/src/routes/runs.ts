import { Router } from "express";
import { db, runsTable, stepsTable, screenshotsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { executeRun } from "../lib/runner";
import { addSSEClient, removeSSEClient } from "../lib/sse";
import { streamPdfReport } from "../lib/pdf";
import {
  CreateRunBody,
  GetRunParams,
  ListRunsQueryParams,
} from "@workspace/api-zod";

const router = Router();

// GET /runs
router.get("/runs", async (req, res): Promise<void> => {
  const query = ListRunsQueryParams.safeParse(req.query);
  const limit = query.success ? (query.data.limit ?? 20) : 20;
  const offset = query.success ? (query.data.offset ?? 0) : 0;

  const runs = await db
    .select()
    .from(runsTable)
    .orderBy(desc(runsTable.createdAt))
    .limit(limit)
    .offset(offset);

  res.json(runs);
});

// POST /runs
router.post("/runs", async (req, res): Promise<void> => {
  const parsed = CreateRunBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request body", details: parsed.error.issues });
    return;
  }

  const [run] = await db
    .insert(runsTable)
    .values({ url: parsed.data.url, instructions: parsed.data.instructions })
    .returning();

  // Start the runner in background — do not await
  executeRun(run.id).catch((err: unknown) => {
    req.log.error({ err, runId: run.id }, "Runner error");
  });

  res.status(201).json(run);
});

// GET /runs/:id
router.get("/runs/:id", async (req, res): Promise<void> => {
  const params = GetRunParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid run id" });
    return;
  }
  const id = params.data.id;

  const [run] = await db.select().from(runsTable).where(eq(runsTable.id, id));
  if (!run) {
    res.status(404).json({});
    return;
  }
  res.json(run);
});

// DELETE /runs/:id
router.delete("/runs/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid run id" });
    return;
  }

  const [run] = await db.select().from(runsTable).where(eq(runsTable.id, id));
  if (!run) {
    res.status(404).json({});
    return;
  }

  await db.delete(stepsTable).where(eq(stepsTable.runId, id));
  await db.delete(screenshotsTable).where(eq(screenshotsTable.runId, id));
  await db.delete(runsTable).where(eq(runsTable.id, id));

  res.status(204).send();
});

// GET /runs/:id/steps
router.get("/runs/:id/steps", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid run id" }); return; }

  const steps = await db
    .select()
    .from(stepsTable)
    .where(eq(stepsTable.runId, id))
    .orderBy(stepsTable.stepIndex);

  res.json(steps);
});

// GET /runs/:id/screenshots
router.get("/runs/:id/screenshots", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid run id" }); return; }

  const screenshots = await db
    .select()
    .from(screenshotsTable)
    .where(eq(screenshotsTable.runId, id))
    .orderBy(screenshotsTable.capturedAt);

  res.json(screenshots);
});

// GET /runs/:id/stream  (SSE — not in OpenAPI)
router.get("/runs/:id/stream", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) { res.status(400).end(); return; }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  // Send a heartbeat immediately
  res.write(`: connected\n\n`);

  // If run is already done, replay stored data then close
  const [run] = await db.select().from(runsTable).where(eq(runsTable.id, id));
  if (run && (run.status === "passed" || run.status === "failed")) {
    const steps = await db.select().from(stepsTable).where(eq(stepsTable.runId, id)).orderBy(stepsTable.stepIndex);
    const screenshots = await db.select().from(screenshotsTable).where(eq(screenshotsTable.runId, id)).orderBy(screenshotsTable.capturedAt);
    // Replay logs first so the terminal shows the full execution history
    if (Array.isArray(run.logs)) {
      for (const message of run.logs) {
        res.write(`data: ${JSON.stringify({ type: "log", message })}\n\n`);
      }
    }
    for (const step of steps) {
      res.write(`data: ${JSON.stringify({ type: "step", step })}\n\n`);
    }
    for (const ss of screenshots) {
      res.write(`data: ${JSON.stringify({ type: "screenshot", screenshot: ss })}\n\n`);
    }
    res.write(`data: ${JSON.stringify({ type: "done", run })}\n\n`);
    res.end();
    return;
  }

  // Register as SSE subscriber
  addSSEClient(id, res);

  // Heartbeat every 15 seconds to keep connection alive
  const heartbeat = setInterval(() => {
    try { res.write(": heartbeat\n\n"); } catch { clearInterval(heartbeat); }
  }, 15000);

  req.on("close", () => {
    clearInterval(heartbeat);
    removeSSEClient(id, res);
  });
});

// GET /runs/:id/pdf
router.get("/runs/:id/pdf", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid run id" }); return; }

  const [run] = await db.select().from(runsTable).where(eq(runsTable.id, id));
  if (!run) { res.status(404).json({}); return; }

  const steps = await db
    .select()
    .from(stepsTable)
    .where(eq(stepsTable.runId, id))
    .orderBy(stepsTable.stepIndex);

  streamPdfReport(run, steps, res);
});

export default router;
