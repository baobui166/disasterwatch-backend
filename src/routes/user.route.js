"use strict";

const express = require("express");
const userController = require("../controllers/user.controller");
const { authentication } = require("../authentication/authUtils");
const { apiUserLimiter } = require("../middlewares/rateLimiter.middleware");
const { asyncHandler } = require("../helper/asyncHandler");

const router = express.Router();

router.use(authentication, apiUserLimiter);
router.get("/me", asyncHandler(userController.getMe));

module.exports = router;
