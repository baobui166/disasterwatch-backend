import { z } from "zod";
import LIMITS from "../core/limits.ts";
import { isObjectId } from "../helper/objectId.ts";
import { normalizeVnPhone } from "../helper/phone.ts";
import { HELP_CATEGORIES, URGENCIES } from "../model/helpRequest.model.ts";
import type { NewRequestInput } from "../services/helpRequest.service.ts";

const requiredText = (max: number) => z.string().trim().min(1).max(max);

// POST /help-requests. Every field is required; the phone is stored in one form.
export const createHelpRequestBody = z.object({
  category: z.enum(HELP_CATEGORIES),
  urgency: z.enum(URGENCIES),
  description: requiredText(LIMITS.DESCRIPTION),
  contactName: requiredText(LIMITS.PERSON_NAME),
  contactPhone: z
    .string()
    .max(LIMITS.PHONE)
    .transform((raw, ctx) => {
      const phone = normalizeVnPhone(raw);
      if (!phone) {
        ctx.addIssue({ code: "custom", message: "must be a Vietnamese phone number" });
        return z.NEVER;
      }
      return phone;
    }),
  location: z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
}) satisfies z.ZodType<NewRequestInput>;

// /help-requests/:id/...
export const helpRequestIdParams = z.object({
  id: z.string().refine(isObjectId, { message: "Invalid help request id" }),
});
