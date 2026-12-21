const express = require("express");
const createAuthController = require("../controllers/auth.controller");
const { createAuthenticate, requireRole } = require("../middleware/auth.middleware");
const validateBody = require("../middleware/validate-body");
const { createAuthService } = require("../services/auth.service");
const { loginSchema, registerSchema } = require("../validators/auth.validators");

function createAuthRoutes({ prismaClient, jwtConfigProvider }) {
  const router = express.Router();
  const authService = createAuthService({ prismaClient, jwtConfigProvider });
  const controller = createAuthController({ authService });
  const authenticate = createAuthenticate({ authService, jwtConfigProvider });

  router.post(
    "/register",
    authenticate,
    requireRole("ADMIN"),
    validateBody(registerSchema),
    controller.register
  );
  router.post("/login", validateBody(loginSchema), controller.login);
  router.get("/me", authenticate, controller.me);

  return router;
}

module.exports = createAuthRoutes;
