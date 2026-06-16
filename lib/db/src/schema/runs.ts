import { pgTable, text, serial, timestamp, integer, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const runsTable = pgTable("runs", {
  id: serial("id").primaryKey(),
  url: text("url").notNull(),
  instructions: text("instructions").notNull(),
  status: text("status").notNull().default("pending"), // pending | running | passed | failed
  totalSteps: integer("total_steps"),
  passedSteps: integer("passed_steps"),
  failedSteps: integer("failed_steps"),
  durationMs: integer("duration_ms"),
  errorMessage: text("error_message"),
  logs: jsonb("logs").$type<string[]>().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const insertRunSchema = createInsertSchema(runsTable).omit({ id: true, createdAt: true });
export type InsertRun = z.infer<typeof insertRunSchema>;
export type Run = typeof runsTable.$inferSelect;
