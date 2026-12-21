const jwt = require("jsonwebtoken");

function createAuthenticate({ authService, jwtConfigProvider }) {
  return async (req, res, next) => {
    const authorization = req.get("authorization");

    if (!authorization || !authorization.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    let jwtConfig;
    try {
      jwtConfig = jwtConfigProvider();
    } catch (error) {
      return next(error);
    }

    let payload;
    try {
      payload = jwt.verify(authorization.slice(7), jwtConfig.secret);
    } catch (error) {
      if (error.name === "TokenExpiredError" || error.name === "JsonWebTokenError") {
        return res.status(401).json({
          success: false,
          message: "Authentication token is invalid or expired"
        });
      }

      return next(error);
    }

    if (!payload || typeof payload.sub !== "string") {
      return res.status(401).json({
        success: false,
        message: "Authentication token is invalid or expired"
      });
    }

    try {
      const user = await authService.findUserById(payload.sub);

      if (!user) {
        return res.status(401).json({
          success: false,
          message: "Authentication token is invalid or expired"
        });
      }

      req.user = user;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to perform this action"
      });
    }

    return next();
  };
}

module.exports = { createAuthenticate, requireRole };
