"use strict";

const { OK } = require("../core/success.response");
const userService = require("../services/user.service");

class UserController {
  getMe = async (req, res, next) => {
    const user = await userService.getProfile(req.user.userId);
    new OK({ message: "OK", metadata: { user } }).send(res);
  };
}

module.exports = new UserController();
