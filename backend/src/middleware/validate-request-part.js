function validateRequestPart(part, schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req[part]);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: `Invalid request ${part}`,
        errors: result.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message
        }))
      });
    }

    req.validatedRequest = req.validatedRequest || {};
    req.validatedRequest[part] = result.data;
    return next();
  };
}

module.exports = validateRequestPart;
