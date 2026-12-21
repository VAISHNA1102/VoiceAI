const createApp = require("./src/app");

const mock = {
  generate: async ({ roleContext }) => ({
    questions: [{
      questionText: "How do you interpret the role priorities?",
      category: "ROLE_FIT",
      rationale: "Checks alignment with the supplied role title.",
      sourceType: "ROLE",
      sourceEvidence: roleContext.jobTitle
    }],
    metadata: {
      provider: "local-test",
      model: "mock",
      generatorVersion: "postman-mock-v1"
    }
  })
};

createApp({ interviewQuestionGenerator: mock })
  .listen(3001, () => console.log("Mock-backed API listening on 3001"));
