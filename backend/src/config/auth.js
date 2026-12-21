function getJwtConfig() {
  const secret = process.env.JWT_SECRET;
  const expiresIn = process.env.JWT_EXPIRES_IN;

  if (!secret || Buffer.byteLength(secret, "utf8") < 32 || !expiresIn) {
    const error = new Error("JWT authentication configuration is missing or invalid");
    error.code = "AUTH_CONFIG";
    throw error;
  }

  return { secret, expiresIn };
}

module.exports = { getJwtConfig };
