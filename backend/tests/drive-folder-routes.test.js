const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const jwt = require("jsonwebtoken");
const test = require("node:test");
const createDriveFolderRoutes = require("../src/routes/drive-folder.routes");

const jwtConfig = {
  secret: "drive-folder-tests-secret-with-at-least-32-bytes",
  expiresIn: "15m"
};
const users = [
  { id: "hr-id", name: "HR", email: "hr@example.test", role: "HR" },
  { id: "candidate-id", name: "Candidate", email: "candidate@example.test", role: "CANDIDATE" }
];

test("folder sync endpoints require authentication and an HR or admin role", async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/drive-folders", createDriveFolderRoutes({
    prismaClient: {
      user: {
        async findUnique({ where }) {
          return users.find((user) => user.id === where.id) || null;
        }
      }
    },
    jwtConfigProvider: () => jwtConfig,
    driveFolderSyncService: {
      async getStatus() {
        return { configured: true, connections: [] };
      }
    }
  }));
  const server = app.listen(0);
  await once(server, "listening");
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}/api/drive-folders`;

  try {
    const unauthenticated = await fetch(baseUrl);
    assert.equal(unauthenticated.status, 401);

    const candidateToken = jwt.sign({ sub: "candidate-id" }, jwtConfig.secret);
    const forbidden = await fetch(baseUrl, {
      headers: { authorization: `Bearer ${candidateToken}` }
    });
    assert.equal(forbidden.status, 403);

    const hrToken = jwt.sign({ sub: "hr-id" }, jwtConfig.secret);
    const allowed = await fetch(baseUrl, {
      headers: { authorization: `Bearer ${hrToken}` }
    });
    assert.equal(allowed.status, 200);
    assert.equal((await allowed.json()).data.configured, true);
  } finally {
    server.close();
    await once(server, "close");
  }
});
