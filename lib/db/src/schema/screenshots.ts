import { pgTable, text, serial, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const screenshotsTable = pgTable("screenshots", {
  id: serial("id").primaryKey(),
  runId: integer("run_id").notNull(),
  stepIndex: integer("step_index"),
  imageUrl: text("image_url").notNull(),
  label: text("label"),
  capturedAt: timestamp("captured_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertScreenshotSchema = createInsertSchema(screenshotsTable).omit({ id: true });
export type InsertScreenshot = z.infer<typeof insertScreenshotSchema>;
export type Screenshot = typeof screenshotsTable.$inferSelect;
