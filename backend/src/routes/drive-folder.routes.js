const express = require("express");
const { z } = require("zod");
const { createAuthenticate, requireRole } =
  require("../middleware/auth.middleware");
const { createAuthService } = require("../services/auth.service");

const connectFolderSchema = z.object({
  folderUrl: z.string().trim().min(1).max(2048)
}).strict();
const connectionParamsSchema = z.object({
  connectionId: z.string().min(1).max(200)
});

function createDriveFolderRoutes({
  prismaClient,
  jwtConfigProvider,
  driveFolderSyncService
}) {
  const router = express.Router();
  const authService = createAuthService({ prismaClient, jwtConfigProvider });
  const authenticate = createAuthenticate({ authService, jwtConfigProvider });

  router.use(authenticate, requireRole("ADMIN", "HR"));
  router.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    return next();
  });

  router.get("/", async (req, res, next) => {
    try {
      return res.status(200).json({
        success: true,
        data: await driveFolderSyncService.getStatus()
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post("/", async (req, res, next) => {
    const parsedBody = connectFolderSchema.safeParse(req.body);
    if (!parsedBody.success) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid Google Drive folder link."
      });
    }

    try {
      const data = await driveFolderSyncService.connectFolder(
        parsedBody.data.folderUrl,
        req.user
      );
      return res.status(201).json({ success: true, data });
    } catch (error) {
      if (error.statusCode && error.publicMessage) {
        return res.status(error.statusCode).json({
          success: false,
          message: error.publicMessage,
          code: error.code
        });
      }
      return next(error);
    }
  });

  router.post("/:connectionId/sync", async (req, res, next) => {
    const parsedParams = connectionParamsSchema.safeParse(req.params);
    if (!parsedParams.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid Drive folder connection."
      });
    }

    try {
      const data = await driveFolderSyncService.syncConnection(
        parsedParams.data.connectionId,
        req.user
      );
      return res.status(200).json({ success: true, data });
    } catch (error) {
      if (error.statusCode && error.publicMessage) {
        return res.status(error.statusCode).json({
          success: false,
          message: error.publicMessage,
          code: error.code
        });
      }
      return next(error);
    }
  });

  return router;
}

module.exports = createDriveFolderRoutes;
