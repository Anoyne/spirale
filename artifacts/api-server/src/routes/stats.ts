import { Router } from "express";
import { db, runsTable } from "@workspace/db";
import { desc } from "drizzle-orm";

const router = Router();

router.get("/stats", async (_req, res): Promise<void> => {
  const allRuns = await db.select().from(runsTable).orderBy(desc(runsTable.createdAt));

  const totalRuns = allRuns.length;
  const passedRuns = allRuns.filter(r => r.status === "passed").length;
  const failedRuns = allRuns.filter(r => r.status === "failed").length;
  const runningRuns = allRuns.filter(r => r.status === "running").length;
  const successRate = totalRuns > 0 ? (passedRuns / totalRuns) * 100 : 0;
  const recentRuns = allRuns.slice(0, 10);

  res.json({ totalRuns, passedRuns, failedRuns, runningRuns, successRate, recentRuns });
});

export default router;
