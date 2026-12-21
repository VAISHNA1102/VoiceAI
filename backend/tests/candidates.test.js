const assert = require("node:assert/strict");
const { once } = require("node:events");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const createApp = require("../src/app");

const jwtConfig = {
  secret: "candidate-tests-secret-with-at-least-32-bytes",
  expiresIn: "15m"
};

function matchesCondition(value, condition) {
  if (condition === null) {
    return value === null || value === undefined;
  }

  if (!condition || typeof condition !== "object" || condition instanceof Date) {
    return value === condition;
  }

  const insensitive = condition.mode === "insensitive";
  const normalize = (input) => insensitive && typeof input === "string"
    ? input.toLowerCase()
    : input;

  if (Object.hasOwn(condition, "equals")
      && normalize(value) !== normalize(condition.equals)) {
    return false;
  }

  if (Object.hasOwn(condition, "contains")) {
    if (typeof value !== "string"
        || !normalize(value).includes(normalize(condition.contains))) {
      return false;
    }
  }

  if (Object.hasOwn(condition, "not")
      && matchesCondition(value, condition.not)) {
    return false;
  }

  return true;
}

function matchesWhere(record, where) {
  return Object.entries(where).every(([key, condition]) => {
    if (key === "OR") {
      return condition.some((clause) => matchesWhere(record, clause));
    }

    return matchesCondition(record[key], condition);
  });
}

function createFakePrisma() {
  const users = [
    { id: "admin-id", name: "Admin", email: "admin@example.test", role: "ADMIN" },
    { id: "hr-id", name: "HR", email: "hr@example.test", role: "HR" }
  ];
  const candidates = [];
  const activities = [];
  let nextId = 1;
  let nextActivityId = 1;

  const prismaClient = {
    users,
    candidates,
    user: {
      async findUnique({ where }) {
        return users.find((user) =>
          where.id ? user.id === where.id : user.email === where.email
        ) || null;
      }
    },
    candidate: {
      async create({ data }) {
        if (data.email && candidates.some((candidate) => candidate.email === data.email)) {
          const error = new Error("Unique constraint failed");
          error.code = "P2002";
          throw error;
        }

        const candidate = {
          id: `candidate-${nextId++}`,
          currentStatus: "NEW",
          archivedAt: null,
          createdAt: new Date(Date.now() + nextId),
          updatedAt: new Date(Date.now() + nextId),
          ...data
        };
        candidates.push(candidate);
        return candidate;
      },

      async findFirst({ where }) {
        const candidate = candidates.find((record) => matchesWhere(record, where));
        return candidate ? { ...candidate } : null;
      },

      async findUnique({ where }) {
        return candidates.find((candidate) => candidate.id === where.id) || null;
      },

      async findMany({ where, skip, take, orderBy }) {
        const matching = candidates
          .filter((candidate) => matchesWhere(candidate, where))
          .sort((left, right) => orderBy.createdAt === "desc"
            ? right.createdAt - left.createdAt
            : left.createdAt - right.createdAt);

        return matching.slice(skip, skip + take);
      },

      async count({ where }) {
        return candidates.filter((candidate) => matchesWhere(candidate, where)).length;
      },

      async update({ where, data }) {
        const candidate = candidates.find((record) => record.id === where.id);
        if (!candidate) {
          throw new Error("Record not found");
        }

        Object.assign(candidate, data, { updatedAt: new Date() });
        return candidate;
      }
    },
    candidateActivity: {
      async create({ data }) {
        const activity = {
          id: `activity-${nextActivityId++}`,
          createdAt: new Date(Date.now() + nextActivityId),
          ...data
        };
        activities.push(activity);
        return activity;
      },
      async findMany({ where }) {
        return activities
          .filter((activity) => activity.candidateId === where.candidateId)
          .sort((left, right) => right.createdAt - left.createdAt);
      }
    },
    async $transaction(callback) {
      return callback(prismaClient);
    }
  };

  return prismaClient;
}

