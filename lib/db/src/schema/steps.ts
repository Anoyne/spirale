import { pgTable, text, serial, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const stepsTable = pgTable("steps", {
  id: serial("id").primaryKey(),
  runId: integer("run_id").notNull(),
  stepIndex: integer("step_index").notNull(),
  action: text("action").notNull(),
  description: text("description").notNull(),
  status: text("status").notNull().default("pending"), // pending | running | passed | failed | skipped
  durationMs: integer("duration_ms"),
  errorMessage: text("error_message"),
  selector: text("selector"),
  value: text("value"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const insertStepSchema = createInsertSchema(stepsTable).omit({ id: true, createdAt: true });
export type InsertStep = z.infer<typeof insertStepSchema>;
export type Step = typeof stepsTable.$inferSelect;
