# Deadline Guardian AI - Submission Evidence

Live app: https://deadline-guardian-ai-bd293.web.app

## Problems Faced During Build

1. **Firebase configuration and auth errors**
   - Issue: Firebase initially rejected the placeholder web API key and the app could not complete signup/login.
   - Fix: Replaced placeholder Firebase config with the real `.env` values, enabled Firebase email/password auth, and added Firebase email verification gating.

2. **User data isolation bug**
   - Issue: New users could see goals from previous/default users.
   - Fix: Scoped user data under `users/{uid}`, cleared user-scoped React/local/session state on logout, and made demo data opt-in per logged-in user.

3. **Custom OTP was insecure**
   - Issue: OTP-like verification was not production-realistic and could expose codes.
   - Fix: Removed custom OTP flow and replaced it with Firebase `sendEmailVerification()`.

4. **Gemini quota/model stability**
   - Issue: Some Gemini models returned quota/resource errors during final testing.
   - Fix: Switched the deployed model to `gemini-flash-lite-latest`, kept Gemini server-side, added strict JSON handling, and removed dummy AI planning fallbacks.

5. **Gmail/Calendar OAuth confusion**
   - Issue: Gmail extraction depended on the broader Calendar/Workspace connection and could surface raw Google credential errors.
   - Fix: Split Google consent by feature. Gmail asks only for `gmail.readonly`; Calendar asks only for Calendar scopes. Raw OAuth details go to console/API dev fields while UI shows clean messages.

6. **Slow profile image save**
   - Issue: Profile saving waited for a secondary mirror sync after Firebase Storage/Firestore were already done.
   - Fix: Firestore/Storage save now completes first, with secondary mirror sync running in the background.

7. **Dashboard felt heavy**
   - Issue: Gmail, Calendar, Billing, Voice, and Habit widgets all loaded in the main dashboard bundle.
   - Fix: Lazy-loaded those widgets, deferred dashboard search filtering, reused parent billing data, and cached dashboard stats in session storage.

8. **Progress and stats updates**
   - Issue: Subtask completion needed immediate visible feedback.
   - Fix: Added/kept optimistic subtask completion UI and refreshed server stats after sync.

## Passing Checks

- `npm run lint` passed.
- `npm run build` passed.
- `npm run build:functions` passed.
- Local smoke/security test passed.
- Deployed smoke/security test passed.
- Rendered browser test passed for login, dashboard, demo data, goal detail, Gmail clean message, Calendar preview, assistant, and subtask progress.
- Video recording test passed.

## Final Verified Behaviors

- Verified users can log in.
- New verified users start with an empty dashboard.
- Demo data loads only when clicked and is scoped to the current user.
- Gemini generates real goal plans and replans.
- Voice/text assistant answers from real user goals and billing snapshots.
- Gmail extraction asks for Gmail readonly consent only when clicked.
- Calendar remains optional and Local Calendar Preview keeps the app usable.
- Profile changes persist, and initials are used until profile photo upload.
- Logout/login preserves only the correct user's data.

## Screenshots

| Evidence | File |
| --- | --- |
| Auth/login screen | `submission-evidence/screenshots/01-auth-login.png` |
| Empty dashboard for isolated new user | `submission-evidence/screenshots/02-empty-dashboard-user-isolated.png` |
| Gemini-generated goal detail | `submission-evidence/screenshots/03-gemini-goal-detail.png` |
| Urgent priority filter | `submission-evidence/screenshots/04-dashboard-urgent-filter.png` |
| Profile persistence | `submission-evidence/screenshots/05-profile-persistence.png` |
| Mobile responsive auth view | `submission-evidence/screenshots/06-mobile-responsive.png` |
| Final deployed build | `submission-evidence/screenshots/07-final-deployed-build.png` |

## Demo Video

Recorded passing demo flow:

`submission-evidence/video/deadline-guardian-submission-demo.webm`

The video shows a temporary verified user logging in, loading scoped demo data, seeing Gmail's clean consent message, using Calendar preview, and asking the AI assistant a real-goal question.

