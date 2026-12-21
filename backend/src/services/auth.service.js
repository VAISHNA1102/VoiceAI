const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const SALT_ROUNDS = 12;

function toPublicUser(user) {
  if (!user) {
    return null;
  }

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt
  };
}

async function hashPassword(password) {
  return bcrypt.hash(password, SALT_ROUNDS);
}

function createAuthService({ prismaClient, jwtConfigProvider }) {
  return {
    async registerHrUser({ name, email, password }) {
      const hashedPassword = await hashPassword(password);
      const user = await prismaClient.user.create({
        data: {
          name,
          email,
          password: hashedPassword,
          role: "HR"
        }
      });

      return toPublicUser(user);
    },

    async login({ email, password }) {
      const user = await prismaClient.user.findUnique({ where: { email } });

      if (!user || !(await bcrypt.compare(password, user.password))) {
        return null;
      }

      const { secret, expiresIn } = jwtConfigProvider();
      const token = jwt.sign({}, secret, {
        subject: user.id,
        expiresIn
      });

      return { user: toPublicUser(user), token };
    },

    async findUserById(id) {
      const user = await prismaClient.user.findUnique({ where: { id } });
      return toPublicUser(user);
    }
  };
}

module.exports = { createAuthService, hashPassword };
