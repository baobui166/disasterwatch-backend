import { z } from "zod";
import LIMITS from "../core/limits.ts";
import { isObjectId } from "../helper/objectId.ts";
import { normalizeVnPhone } from "../helper/phone.ts";

// Fields more than one request body or query takes.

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

// A MongoDB id; `what` names it in the message ("Invalid team id").
export const objectId = (what?: string) =>
  z.string().refine(isObjectId, { message: what ? `Invalid ${what} id` : "Invalid id" });

// A place: where help is needed, or where a team is based.
export const latLng = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

// The account holder's name.
export const personName = z.string().trim().min(1, "Name is required").max(LIMITS.PERSON_NAME);
