# VoiceAI – AI-Powered Candidate Intake

VoiceAI is a full-stack application that simplifies the recruitment process by helping HR teams manage candidates, process resumes, prepare interview questions, and evaluate interviews using AI.

## Features

- **Candidate Management:** Create, update, and track candidate profiles.
- **AI Resume Parsing:** Extract candidate information from uploaded resumes using Google Gemini.
- **Interview Preparation:** Generate and manage interview questions using AI.
- **Audio Transcription:** Convert interview recordings into text using AssemblyAI.
- **AI Interview Analysis:** Extract questions and answers from transcripts and match them with prepared questions.
- **HR Review:** Review candidate responses, provide feedback, and submit assessments.
- **Google Drive Integration:** Synchronize candidate-related files.

## Tech Stack

- **Frontend:** React, JavaScript, Vite, Tailwind CSS
- **Backend:** Node.js, Express.js
- **Database:** PostgreSQL, Prisma ORM
- **Authentication:** JWT, bcrypt
- **AI:** Google Gemini
- **Transcription:** AssemblyAI
- **Validation:** Zod

## Getting Started

### Clone the repository

```bash
git clone https://github.com/VAISHNA1102/VoiceAI.git
cd VoiceAI
```

### Backend

```bash
cd backend
npm install
npm run dev
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Configure the required environment variables for the database, authentication, AI services, and integrations before starting the application.

## Testing

Run backend tests:

```bash
cd backend
node --test
```

Build the frontend:

```bash
cd frontend
npm run build
```

---

**Developed as an AI-powered recruitment and interview management solution.**

Author

VoiceAI — Candidate Intake & Interview Management

Repository: https://github.com/VAISHNA1102/VoiceAI
