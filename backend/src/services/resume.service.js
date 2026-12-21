const createResumeError = require("../utils/resume-error");
const { extractResumeText } = require("../utils/resume-extraction");
const { recordCandidateActivity } =
  require("./candidate-activity.service");

const RESUME_METADATA_SELECT = {
  id: true,
  candidateId: true,
  version: true,
  originalFilename: true,
  fileType: true,
  fileSize: true,
  uploadedAt: true,
  extractionStatus: true
};
const MAX_VERSION_ATTEMPTS = 3;
const NON_NAME_LINES = new Set([
  "resume",
  "curriculum vitae",
  "professional summary",
  "summary",
  "profile",
  "contact",
  "experience",
  "employment history",
  "education",
  "skills",
  "certifications",
  "projects"
]);

function extractResumeCandidateDetails(extractedText) {
  const text = typeof extractedText === "string" ? extractedText : "";
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s•·▪*-]+/, "").trim())
    .filter(Boolean);
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] || "";
  let phone = "";

  const phoneLines = [
    ...lines.filter((line) => /phone|mobile|telephone|tel\.?|contact/i.test(line)),
    ...lines.slice(0, 15)
  ];
  for (const line of phoneLines) {
    const matches = line.match(/(?:\+?\d[\d().\s-]{5,}\d)/g) || [];
    const candidate = matches.find((value) => {
      const digitCount = value.replace(/\D/g, "").length;
      return digitCount >= 7 && digitCount <= 15;
    });
    if (candidate) {
      phone = candidate.trim();
      break;
    }
  }

  const fullName = lines.slice(0, 20).find((line) => {
    const normalized = line.replace(/\s+/g, " ").trim();
    return normalized.length <= 100
      && !NON_NAME_LINES.has(normalized.toLowerCase())
      && /^[\p{L}][\p{L}'’.-]*(?:\s+[\p{L}][\p{L}'’.-]*){1,4}$/u.test(normalized);
  }) || "";

  return { fullName, email, phone };
}

async function previewResumeFile(file, textExtractor = extractResumeText) {
  const extractedText = await textExtractor(file.buffer, file.resumeFileType);
  return extractResumeCandidateDetails(extractedText);
}

function getOriginalFilename(originalname) {
  const filename = typeof originalname === "string"
    ? originalname.split(/[\\/]/).pop().trim()
    : "";

  if (!filename
      || filename.length > 255
      || /[\u0000-\u001f\u007f]/.test(filename)) {
    throw createResumeError(
      400,
      "RESUME_INVALID_FILENAME",
      "The uploaded filename is invalid"
    );
  }

  return filename;
}

function createResumeService({
  prismaClient,
  fileStorage,
  textExtractor = extractResumeText
}) {
  async function persistResumeWithVersion(resumeData, actor, onResumePersisted) {
    for (let attempt = 1; attempt <= MAX_VERSION_ATTEMPTS; attempt += 1) {
      try {
        return await prismaClient.$transaction(async (transaction) => {
          const latest = await transaction.resume.aggregate({
            where: { candidateId: resumeData.candidateId },
            _max: { version: true }
          });
          const version = (latest._max.version || 0) + 1;

          const resume = await transaction.resume.create({
            data: {
              ...resumeData,
              version,
              extractionStatus: "COMPLETED"
            }
          });

          await recordCandidateActivity(transaction, {
            candidateId: resumeData.candidateId,
            eventType: version === 1 ? "RESUME_UPLOADED" : "RESUME_REPLACED",
            description: version === 1 ? "Resume uploaded" : "Resume replaced",
            actor,
            metadata: {
              resumeId: resume.id,
              version
            }
          });

          if (onResumePersisted) {
            await onResumePersisted(transaction, resume);
          }

          return resume;
        }, { isolationLevel: "Serializable" });
      } catch (error) {
        const canRetry = error.code === "P2002" || error.code === "P2034";
        if (!canRetry || attempt === MAX_VERSION_ATTEMPTS) {
          throw error;
        }
      }
    }

    throw new Error("Resume version could not be allocated");
  }

  async function removeStoredFile(storagePath) {
    try {
      await fileStorage.remove(storagePath);
    } catch (error) {
      console.error("Resume storage cleanup failed:", error.code || error.name);
    }
  }

  return {
    async previewResumeFile(file) {
      return previewResumeFile(file, textExtractor);
    },

    async uploadResume({
      candidateId,
      file,
      actor,
      onResumePersisted
    }) {
      const candidate = await prismaClient.candidate.findUnique({
        where: { id: candidateId },
        select: { id: true, archivedAt: true }
      });

      if (!candidate || candidate.archivedAt) {
        return null;
      }

      const originalFilename = getOriginalFilename(file.originalname);
      const fileType = file.resumeFileType;
      const extractedText = await textExtractor(file.buffer, fileType);
      const storagePath = await fileStorage.save(file.buffer, fileType);

      try {
        return await persistResumeWithVersion({
          candidateId,
          originalFilename,
          storagePath,
          fileType,
          fileSize: file.buffer.length,
          extractedText
        }, actor, onResumePersisted);
      } catch (error) {
        await removeStoredFile(storagePath);
        throw error;
      }
    },

    async listResumes(candidateId) {
      const candidate = await prismaClient.candidate.findUnique({
        where: { id: candidateId },
        select: { id: true }
      });

      if (!candidate) {
        return null;
      }

      return prismaClient.resume.findMany({
        where: { candidateId },
        orderBy: { version: "desc" },
        select: RESUME_METADATA_SELECT
      });
    },

    getResume(candidateId, resumeId) {
      return prismaClient.resume.findFirst({
        where: { candidateId, id: resumeId }
      });
    },

    async getResumeForDownload(candidateId, resumeId) {
      const resume = await prismaClient.resume.findFirst({
        where: { candidateId, id: resumeId },
        select: {
          id: true,
          originalFilename: true,
          storagePath: true,
          fileType: true
        }
      });

      if (!resume) {
        return null;
      }

      const content = await fileStorage.read(resume.storagePath);
      return { resume, content };
    }
  };
}

module.exports = createResumeService;
module.exports.extractResumeCandidateDetails = extractResumeCandidateDetails;
module.exports.previewResumeFile = previewResumeFile;
