require("dotenv").config();

const prisma = require("../src/lib/prisma");
const { hashPassword } = require("../src/services/auth.service");
const { registerSchema } = require("../src/validators/auth.validators");

async function main() {
  const input = registerSchema.safeParse({
    name: process.env.ADMIN_NAME,
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD
  });

  if (!input.success) {
    throw new Error("Set valid ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD environment variables");
  }

  const { name, email, password } = input.data;
  const admin = await prisma.$transaction(async (transaction) => {
    const existingAdmin = await transaction.user.findFirst({
      where: { role: "ADMIN" },
      select: { id: true }
    });

    if (existingAdmin) {
      throw new Error("An administrator already exists");
    }

    return transaction.user.create({
      data: {
        name,
        email,
        password: await hashPassword(password),
        role: "ADMIN"
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true
      }
    });
  }, {
    isolationLevel: "Serializable"
  });

  console.log(`Initial administrator created for ${admin.email}`);
}

main()
  .catch((error) => {
    if (error.code === "P2002") {
      console.error("An account with this email already exists");
    } else if (error.message === "An administrator already exists") {
      console.error(error.message);
    } else {
      console.error("Could not create the initial administrator");
    }

    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
