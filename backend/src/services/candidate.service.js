const { recordCandidateActivity } =
  require("./candidate-activity.service");

function createDuplicateError() {
  const error = new Error("Candidate already exists");
  error.code = "CANDIDATE_DUPLICATE";
  return error;
}

function createCandidateService({ prismaClient }) {
  async function findDuplicate(candidate, excludeId) {
    const or = [];

    if (candidate.email) {
      or.push({
        email: {
          equals: candidate.email,
          mode: "insensitive"
        }
      });
    }

    if (candidate.fullName && candidate.phone) {
      or.push({
        fullName: {
          equals: candidate.fullName,
          mode: "insensitive"
        },
        phone: candidate.phone
      });
    }

    if (or.length === 0) {
      return null;
    }

    return prismaClient.candidate.findFirst({
      where: {
        archivedAt: null,
        ...(excludeId ? { id: { not: excludeId } } : {}),
        OR: or
      }
    });
  }

  async function ensureNoDuplicate(candidate, excludeId) {
    if (await findDuplicate(candidate, excludeId)) {
      throw createDuplicateError();
    }
  }

  return {
    async createCandidate(data, userId, actor, onCandidateCreated) {
      await ensureNoDuplicate(data);

      return prismaClient.$transaction(async (transaction) => {
        const candidate = await transaction.candidate.create({
          data: {
            ...data,
            email: data.email || null,
            phone: data.phone || null,
            createdById: userId
          }
        });

        await recordCandidateActivity(transaction, {
          candidateId: candidate.id,
          eventType: "CANDIDATE_CREATED",
          description: "Candidate created",
          actor
        });

        if (onCandidateCreated) {
          await onCandidateCreated(transaction, candidate);
        }

        return candidate;
      });
    },

    async listCandidates({ page, limit, search, status, includeArchived }) {
      const where = {};

      if (!includeArchived) {
        where.archivedAt = null;
      }

      if (status) {
        where.currentStatus = status;
      }

      if (search) {
        where.OR = [
          { fullName: { contains: search, mode: "insensitive" } },
          { email: { contains: search, mode: "insensitive" } },
          { phone: { contains: search, mode: "insensitive" } }
        ];
      }

      const [candidates, total] = await Promise.all([
        prismaClient.candidate.findMany({
          where,
          skip: (page - 1) * limit,
          take: limit,
          orderBy: { createdAt: "desc" }
        }),
        prismaClient.candidate.count({ where })
      ]);

      return {
        candidates,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit)
        }
      };
    },

    getCandidateById(id) {
      return prismaClient.candidate.findUnique({ where: { id } });
    },

    async updateCandidate(id, updates, actor) {
      const existing = await prismaClient.candidate.findFirst({
        where: { id, archivedAt: null }
      });

      if (!existing) {
        return null;
      }

      await ensureNoDuplicate({ ...existing, ...updates }, id);

      return prismaClient.$transaction(async (transaction) => {
        const candidate = await transaction.candidate.update({
          where: { id },
          data: updates
        });
        const changedFields = Object.keys(updates).filter(
          (field) => existing[field] !== updates[field]
        );

        if (changedFields.length > 0) {
          await recordCandidateActivity(transaction, {
            candidateId: id,
            eventType: "CANDIDATE_UPDATED",
            description: "Candidate details updated",
            actor,
            metadata: { changedFields }
          });
        }

        return candidate;
      });
    },

    async updateCandidateStatus(id, currentStatus, actor) {
      const existing = await prismaClient.candidate.findFirst({
        where: { id, archivedAt: null }
      });

      if (!existing) {
        return null;
      }

      return prismaClient.$transaction(async (transaction) => {
        const candidate = await transaction.candidate.update({
          where: { id },
          data: { currentStatus }
        });

        if (existing.currentStatus !== currentStatus) {
          await recordCandidateActivity(transaction, {
            candidateId: id,
            eventType: "CANDIDATE_STATUS_CHANGED",
            description: "Candidate status changed",
            actor,
            metadata: {
              previousStatus: existing.currentStatus,
              newStatus: currentStatus
            }
          });
        }

        return candidate;
      });
    },

    async archiveCandidate(id) {
      const existing = await prismaClient.candidate.findUnique({ where: { id } });

      if (!existing) {
        return null;
      }

      if (existing.archivedAt) {
        return existing;
      }

      return prismaClient.candidate.update({
        where: { id },
        data: { archivedAt: new Date() }
      });
    },

    async restoreCandidate(id) {
      const existing = await prismaClient.candidate.findUnique({ where: { id } });

      if (!existing) {
        return null;
      }

      if (!existing.archivedAt) {
        return existing;
      }

      return prismaClient.candidate.update({
        where: { id },
        data: { archivedAt: null }
      });
    }
  };
}

module.exports = createCandidateService;
