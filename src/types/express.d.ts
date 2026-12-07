import type { Types } from "mongoose";
import type { Role } from "../model/user.model.ts";

// What `authentication` (authentication/authUtils.ts) attaches to a request
// once the caller's access token has been verified.
declare global {
  namespace Express {
    interface Request {
      user?: { userId: string; remember?: boolean; role: Role };
      keyStore?: { _id: Types.ObjectId | string; publicKey: string };
    }
  }
}

export {};
