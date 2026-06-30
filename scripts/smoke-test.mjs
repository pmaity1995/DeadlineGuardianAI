const BASE_URL = process.env.SMOKE_BASE_URL || "http://localhost:3001";

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function readJson(response) {
  return response.json().catch(async () => ({ raw: await response.text().catch(() => "") }));
}

async function postJson(path, body) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  return { response, data: await readJson(response) };
}

async function run() {
  const results = [];

  const home = await fetch(`${BASE_URL}/`);
  assert(home.ok, `app shell failed: HTTP ${home.status}`);
  results.push("app shell loads");

  const unauthorizedGoals = await fetch(`${BASE_URL}/api/users/smoke-user/goals`);
  const unauthorizedBody = await readJson(unauthorizedGoals);
  assert(unauthorizedGoals.status === 401, `user route should reject missing auth, got HTTP ${unauthorizedGoals.status}`);
  assert(
    unauthorizedBody.code === "auth.missing_id_token" || String(unauthorizedBody.error || "").includes("Missing Firebase ID token"),
    `unexpected user-route auth error: ${JSON.stringify(unauthorizedBody)}`
  );
  results.push("user-scoped API blocks missing Firebase token");

  const unauthorizedCalendarSync = await postJson("/api/calendar/sync", {
    userId: "smoke-user",
    accessToken: "local-preview-token-active-123"
  });
  assert(
    unauthorizedCalendarSync.response.status === 401,
    `calendar sync should reject missing auth, got HTTP ${unauthorizedCalendarSync.response.status}`
  );
  assert(
    /Missing Firebase ID token|auth\.missing_id_token/i.test(unauthorizedCalendarSync.data.error || unauthorizedCalendarSync.data.code || ""),
    `unexpected calendar auth error: ${JSON.stringify(unauthorizedCalendarSync.data)}`
  );
  results.push("calendar sync blocks missing Firebase token");

  const unauthorizedPlanEvents = await postJson("/api/calendar/create-plan-events", {
    userId: "smoke-user",
    accessToken: "local-preview-token-active-123",
    goal: {
      id: "smoke-goal",
      title: "Smoke calendar goal",
      dailyPlan: [{ date: "2026-07-01", task: "Smoke focus block", durationHours: 1 }]
    }
  });
  assert(
    unauthorizedPlanEvents.response.status === 401,
    `calendar event creation should reject missing auth, got HTTP ${unauthorizedPlanEvents.response.status}`
  );
  results.push("calendar event creation blocks missing Firebase token");

  const unauthorizedGmail = await postJson("/api/gmail/extract", {
    userId: "smoke-user",
    accessToken: ""
  });
  assert(
    unauthorizedGmail.response.status === 401,
    `gmail extraction should reject missing auth, got HTTP ${unauthorizedGmail.response.status}`
  );
  assert(
    /Missing Firebase ID token|auth\.missing_id_token/i.test(unauthorizedGmail.data.error || unauthorizedGmail.data.code || ""),
    `unexpected gmail auth error: ${JSON.stringify(unauthorizedGmail.data)}`
  );
  results.push("gmail extraction blocks missing Firebase token");

  const noBillsVoice = await postJson("/api/voice/command", {
    userId: "smoke-voice-user",
    command: "What is my billing summary?",
    goalsSnapshot: [],
    billingSnapshot: []
  });
  assert(noBillsVoice.response.ok, `voice billing/no-bills failed: HTTP ${noBillsVoice.response.status}`);
  assert(
    /no .*billing|no .*bills|no .*unpaid|not.*recorded/i.test(noBillsVoice.data.response || ""),
    `voice no-bills answer was not logical: ${JSON.stringify(noBillsVoice.data)}`
  );
  results.push("voice agent answers empty billing state logically");

  const billDueVoice = await postJson("/api/voice/command", {
    userId: "smoke-voice-user",
    command: "Give me my billing summary",
    goalsSnapshot: [],
    billingSnapshot: [
      {
        id: "bill-smoke-1",
        userId: "smoke-voice-user",
        name: "AWS Cloud Infrastructure",
        category: "utility",
        amount: 84.5,
        dueDate: "2026-07-01",
        paid: false,
        recurring: "monthly"
      }
    ]
  });
  assert(billDueVoice.response.ok, `voice billing/with-bill failed: HTTP ${billDueVoice.response.status}`);
  assert(
    /AWS|84|2026-07-01|unpaid|due/i.test(billDueVoice.data.response || ""),
    `voice billing answer ignored live bill data: ${JSON.stringify(billDueVoice.data)}`
  );
  results.push("voice agent reads live billing snapshot");

  const importantTaskVoice = await postJson("/api/voice/command", {
    userId: "smoke-voice-user",
    command: "What is my most important task this week?",
    goalsSnapshot: [
      {
        id: "goal-low",
        title: "Nice to have portfolio polish",
        deadline: "2026-07-30",
        priority: "low",
        riskLevel: "low",
        progressPercentage: 80,
        subtasks: [
          { id: "sub-low", title: "Change accent color", completed: false, estimatedHours: 1, dueDate: "2026-07-28" }
        ]
      },
      {
        id: "goal-urgent",
        title: "Hackathon submission tomorrow",
        deadline: "2026-06-30",
        priority: "urgent",
        riskLevel: "high",
        progressPercentage: 25,
        nextBestAction: "Record the final demo walkthrough",
        subtasks: [
          { id: "sub-urgent", title: "Record final demo walkthrough", completed: false, estimatedHours: 2, dueDate: "2026-06-29" }
        ]
      }
    ],
    billingSnapshot: []
  });
  assert(importantTaskVoice.response.ok, `voice important-task failed: HTTP ${importantTaskVoice.response.status}`);
  assert(
    /Hackathon|demo|urgent|tomorrow|Record/i.test(importantTaskVoice.data.response || ""),
    `voice priority answer ignored ranked goals: ${JSON.stringify(importantTaskVoice.data)}`
  );
  results.push("voice agent ranks real goals by urgency/risk/progress");

  console.log(`Smoke/security checks passed against ${BASE_URL}:`);
  results.forEach((item) => console.log(`- ${item}`));
}

run().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