async function startTestServer(app, t) {
  const server = app.listen(0);
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

function jsonRequest(url, method, body, token) {
  const headers = { "content-type": "application/json" };
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }

  return fetch(url, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

test("candidate APIs require authentication and support profile management and archiving", async (t) => {
  const prismaClient = createFakePrisma();
  const adminToken = jwt.sign({}, jwtConfig.secret, {
    subject: "admin-id",
    expiresIn: "15m"
  });
  const hrToken = jwt.sign({}, jwtConfig.secret, {
    subject: "hr-id",
    expiresIn: "15m"
  });
  const app = createApp({
    prismaClient,
    jwtConfigProvider: () => jwtConfig
  });
  const baseUrl = await startTestServer(app, t);

  const unauthorized = await fetch(`${baseUrl}/api/candidates`);
  assert.equal(unauthorized.status, 401);

  const created = await jsonRequest(`${baseUrl}/api/candidates`, "POST", {
    fullName: "  Alex Candidate ",
    email: "ALEX@example.test",
    phone: "+1 555 0100"
  }, hrToken);
  const createdBody = await created.json();
  assert.equal(created.status, 201);
  assert.equal(createdBody.data.candidate.fullName, "Alex Candidate");
  assert.equal(createdBody.data.candidate.email, "alex@example.test");
  assert.equal(createdBody.data.candidate.currentStatus, "NEW");
  assert.equal(createdBody.data.candidate.createdById, "hr-id");

  const duplicateEmail = await jsonRequest(`${baseUrl}/api/candidates`, "POST", {
    fullName: "Different Name",
    email: "alex@example.test"
  }, adminToken);
  assert.equal(duplicateEmail.status, 409);

  const missingEmail = await jsonRequest(`${baseUrl}/api/candidates`, "POST", {
    fullName: "Taylor Candidate",
    phone: "+1 555 0200"
  }, adminToken);
  assert.equal(missingEmail.status, 201);
  assert.equal(missingEmail.headers.get("content-type").includes("application/json"), true);

  const duplicatePhoneAndName = await jsonRequest(`${baseUrl}/api/candidates`, "POST", {
    fullName: "Taylor Candidate",
    phone: "+1 555 0200"
  }, adminToken);
  assert.equal(duplicatePhoneAndName.status, 409);

  const pagination = await fetch(`${baseUrl}/api/candidates?page=1&limit=1`, {
    headers: { authorization: `Bearer ${adminToken}` }
  });
  const paginationBody = await pagination.json();
  assert.equal(pagination.status, 200);
  assert.equal(paginationBody.data.candidates.length, 1);
  assert.equal(paginationBody.data.pagination.total, 2);
  assert.equal(paginationBody.data.pagination.totalPages, 2);

  const search = await fetch(`${baseUrl}/api/candidates?search=alex`, {
    headers: { authorization: `Bearer ${adminToken}` }
  });
  const searchBody = await search.json();
  assert.equal(searchBody.data.pagination.total, 1);
  assert.equal(searchBody.data.candidates[0].fullName, "Alex Candidate");

  const invalidPagination = await fetch(`${baseUrl}/api/candidates?limit=101`, {
    headers: { authorization: `Bearer ${adminToken}` }
  });
  assert.equal(invalidPagination.status, 400);

  const candidateId = createdBody.data.candidate.id;
  const profile = await fetch(`${baseUrl}/api/candidates/${candidateId}`, {
    headers: { authorization: `Bearer ${adminToken}` }
  });
  assert.equal(profile.status, 200);

  const invalidId = await fetch(`${baseUrl}/api/candidates/%20`, {
    headers: { authorization: `Bearer ${adminToken}` }
  });
  assert.equal(invalidId.status, 400);

  const notFound = await fetch(`${baseUrl}/api/candidates/not-a-candidate`, {
    headers: { authorization: `Bearer ${adminToken}` }
  });
  assert.equal(notFound.status, 404);

  const updated = await jsonRequest(`${baseUrl}/api/candidates/${candidateId}`, "PATCH", {
    fullName: "Alex Updated"
  }, hrToken);
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).data.candidate.fullName, "Alex Updated");

  const invalidStatus = await jsonRequest(
    `${baseUrl}/api/candidates/${candidateId}/status`,
    "PATCH",
    { currentStatus: "NOT_A_STATUS" },
    hrToken
  );
  assert.equal(invalidStatus.status, 400);

  const statusUpdate = await jsonRequest(
    `${baseUrl}/api/candidates/${candidateId}/status`,
    "PATCH",
    { currentStatus: "HR_SCREENING" },
    hrToken
  );
  assert.equal(statusUpdate.status, 200);
  assert.equal((await statusUpdate.json()).data.candidate.currentStatus, "HR_SCREENING");

  const activityResponse = await fetch(
    `${baseUrl}/api/candidates/${candidateId}/activity`,
    { headers: { authorization: `Bearer ${hrToken}` } }
  );
  const activityBody = await activityResponse.json();
  assert.equal(activityResponse.status, 200);
  assert.deepEqual(
    activityBody.data.activities.map((activity) => activity.eventType),
    ["CANDIDATE_STATUS_CHANGED", "CANDIDATE_UPDATED", "CANDIDATE_CREATED"]
  );
  assert.equal(activityBody.data.activities[0].actorName, "HR");
  assert.equal(activityBody.data.activities[0].metadata.previousStatus, "NEW");
  assert.equal(activityBody.data.activities[0].metadata.newStatus, "HR_SCREENING");

  const missingActivity = await fetch(
    `${baseUrl}/api/candidates/missing-candidate/activity`,
    { headers: { authorization: `Bearer ${hrToken}` } }
  );
  assert.equal(missingActivity.status, 404);

  const statusFilter = await fetch(`${baseUrl}/api/candidates?status=HR_SCREENING`, {
    headers: { authorization: `Bearer ${adminToken}` }
  });
  assert.equal((await statusFilter.json()).data.pagination.total, 1);

  const archived = await fetch(`${baseUrl}/api/candidates/${candidateId}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${adminToken}` }
  });
  const archivedBody = await archived.json();
  assert.equal(archived.status, 200);
  assert.ok(archivedBody.data.candidate.archivedAt);
  assert.equal(prismaClient.candidates.length, 2);

  const activeList = await fetch(`${baseUrl}/api/candidates`, {
    headers: { authorization: `Bearer ${adminToken}` }
  });
  assert.equal((await activeList.json()).data.pagination.total, 1);

  const includingArchived = await fetch(
    `${baseUrl}/api/candidates?includeArchived=true`,
    { headers: { authorization: `Bearer ${adminToken}` } }
  );
  assert.equal((await includingArchived.json()).data.pagination.total, 2);

  const restore = await jsonRequest(
    `${baseUrl}/api/candidates/${candidateId}/restore`,
    "PATCH",
    {},
    adminToken
  );
  assert.equal(restore.status, 200);
  assert.equal((await restore.json()).data.candidate.archivedAt, null);
});
