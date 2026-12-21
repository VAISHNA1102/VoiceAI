const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const createApp = require("../src/app");
const createLocalResumeStorage = require("../src/services/storage/local-resume-storage");
const {
  extractResumeCandidateDetails
} = require("../src/services/resume.service");
const { extractResumeText } = require("../src/utils/resume-extraction");
const { MAX_RESUME_SIZE } = require("../src/middleware/resume-upload");

const jwtConfig = {
  secret: "resume-tests-secret-that-is-at-least-32-bytes",
  expiresIn: "15m"
};
const PDF_MIME_TYPE = "application/pdf";
const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function createPdfFixture(text) {
  const stream = `BT /F1 14 Tf 50 750 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];

  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  pdf += `startxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf);
}

function matchesWhere(record, where) {
  return Object.entries(where).every(([key, condition]) => {
    if (key === "OR") {
      return condition.some((clause) => matchesWhere(record, clause));
    }

    return record[key] === condition;
  });
}

function createFakePrisma() {
  const user = {
    id: "resume-test-user",
    name: "Resume Test User",
    email: "resume-test@example.test",
    role: "HR"
  };
  const candidate = {
    id: "resume-test-candidate",
    archivedAt: null
  };
  const resumes = [];
  const activities = [];
  let nextId = 1;
  let nextActivityId = 1;
  const prismaClient = {
    user: {
      async findUnique({ where }) {
        return where.id === user.id ? user : null;
      }
    },
    candidate: {
      async findUnique({ where }) {
        return where.id === candidate.id ? candidate : null;
      }
    },
    resume: {
      async aggregate({ where }) {
        const versions = resumes
          .filter((resume) => resume.candidateId === where.candidateId)
          .map((resume) => resume.version);
        return { _max: { version: versions.length ? Math.max(...versions) : null } };
      },

      async create({ data }) {
        const resume = { id: `resume-${nextId++}`, uploadedAt: new Date(), ...data };
        resumes.push(resume);
        return resume;
      },

      async findMany({ where, orderBy, select }) {
        return resumes
          .filter((resume) => matchesWhere(resume, where))
          .sort((left, right) => orderBy.version === "desc"
            ? right.version - left.version
            : left.version - right.version)
          .map((resume) => select
            ? Object.fromEntries(Object.keys(select).map((field) => [field, resume[field]]))
            : resume);
      },

      async findFirst({ where, select }) {
        const resume = resumes.find((entry) => matchesWhere(entry, where));
        if (!resume || !select) {
          return resume || null;
        }

        return Object.fromEntries(
          Object.keys(select).map((field) => [field, resume[field]])
        );
      }
    },
    candidateActivity: {
      async create({ data }) {
        const activity = {
          id: `activity-${nextActivityId++}`,
          createdAt: new Date(),
          ...data
        };
        activities.push(activity);
        return activity;
      }
    },
    async $transaction(callback) {
      return callback(prismaClient);
    }
  };

  return { prismaClient, resumes, activities };
}

function uploadForm(buffer, filename, mimeType) {
  const form = new FormData();
  form.append("resume", new Blob([buffer], { type: mimeType }), filename);
  return form;
}

async function postResume(baseUrl, candidateId, token, buffer, filename, mimeType) {
  return fetch(`${baseUrl}/api/candidates/${candidateId}/resumes`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: uploadForm(buffer, filename, mimeType)
  });
}

test("resume extraction validates and extracts PDF and DOCX text", async () => {
  const pdfText = await extractResumeText(
    createPdfFixture("PDF extraction fixture"),
    "PDF"
  );
  const docxBuffer = await fs.readFile(
    path.join(__dirname, "fixtures", "minimal_resume.docx")
  );
  const docxText = await extractResumeText(docxBuffer, "DOCX");

  assert.match(pdfText, /PDF extraction fixture/);
  assert.equal(docxText, "Resume extraction fixture");
  await assert.rejects(
    extractResumeText(Buffer.from("not a PDF"), "PDF"),
    (error) => error.code === "RESUME_CONTENT_MISMATCH"
  );
  await assert.rejects(
    extractResumeText(Buffer.from("%PDF-malformed"), "PDF"),
    (error) => error.statusCode === 422
  );
  await assert.rejects(
    extractResumeText(Buffer.alloc(0), "PDF"),
    (error) => error.code === "RESUME_EMPTY_FILE"
  );
});

