# Deadline Guardian AI - Hackathon MVP

An AI-powered proactive productivity companion that plans, prioritizes, and guides tasks before deadlines. Built using **React + Vite + TypeScript**, **Tailwind CSS**, and **Node.js + Express** with Google's **`@google/genai` TypeScript SDK**. The backend model is configurable with `GEMINI_MODEL`; the deployed hackathon build uses `gemini-flash-lite-latest`.

## Core Architecture & Features
- **AI Task Architect**: Gemini analyzes goal title, difficulty, available hours, and deadline to generate a tailored JSON schedule complete with subtask breakdowns, risk profiles, and threats.
- **Goal-Aware Assistant**: Voice/text answers are generated from the logged-in user's real goals, billing items, and workspace snapshots instead of canned responses.
- **Dynamic AI Agent Replanning**: Falling behind or completing tasks triggers a live recalculation of the schedule. Gemini compresses the remaining workflow into your revised calendar.
- **Visual Performance Cockpit**: Real-time evaluation of user productivity scores, warning logs, risk summaries, and priorities.
- **Proactive Alerts Panel**: Custom alerts flagging high-risk deadlines, missed targets, and daily agendas.

---

## Tech Stack & Dependencies
- **Frontend**: React 19, TypeScript, Tailwind CSS, Lucide Icons, Motion.
- **Backend**: Node.js, Express, tsx (for TS execution), esbuild (for production compilation).
- **AI Core**: `@google/genai` SDK using server-side `GEMINI_API_KEY` and configurable `GEMINI_MODEL`.
- **Auth + Profile Data**: Firebase Authentication email/password with Firebase email verification before dashboard access. Verified profiles persist in Firestore at `users/{uid}`.
- **Storage**: Firebase Storage stores profile images under `users/{uid}/profile/...`.
- **Google Workspace**: Optional Google Identity Services OAuth client for Calendar/Gmail sync. Calendar integration fetches the next 30 days, feeds busy slots into Gemini planning/replanning, and can create events from AI-generated daily plans.
- **Database**: In-memory + disk JSON state engine using a Firebase-style `users/{uid}/...` data shape for local demos.

---

## Local Installation & Setup

Execute the following commands in sequence to install, configure, and boot the application locally:

### 1. Install Project Dependencies
Run this command from the root directory:
```bash
npm install
```

### 2. Configure Environment Variables
Create a file named `.env` in the project root:
```bash
cp .env.example .env
```
Open `.env` and fill in your Gemini API key. This is the Google AI Studio part: create an API key in Google AI Studio, paste it into server-side `GEMINI_API_KEY`, and the app will use Gemini for strict JSON planning, replanning, voice answers, and daily briefings. Do not put Gemini keys in `VITE_*` variables.
```env
GEMINI_API_KEY="your-actual-api-key-here"
GEMINI_MODEL="gemini-flash-lite-latest"
```

Configure Firebase Authentication for real signup/login:
1. In Firebase Console, create/select a project.
2. Add a web app and copy its config values into `.env`.
3. Enable **Authentication > Sign-in method > Email/Password**.
4. Enable Firestore and Firebase Storage.
5. Add your local/deployed domain under **Authentication > Settings > Authorized domains** when needed.

```env
VITE_FIREBASE_API_KEY="your-firebase-api-key"
VITE_FIREBASE_AUTH_DOMAIN="your-project.firebaseapp.com"
VITE_FIREBASE_DATABASE_URL="https://your-project-default-rtdb.region.firebasedatabase.app"
VITE_FIREBASE_PROJECT_ID="your-project"
VITE_FIREBASE_STORAGE_BUCKET="your-project.firebasestorage.app"
VITE_FIREBASE_MESSAGING_SENDER_ID="your-sender-id"
VITE_FIREBASE_APP_ID="your-app-id"
```

Signup now uses Firebase email/password auth. The app calls `sendEmailVerification(user)` after signup, locks the dashboard until `user.emailVerified === true`, and creates/activates the Firestore `users/{uid}` profile only after verification.

Validate the local Firebase credentials before testing signup:
```bash
npm run check:firebase
```

