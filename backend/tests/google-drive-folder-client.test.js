const assert = require("node:assert/strict");
const { generateKeyPairSync } = require("node:crypto");
const test = require("node:test");
const {
  createGoogleDriveFolderClient,
  parseGoogleDriveFolderUrl
} = require("../src/services/google-drive-folder-client");

const FOLDER_ID = "abcdefghij1234567890";
const FILE_ID = "file_abcdefghij1234567890";
const PDF_BUFFER = Buffer.from("%PDF-1.7\nresume");
const KEY_PAIR = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" }
});

function createFetch({ fileBody = PDF_BUFFER, folderStatus = 200 } = {}) {
  const requests = [];
  const fetchImpl = async (url, options) => {
    const parsedUrl = new URL(url);
    requests.push({ url: parsedUrl, options });
    if (parsedUrl.hostname === "oauth2.googleapis.com") {
      return new Response(JSON.stringify({
        access_token: "mock-access-token",
        expires_in: 3600
      }), { status: 200 });
    }
    if (parsedUrl.pathname.endsWith(`/${FOLDER_ID}`)) {
      if (folderStatus !== 200) return new Response(null, { status: folderStatus });
      return new Response(JSON.stringify({
        id: FOLDER_ID,
        name: "Shared Resumes",
        mimeType: "application/vnd.google-apps.folder"
      }), { status: 200 });
    }
    if (parsedUrl.pathname.endsWith("/files")) {
      return new Response(JSON.stringify({
        files: [{
          id: FILE_ID,
          name: "candidate.pdf",
          mimeType: "application/pdf",
          size: String(fileBody.length),
          resourceKey: "file-key"
        }]
      }), { status: 200 });
    }
    return new Response(fileBody, { status: 200 });
  };
  return { fetchImpl, requests };
}

function createClient(options = {}) {
  const { fetchImpl, requests } = createFetch(options);
  const client = createGoogleDriveFolderClient({
    env: {
      GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL: "voiceai@example.test",
      GOOGLE_DRIVE_SERVICE_ACCOUNT_PRIVATE_KEY: KEY_PAIR.privateKey
    },
    fetchImpl
  });
  return { client, requests };
}

test("parses Google Drive folder links and rejects file or unrelated URLs", () => {
  assert.deepEqual(
    parseGoogleDriveFolderUrl(
      `https://drive.google.com/drive/folders/${FOLDER_ID}?resourcekey=folder-key`
    ),
    { folderId: FOLDER_ID, resourceKey: "folder-key" }
  );
  assert.throws(
    () => parseGoogleDriveFolderUrl(`https://drive.google.com/file/d/${FILE_ID}/view`),
    (error) => error.code === "DRIVE_FOLDER_INVALID_LINK"
  );
  assert.throws(
    () => parseGoogleDriveFolderUrl("https://example.test/drive/folders/abcdefghij123"),
    (error) => error.code === "DRIVE_FOLDER_INVALID_LINK"
  );
});

test("validates folder access, lists files and downloads actual PDF content", async () => {
  const { client, requests } = createClient();
  const { folder, files } = await client.validateFolder(FOLDER_ID, "folder-key");
  const resumeFile = await client.downloadResume(files[0], FOLDER_ID, "folder-key");

  assert.equal(folder.name, "Shared Resumes");
  assert.equal(files.length, 1);
  assert.equal(resumeFile.resumeFileType, "PDF");
  assert.deepEqual(resumeFile.buffer, PDF_BUFFER);
  const listingRequest = requests.find(({ url }) => url.pathname.endsWith("/files"));
  assert.match(
    listingRequest.options.headers["X-Goog-Drive-Resource-Keys"],
    new RegExp(`${FOLDER_ID}/folder-key`)
  );
  const downloadRequest = requests.find(({ url }) => url.pathname.endsWith(`/${FILE_ID}`));
  assert.match(
    downloadRequest.options.headers["X-Goog-Drive-Resource-Keys"],
    new RegExp(`${FILE_ID}/file-key`)
  );
});

test("rejects a PDF filename whose downloaded content is not a PDF or DOCX", async () => {
  const { client } = createClient({ fileBody: Buffer.from("<html>preview</html>") });
  const file = {
    id: FILE_ID,
    name: "candidate.pdf",
    mimeType: "application/pdf"
  };

  await assert.rejects(
    client.downloadResume(file, FOLDER_ID),
    (error) => error.code === "DRIVE_FILE_INVALID_CONTENT"
  );
});

test("reports inaccessible folders with the service-account sharing requirement", async () => {
  const { client } = createClient({ folderStatus: 403 });

  await assert.rejects(
    client.validateFolder(FOLDER_ID),
    (error) => error.code === "DRIVE_FOLDER_ACCESS_DENIED"
      && /Viewer/.test(error.publicMessage)
  );
});

test("does not claim Drive access is configured without backend service-account credentials", async () => {
  const client = createGoogleDriveFolderClient({
    env: {},
    fetchImpl: async () => {
      throw new Error("fetch should not be called");
    }
  });
  assert.equal(client.isConfigured(), false);
  await assert.rejects(
    client.validateFolder(FOLDER_ID),
    (error) => error.code === "DRIVE_FOLDER_NOT_CONFIGURED"
  );
});