test("resume candidate detail suggestions extract contact fields without inventing missing values", () => {
  assert.deepEqual(
    extractResumeCandidateDetails(
      "Jane Doe\nEmail: jane.doe@example.test\nPhone: +1 (555) 123-4567"
    ),
    {
      fullName: "Jane Doe",
      email: "jane.doe@example.test",
      phone: "+1 (555) 123-4567"
    }
  );
  assert.deepEqual(extractResumeCandidateDetails("Resume\nSkills\nJavaScript"), {
    fullName: "",
    email: "",
    phone: ""
  });
});

test("resume APIs authenticate, validate uploads, preserve versions, and authorize downloads", async (t) => {
  const { prismaClient, resumes, activities } = createFakePrisma();
  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), "voice-ai-resumes-"));
  const storage = createLocalResumeStorage({ rootDir: storageDir });
  const app = createApp({
    prismaClient,
    jwtConfigProvider: () => jwtConfig,
    resumeStorage: storage,
    driveResumeImporter: async (driveUrl) => {
      assert.equal(
        driveUrl,
        "https://drive.google.com/file/d/abcdefghij1234567890/view"
      );
      return {
        buffer: createPdfFixture("Imported from Google Drive"),
        originalname: "drive-resume.pdf",
        mimetype: PDF_MIME_TYPE,
        resumeFileType: "PDF"
      };
    }
  });
  const server = app.listen(0);
  await once(server, "listening");
  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    await fs.rm(storageDir, { recursive: true, force: true });
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const token = jwt.sign({}, jwtConfig.secret, {
    subject: "resume-test-user",
    expiresIn: "15m"
  });
  const candidateId = "resume-test-candidate";
  const pdf = createPdfFixture("Candidate has JavaScript experience");
  const unauthenticatedPreview = await fetch(
    `${baseUrl}/api/resumes/drive-preview`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        driveUrl: "https://drive.google.com/file/d/abcdefghij1234567890/view"
      })
    }
  );
  assert.equal(unauthenticatedPreview.status, 401);

  const drivePreview = await fetch(`${baseUrl}/api/resumes/drive-preview`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      driveUrl: "https://drive.google.com/file/d/abcdefghij1234567890/view"
    })
  });
  const drivePreviewBody = await drivePreview.json();
  assert.equal(drivePreview.status, 200);
  assert.equal(drivePreview.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(drivePreviewBody.data.candidateDetails, {
    fullName: "Imported from Google Drive",
    email: "",
    phone: ""
  });
  assert.equal("extractedText" in drivePreviewBody.data, false);
  assert.equal(resumes.length, 0);
  assert.equal(activities.length, 0);
  assert.equal((await fs.readdir(storageDir)).length, 0);

  const unauthorized = await postResume(
    baseUrl,
    candidateId,
    "",
    pdf,
    "resume.pdf",
    PDF_MIME_TYPE
  );
  assert.equal(unauthorized.status, 401);

  const firstUpload = await postResume(
    baseUrl,
    candidateId,
    token,
    pdf,
    "candidate-resume.pdf",
    PDF_MIME_TYPE
  );
  const firstBody = await firstUpload.json();
  assert.equal(firstUpload.status, 201);
  assert.equal(firstBody.data.resume.version, 1);
  assert.equal(firstBody.data.resume.extractionStatus, "COMPLETED");
  assert.equal(firstBody.data.resume.originalFilename, "candidate-resume.pdf");
  assert.equal("storagePath" in firstBody.data.resume, false);
  assert.equal("extractedText" in firstBody.data.resume, false);
  assert.match(resumes[0].storagePath, /^[0-9a-f-]{36}\.pdf$/i);
  assert.notEqual(resumes[0].storagePath, "candidate-resume.pdf");
  assert.equal(activities[0].eventType, "RESUME_UPLOADED");
  assert.equal(activities[0].actorName, "Resume Test User");

  const firstId = firstBody.data.resume.id;
  const historyResponse = await fetch(
    `${baseUrl}/api/candidates/${candidateId}/resumes`,
    { headers: { authorization: `Bearer ${token}` } }
  );
  const history = await historyResponse.json();
  assert.equal(historyResponse.status, 200);
  assert.deepEqual(history.data.resumes.map((resume) => resume.version), [1]);
  assert.equal("extractedText" in history.data.resumes[0], false);
  assert.equal("storagePath" in history.data.resumes[0], false);

  const detailResponse = await fetch(
    `${baseUrl}/api/candidates/${candidateId}/resumes/${firstId}`,
    { headers: { authorization: `Bearer ${token}` } }
  );
  const detail = await detailResponse.json();
  assert.equal(detailResponse.status, 200);
  assert.match(detail.data.resume.extractedText, /JavaScript experience/);

  const unauthorizedDownload = await fetch(
    `${baseUrl}/api/candidates/${candidateId}/resumes/${firstId}/download`
  );
  assert.equal(unauthorizedDownload.status, 401);

  const download = await fetch(
    `${baseUrl}/api/candidates/${candidateId}/resumes/${firstId}/download`,
    { headers: { authorization: `Bearer ${token}` } }
  );
  assert.equal(download.status, 200);
  assert.match(download.headers.get("content-disposition"), /candidate-resume\.pdf/);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), pdf);

  const docx = await fs.readFile(
    path.join(__dirname, "fixtures", "minimal_resume.docx")
  );
  const secondUpload = await postResume(
    baseUrl,
    candidateId,
    token,
    docx,
    "updated-resume.docx",
    DOCX_MIME_TYPE
  );
  const secondBody = await secondUpload.json();
  assert.equal(secondUpload.status, 201);
  assert.equal(secondBody.data.resume.version, 2);
  assert.notEqual(secondBody.data.resume.id, firstId);
  assert.match(resumes[1].storagePath, /^[0-9a-f-]{36}\.docx$/i);
  assert.deepEqual(
    activities.map((activity) => activity.eventType),
    ["RESUME_UPLOADED", "RESUME_REPLACED"]
  );

  const updatedHistory = await fetch(
    `${baseUrl}/api/candidates/${candidateId}/resumes`,
    { headers: { authorization: `Bearer ${token}` } }
  );
  assert.deepEqual(
    (await updatedHistory.json()).data.resumes.map((resume) => resume.version),
    [2, 1]
  );
  assert.equal(resumes.length, 2);

  const wrongMime = await postResume(
    baseUrl,
    candidateId,
    token,
    pdf,
    "resume.pdf",
    DOCX_MIME_TYPE
  );
  assert.equal(wrongMime.status, 415);

  const unsupportedExtension = await postResume(
    baseUrl,
    candidateId,
    token,
    Buffer.from("resume data"),
    "resume.txt",
    "text/plain"
  );
  assert.equal(unsupportedExtension.status, 415);

  const mismatchedContent = await postResume(
    baseUrl,
    candidateId,
    token,
    Buffer.from("not a PDF document"),
    "mismatch.pdf",
    PDF_MIME_TYPE
  );
  assert.equal(mismatchedContent.status, 415);

  const malformedDocx = await postResume(
    baseUrl,
    candidateId,
    token,
    Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]),
    "malformed.docx",
    DOCX_MIME_TYPE
  );
  assert.equal(malformedDocx.status, 415);

  const emptyFile = await postResume(
    baseUrl,
    candidateId,
    token,
    Buffer.alloc(0),
    "empty.pdf",
    PDF_MIME_TYPE
  );
  assert.equal(emptyFile.status, 422);

  const tooLarge = await postResume(
    baseUrl,
    candidateId,
    token,
    Buffer.alloc(MAX_RESUME_SIZE + 1),
    "large.pdf",
    PDF_MIME_TYPE
  );
  assert.equal(tooLarge.status, 413);

  const unknownCandidate = await postResume(
    baseUrl,
    "missing-candidate-id",
    token,
    pdf,
    "resume.pdf",
    PDF_MIME_TYPE
  );
  assert.equal(unknownCandidate.status, 404);
  assert.equal(resumes.length, 2);
  assert.equal((await fs.readdir(storageDir)).length, 2);

  const driveImport = await fetch(
    `${baseUrl}/api/candidates/${candidateId}/resumes/import-drive`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        driveUrl:
          "https://drive.google.com/file/d/abcdefghij1234567890/view"
      })
    }
  );
  const driveImportBody = await driveImport.json();
  assert.equal(driveImport.status, 201);
  assert.equal(driveImportBody.data.resume.version, 3);
  assert.equal(driveImportBody.data.resume.originalFilename, "drive-resume.pdf");
  assert.match(resumes[2].extractedText, /Imported from Google Drive/);
  assert.equal(activities[2].eventType, "RESUME_REPLACED");
  assert.equal((await fs.readdir(storageDir)).length, 3);

  const invalidDriveImport = await fetch(
    `${baseUrl}/api/candidates/${candidateId}/resumes/import-drive`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({ driveUrl: "not a URL" })
    }
  );
  assert.equal(invalidDriveImport.status, 400);
});