If signup shows `auth/api-key-not-valid`, the app is loading `.env`, but Firebase Auth is rejecting `VITE_FIREBASE_API_KEY`. Copy a fresh Web app config from **Firebase Console > Project settings > General > SDK setup and config**, confirm Email/Password auth is enabled, then restart `npm run dev`.

For live Google Calendar/Gmail sync, also add a browser OAuth client ID:
```env
VITE_GOOGLE_CLIENT_ID="your-google-oauth-client-id.apps.googleusercontent.com"
DEFAULT_CALENDAR_TIMEZONE="Asia/Kolkata"
```
For local development, add `http://localhost:3001` to the OAuth client's authorized JavaScript origins in Google Cloud Console. For deployment, also add your Firebase Hosting URL, for example `https://your-project-id.web.app`. Do not expose the OAuth client secret in any `VITE_*` variable; this app uses the Google Identity Services browser token flow with short-lived access tokens.

Calendar permissions used by the Schedule Center:
```text
https://www.googleapis.com/auth/calendar.events
https://www.googleapis.com/auth/calendar.readonly
```
The workspace token also requests `https://www.googleapis.com/auth/gmail.readonly` so the Gmail task extractor can read inbox context when that feature is used.

If your Google OAuth consent screen is in Testing mode, add the judge/demo Google accounts as test users. If Calendar/Gmail OAuth is not connected, the Schedule Center shows a clear connection warning and the rest of the app remains usable.

### 3. Launch Development Server
Launch both the Express backend and Vite frontend on the same local port used by your Google OAuth origin:
```bash
PORT=3001 npm run dev
```
Open your browser and navigate to: **`http://localhost:3001`**

To use the server default port instead:
```bash
npm run dev
```

### 4. Build for Production
To package and bundle the application for live production deployment:
```bash
npm run build
```
Once build succeeds, run the compiled self-contained bundle via node:
```bash
npm run start
```

---

## REST API Specifications

The server exposes the following endpoints inside `server.ts`:

- **`POST /api/goals/analyze`**: Receives goal properties (`title`, `deadline`, `difficulty`, `availableHoursPerDay`, `description`) and returns Gemini planned milestones, prioritization, risk level, and warnings in strict JSON format.
- **`POST /api/users/:uid/goals`**: Commits the goal under the authenticated user's isolated workspace. If `aiPlan` is omitted, the backend generates one automatically.
- **`GET /api/users/:uid/goals`**: Fetches only that user's goals.
- **`GET /api/users/:uid/goals/:id`**: Gets details for one goal within that user's workspace.
- **`PATCH /api/users/:uid/goals/:id/subtasks/:subtaskId/complete`**: Marks subtasks complete/incomplete and recalculates real-time goal metrics.
- **`POST /api/users/:uid/goals/:id/replan`**: Triggers Gemini to replan remaining subtasks for that user's goal only.
- **`GET /api/users/:uid/dashboard/stats`**: Aggregates macro KPIs for one user.
- **`POST /api/users/:uid/load-demo-data`**: Loads demo data only for the current user after they explicitly click "Load Demo Data."
- **`POST /api/auth/check-availability`**: Checks email and username uniqueness before Firebase signup.
- **`POST /api/users/:uid/profile/activate`**: Keeps the verified Firebase user's isolated local demo profile in sync with the Firestore profile.
- **`POST /api/calendar/sync`**: Verifies the Firebase user, uses the Google access token server-side, and returns the next 30 days of Calendar events.
- **`POST /api/calendar/create-plan-events`**: Verifies the Firebase user and creates Google Calendar events for the saved goal's AI daily plan.

---

## Demo Notes
- New verified users start empty; demo data is opt-in per user through the dashboard "Load Demo Data" button.
- With `GEMINI_API_KEY`, goal analysis, email extraction, voice replies, daily briefings, and replanning use Gemini through the Google Gen AI SDK.
- When Calendar is connected, Gemini receives upcoming busy slots and plans around them. Goal detail pages can write the AI daily plan into Google Calendar.
- If Calendar/Gmail is not connected, the app shows an explicit OAuth warning and keeps all non-Google workflows available.
- `firestore.rules` contains the production Firebase ownership rule: users can read/write only `users/{auth.uid}` and its subcollections.
- `storage.rules` restricts profile image reads/writes to `users/{auth.uid}/...` paths.

## License
Distributed under the Apache-2.0 License. See source files for details.
