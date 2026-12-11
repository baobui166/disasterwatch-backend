import { z } from "zod";
import { STATS_RANGES } from "../services/statsWindow.ts";

// GET /admin/stats. Seven days unless the page asks for another range.
export const statsQuery = z.object({ range: z.enum(STATS_RANGES).default("7d") });
