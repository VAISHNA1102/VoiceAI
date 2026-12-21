const express = require("express");
const prisma = require("../lib/prisma");

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.status(200).json({
      success: true,
      message: "Database connection is healthy"
    });
  } catch (error) {
    console.error("Database health check failed:", error.code || "UNKNOWN_ERROR");
    return res.status(503).json({
      success: false,
      message: "Database connection unavailable"
    });
  }
});

module.exports = router;
