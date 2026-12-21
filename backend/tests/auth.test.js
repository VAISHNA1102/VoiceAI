const assert = require("node:assert/strict");
const { once } = require("node:events");
const test = require("node:test");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const createApp = require("../src/app");

const jwtConfig = {
  secret: "test-secret-that-is-long-enough-for-auth-tests",
  expiresIn: "15m"
};

function createFakePrisma() {
  const users = [];
  let nextId = 1;

  return {
    users,
    user: {
      async create({ data }) {
        if (users.some((user) => user.email === data.email)) {
          const error = new Error("Unique constraint failed");
          error.code = "P2002";
          throw error;
        }

        const user = {
          id: String(nextId++),
          ...data,
          createdAt: new Date(),
          updatedAt: new Date()
        };
        users.push(user);
        return user;
      },

      async findUnique({ where }) {
        return users.find((user) =>
          where.id ? user.id === where.id : user.email === where.email
        ) || null;
      }
    }
  };
}

async function startTestServer(app) {
  const server = app.listen(0);
  await once(server, "listening");
  return {
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}`
  };
}

test("registration, login, and protected routes enforce HR authentication", async (t) => {
  const prismaClient = createFakePrisma();
  const admin = await prismaClient.user.create({
    data: {
      name: "Test Admin",
      email: "admin@example.test",
      password: await bcrypt.hash("test-admin-password", 4),
      role: "ADMIN"
    }
  });
  const adminToken = jwt.sign({}, jwtConfig.secret, { subject: admin.id, expiresIn: "15m" });
  const app = createApp({
    prismaClient,
    jwtConfigProvider: () => jwtConfig
  });
  const { server, baseUrl } = await startTestServer(app);

  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));

  const unauthorizedRegistration = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "HR User",
      email: "hr@example.test",
      password: "a-secure-password"
    })
  });
  assert.equal(unauthorizedRegistration.status, 401);

  const registration = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${adminToken}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "HR User",
      email: "HR@Example.Test",
      password: "a-secure-password"
    })
  });
  const registeredBody = await registration.json();
  assert.equal(registration.status, 201);
  assert.equal(registeredBody.data.user.role, "HR");
  assert.equal("password" in registeredBody.data.user, false);
  assert.notEqual(prismaClient.users[1].password, "a-secure-password");

  const hrToken = jwt.sign({}, jwtConfig.secret, {
    subject: prismaClient.users[1].id,
    expiresIn: "15m"
  });
  const hrRegistrationAttempt = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${hrToken}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "Another HR User",
      email: "another-hr@example.test",
      password: "another-secure-password"
    })
  });
  assert.equal(hrRegistrationAttempt.status, 403);

  const duplicateRegistration = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${adminToken}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "HR User",
      email: "hr@example.test",
      password: "a-secure-password"
    })
  });
  assert.equal(duplicateRegistration.status, 409);

  const roleEscalationAttempt = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${adminToken}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "Another Admin",
      email: "another-admin@example.test",
      password: "another-secure-password",
      role: "ADMIN"
    })
  });
  assert.equal(roleEscalationAttempt.status, 400);

  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "hr@example.test",
      password: "a-secure-password"
    })
  });
  const loginBody = await login.json();
  assert.equal(login.status, 200);
  assert.equal(loginBody.data.user.role, "HR");
  assert.equal("password" in loginBody.data.user, false);
  assert.equal(typeof loginBody.data.token, "string");

  const invalidLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "hr@example.test",
      password: "incorrect-password"
    })
  });
  assert.equal(invalidLogin.status, 401);
  assert.deepEqual(await invalidLogin.json(), {
    success: false,
    message: "Invalid email or password"
  });

  const unauthenticatedMe = await fetch(`${baseUrl}/api/auth/me`);
  assert.equal(unauthenticatedMe.status, 401);

  const expiredToken = jwt.sign({}, jwtConfig.secret, {
    subject: prismaClient.users[1].id,
    expiresIn: -1
  });
  const expiredMe = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { authorization: `Bearer ${expiredToken}` }
  });
  assert.equal(expiredMe.status, 401);

  const authenticatedMe = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { authorization: `Bearer ${loginBody.data.token}` }
  });
  const meBody = await authenticatedMe.json();
  assert.equal(authenticatedMe.status, 200);
  assert.equal(meBody.data.user.email, "hr@example.test");
  assert.equal("password" in meBody.data.user, false);
});
