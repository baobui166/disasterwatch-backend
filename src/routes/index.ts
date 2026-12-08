import express from "express";
import authRouter from "./auth.route.ts";
import eventRouter from "./event.route.ts";
import helpRequestRouter from "./helpRequest.route.ts";

const router = express.Router();

router.use("/auth", authRouter);
router.use("/events", eventRouter);
router.use("/help-requests", helpRequestRouter);

export default router;
