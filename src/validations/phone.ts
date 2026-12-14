import { z } from "zod";
import LIMITS from "../core/limits.ts";
import { normalizeVnPhone } from "../helper/phone.ts";

// A Vietnamese phone number, required, stored in one form ("0912345678"):
// the account's, a help request's contact and a team leader's.
export const vnPhone = z
  .string()
  .max(LIMITS.PHONE)
  .transform((raw, ctx) => {
    const phone = normalizeVnPhone(raw);
    if (!phone) {
      ctx.addIssue({ code: "custom", message: "must be a Vietnamese phone number" });
      return z.NEVER;
    }
    return phone;
  });
