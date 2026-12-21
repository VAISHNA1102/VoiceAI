const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const test = require("node:test");
const {
  createGoogleDriveResumeImporter,
  parseGoogleDriveUrl,
} = require("../src/services/google-drive-resume-importer");
const { MAX_RESUME_SIZE } = require("../src/middleware/resume-upload");

const DRIVE_FILE_ID = "abcdefghij1234567890";
const PDF_BUFFER = Buffer.from("%PDF-1.7\nresume");
const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

test("parses supported Drive file and Docs links and rejects other hosts", () => {
  assert.deepEqual(
    parseGoogleDriveUrl(
      `https://drive.google.com/file/d/${DRIVE_FILE_ID}/view?usp=sharing`
    ),
    { fileId: DRIVE_FILE_ID, kind: "drive" }
  );
  assert.deepEqual(
    parseGoogleDriveUrl(
      `https://docs.google.com/document/d/${DRIVE_FILE_ID}/edit`
    ),
    { fileId: DRIVE_FILE_ID, kind: "document" }
  );
  assert.deepEqual(
    parseGoogleDriveUrl(
      `https://drive.google.com/file/d/${DRIVE_FILE_ID}/view?resourcekey=public_key-123`
    ),
    {
      fileId: DRIVE_FILE_ID,
      kind: "drive",
      resourceKey: "public_key-123",
    }
  );
  assert.throws(
    () => parseGoogleDriveUrl("https://example.com/file.pdf"),
    (error) => error.code === "DRIVE_IMPORT_INVALID_LINK"
  );
  assert.throws(
    () => parseGoogleDriveUrl(`http://drive.google.com/file/d/${DRIVE_FILE_ID}/view`),
    (error) => error.code === "DRIVE_IMPORT_INVALID_LINK"
  );
});

test("imports a public PDF and returns a Multer-compatible file", async () => {
  let requestedUrl;
  const importer = createGoogleDriveResumeImporter({
    fetchImpl: async (url, options) => {
      requestedUrl = url;
      assert.equal(options.redirect, "manual");
      assert.equal(options.method, "GET");
      return new Response(PDF_BUFFER, {
        status: 200,
        headers: {
          "content-type": "application/pdf",
          "content-disposition": 'attachment; filename="candidate.pdf"',
        },
      });
    },
  });

  const file = await importer(
    `https://drive.google.com/file/d/${DRIVE_FILE_ID}/view`
  );
  assert.equal(
    requestedUrl,
    `https://drive.google.com/uc?export=download&id=${DRIVE_FILE_ID}`
  );
  assert.equal(file.originalname, "candidate.pdf");
  assert.equal(file.mimetype, "application/pdf");
  assert.equal(file.resumeFileType, "PDF");
  assert.deepEqual(file.buffer, PDF_BUFFER);
});

test("exports Google Docs documents as DOCX", async () => {
  const buffer = await fs.readFile(
    path.join(__dirname, "fixtures", "minimal_resume.docx")
  );
  let requestedUrl;
  const importer = createGoogleDriveResumeImporter({
    fetchImpl: async (url) => {
      requestedUrl = url;
      return new Response(buffer, {
        status: 200,
        headers: { "content-type": DOCX_MIME_TYPE },
      });
    },
  });

  const file = await importer(
    `https://docs.google.com/document/d/${DRIVE_FILE_ID}/edit`
  );
  assert.equal(
    requestedUrl,
    `https://docs.google.com/document/d/${DRIVE_FILE_ID}/export?format=docx`
  );
  assert.equal(file.originalname, "resume.docx");
  assert.equal(file.mimetype, DOCX_MIME_TYPE);
  assert.equal(file.resumeFileType, "DOCX");
});

test("follows only trusted Google redirects and rejects external redirect targets", async () => {
  let calls = 0;
  const importer = createGoogleDriveResumeImporter({
    fetchImpl: async () => {
      calls += 1;
      return new Response(null, {
        status: 302,
        headers: { location: "https://attacker.example/file.pdf" },
      });
    },
  });

  await assert.rejects(
    importer(`https://drive.google.com/file/d/${DRIVE_FILE_ID}/view`),
    (error) => error.code === "DRIVE_IMPORT_UNAVAILABLE"
  );
  assert.equal(calls, 1);
});

test("rejects inaccessible links, oversized downloads, and non-resume content safely", async () => {
  const inaccessible = createGoogleDriveResumeImporter({
    fetchImpl: async () => new Response(null, { status: 403 }),
  });
  await assert.rejects(
    inaccessible(`https://drive.google.com/file/d/${DRIVE_FILE_ID}/view`),
    (error) => error.code === "DRIVE_IMPORT_ACCESS_DENIED"
  );

  const oversized = createGoogleDriveResumeImporter({
    fetchImpl: async () => new Response(null, {
      status: 200,
      headers: { "content-length": String(MAX_RESUME_SIZE + 1) },
    }),
  });
  await assert.rejects(
    oversized(`https://drive.google.com/file/d/${DRIVE_FILE_ID}/view`),
    (error) => error.statusCode === 413
  );

  const invalidFile = createGoogleDriveResumeImporter({
    fetchImpl: async () => new Response("<html>sign in</html>", { status: 200 }),
  });
  await assert.rejects(
    invalidFile(`https://drive.google.com/file/d/${DRIVE_FILE_ID}/view`),
    (error) => error.code === "DRIVE_IMPORT_UNSUPPORTED_FILE"
  );
});

test("maps upstream throttling and timeouts to safe errors", async () => {
  const limited = createGoogleDriveResumeImporter({
    fetchImpl: async () => new Response(null, { status: 429 }),
  });
  await assert.rejects(
    limited(`https://drive.google.com/file/d/${DRIVE_FILE_ID}/view`),
    (error) => error.statusCode === 503
      && error.code === "DRIVE_IMPORT_RATE_LIMITED"
  );

  const timedOut = createGoogleDriveResumeImporter({
    fetchImpl: async () => {
      const error = new Error("aborted");
      error.name = "AbortError";
      throw error;
    },
  });
  await assert.rejects(
    timedOut(`https://drive.google.com/file/d/${DRIVE_FILE_ID}/view`),
    (error) => error.statusCode === 504
      && error.code === "DRIVE_IMPORT_TIMEOUT"
  );
});
