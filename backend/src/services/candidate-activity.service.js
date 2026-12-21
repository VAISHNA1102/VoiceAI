async function recordCandidateActivity(transaction, {
  candidateId,
  eventType,
  description,
  actor = null,
  metadata
}) {
  const isSystem = actor === null;

  return transaction.candidateActivity.create({
    data: {
      candidateId,
      eventType,
      description,
      actorType: isSystem ? "SYSTEM" : "USER",
      actorUserId: isSystem ? null : actor.id,
      actorName: isSystem ? "System" : actor.name,
      ...(metadata ? { metadata } : {})
    }
  });
}

function createCandidateActivityService({ prismaClient }) {
  return {
    async listCandidateActivity(candidateId) {
      const candidate = await prismaClient.candidate.findUnique({
        where: { id: candidateId },
        select: { id: true }
      });

      if (!candidate) {
        return null;
      }

      return prismaClient.candidateActivity.findMany({
        where: { candidateId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          eventType: true,
          description: true,
          actorType: true,
          actorName: true,
          metadata: true,
          createdAt: true
        }
      });
    }
  };
}

module.exports = {
  createCandidateActivityService,
  recordCandidateActivity
};
