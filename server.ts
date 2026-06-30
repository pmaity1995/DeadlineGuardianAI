import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isServerlessFunction = Boolean(process.env.FUNCTION_TARGET || process.env.K_SERVICE || process.env.FIREBASE_CONFIG);

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ limit: "10mb", extended: true }));

// In-memory + disk file-backed database helper
const DB_FILE = process.env.DB_FILE || path.join(isServerlessFunction ? "/tmp" : process.cwd(), "db.json");

function getUidFromEmail(email: string): string {
  const cleanEmail = email.toLowerCase().trim();
  let hash = 0;
  for (let i = 0; i < cleanEmail.length; i++) {
    hash = (hash << 5) - hash + cleanEmail.charCodeAt(i);
    hash |= 0;
  }
  return "usr_" + Math.abs(hash).toString(16);
}

function resolveUid(uidOrEmail: string): string {
  if (!uidOrEmail) {
    throw new Error("Authenticated user id is required.");
  }
  const trimmed = uidOrEmail.trim();
  if (trimmed.includes("@")) {
    return getUidFromEmail(trimmed.toLowerCase());
  }
  return trimmed;
}

interface UserData {
  uid: string;
  email: string;
  username?: string;
  name?: string;
  photoURL?: string;
  jobTitle?: string;
  careerGoal?: string;
  timezone?: string;
  preferredWorkingHours?: string;
  skills?: { name: string; level: number; xp: number }[];
  productivityHistory?: { date: string; score: number }[];
  goals: any[];
  notifications: any[];
  billing: any[];
  gmailTasks?: any[];
}

interface LocalDB {
  goals: any[];
  profiles?: any[];
  billing?: any[];
  users?: any[];
  users_data?: Record<string, UserData>;
}

function readDB(): LocalDB {
  try {
    if (fs.existsSync(DB_FILE)) {
      const content = fs.readFileSync(DB_FILE, "utf-8");
      const parsed = JSON.parse(content);
      return {
        goals: Array.isArray(parsed.goals) ? parsed.goals : [],
        profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
        billing: Array.isArray(parsed.billing) ? parsed.billing : [],
        users: Array.isArray(parsed.users) ? parsed.users : [],
        users_data: parsed.users_data || {}
      };
    }
  } catch (error) {
    console.error("Failed to read DB, using clean baseline", error);
  }
  return { goals: [], profiles: [], billing: [], users: [], users_data: {} };
}

function writeDB(data: LocalDB) {
  try {
    const nextContent = JSON.stringify(data, null, 2);
    if (fs.existsSync(DB_FILE) && fs.readFileSync(DB_FILE, "utf-8") === nextContent) {
      return;
    }
    fs.writeFileSync(DB_FILE, nextContent, "utf-8");
  } catch (error) {
    console.error("Failed to write to DB", error);
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function sendRouteError(res: express.Response, step: string, error: unknown, status = 500) {
  const message = errorMessage(error);
  console.error(`[${step}]`, error);
  return res.status(status).json({
    error: `${step}: ${message}`,
    message,
    step
  });
}

class HttpRouteError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function bearerTokenFromRequest(req: express.Request) {
  const header = req.headers.authorization || "";
  const [scheme, token] = header.split(" ");
  return scheme?.toLowerCase() === "bearer" ? token : "";
}

async function verifyFirebaseRequestUser(req: express.Request, expectedUid: string) {
  const apiKey = process.env.VITE_FIREBASE_API_KEY;
  if (!apiKey) {
    throw new HttpRouteError(500, "auth.firebase_key_missing", "Server cannot verify Firebase users because VITE_FIREBASE_API_KEY is missing.");
  }

  const idToken = bearerTokenFromRequest(req);
  if (!idToken) {
    throw new HttpRouteError(401, "auth.missing_id_token", "Missing Firebase ID token. Sign in again and retry.");
  }

  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken })
  });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new HttpRouteError(401, "auth.invalid_id_token", payload?.error?.message || "Firebase ID token verification failed.");
  }

  const firebaseUser = payload?.users?.[0];
  if (!firebaseUser?.localId) {
    throw new HttpRouteError(401, "auth.invalid_id_token", "Firebase ID token did not resolve to a user.");
  }
  if (firebaseUser.localId !== expectedUid) {
    throw new HttpRouteError(403, "auth.uid_mismatch", "Authenticated user cannot access another user's workspace.");
  }
  if (firebaseUser.emailVerified !== true) {
    throw new HttpRouteError(403, "auth.email_not_verified", "Email verification is required before dashboard access.");
  }

  return firebaseUser;
}

function normalizeNotification(notification: any): any {
  const inferredType = notification.type || notification.category || "recommendation";
  const typeMap: Record<string, string> = {
    info: "recommendation",
    deadline: "warning",
    danger: "warning",
    risk: "missed",
    gcal: "calendar"
  };

  return {
    id: notification.id || `notif-${crypto.randomUUID()}`,
    type: typeMap[inferredType] || inferredType,
    message: notification.message || notification.description || notification.title || "Guardian notification",
    timestamp: notification.timestamp || notification.createdAt || new Date().toISOString(),
    read: Boolean(notification.read)
  };
}

function recalculateGoalStats(goal: any) {
  const totalSubtasks = Array.isArray(goal.subtasks) ? goal.subtasks.length : 0;
  const completedSubtasks = totalSubtasks ? goal.subtasks.filter((s: any) => s.completed).length : 0;
  const remainingEffortHours = totalSubtasks
    ? goal.subtasks
        .filter((s: any) => !s.completed)
        .reduce((sum: number, s: any) => sum + (Number(s.estimatedHours) || 0), 0)
    : Number(goal.estimatedEffortHours) || 0;
  const progress = totalSubtasks > 0 ? Math.round((completedSubtasks / totalSubtasks) * 100) : 0;
  goal.progressPercentage = progress;
  goal.productivityScore = progress;
  goal.estimatedEffortHours = Math.round(remainingEffortHours * 10) / 10;
  goal.updatedAt = new Date().toISOString();
  return goal;
}

function getUserData(db: LocalDB, uid: string): UserData {
  if (!db.users_data) db.users_data = {};
  if (!db.users_data[uid]) {
    const user = db.users?.find(u => u.uid === uid || getUidFromEmail(u.email) === uid);
    const email = user?.email || uid;
    db.users_data[uid] = {
      uid,
      email,
      username: user?.username,
      name: user?.name,
      photoURL: user?.photoURL,
      goals: [],
      notifications: [],
      billing: [],
      gmailTasks: []
    };
  }
  
  const ud = db.users_data[uid];
  const user = db.users?.find(u => u.uid === uid || getUidFromEmail(u.email) === uid);
  if (user) {
    ud.uid = uid;
    ud.email = user.email || ud.email || uid;
    ud.username = ud.username || user.username;
    ud.name = ud.name || user.name;
    ud.photoURL = ud.photoURL || user.photoURL;
  }
  if (!ud.goals) ud.goals = [];
  ud.goals = ud.goals.map(recalculateGoalStats);
  if (!ud.notifications) ud.notifications = [];
  ud.notifications = ud.notifications.map(normalizeNotification);
  if (!ud.billing) ud.billing = [];
  if (!ud.gmailTasks) ud.gmailTasks = [];
  return ud;
}

// Populate pre-configured mock goals so the app looks ready immediately!
function getSeedGoalsForUser(userId: string): any[] {
  const getRelativeDate = (daysOffset: number): string => {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    return d.toISOString().split("T")[0];
  };

  const nowStr = new Date().toISOString();

  return [
    {
      id: `goal-${userId}-1`,
      userId: userId,
      title: "Read \"Atomic Habits\" book",
      deadline: getRelativeDate(-3),
      difficulty: "low",
      availableHoursPerDay: 1,
      description: "Read James Clear's Atomic Habits to understand systems-based personal productivity and habit building.",
      goalSummary: "Establish identity-based habits and construct a 1% daily improvement plan.",
      priority: "low",
      riskLevel: "low",
      estimatedEffortHours: 4,
      subtasks: [
        {
          id: `sub-${userId}-1-1`,
          title: "Purchase or download the book",
          description: "Get digital or audio version of the book.",
          dueDate: getRelativeDate(-5),
          estimatedHours: 1,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 5).toISOString()
        },
        {
          id: `sub-${userId}-1-2`,
          title: "Read chapters 1 to 10 on habit loops",
          description: "Learn about the cue, craving, response, and reward.",
          dueDate: getRelativeDate(-4),
          estimatedHours: 2,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 4).toISOString()
        },
        {
          id: `sub-${userId}-1-3`,
          title: "Summarize the four laws of behavior change",
          description: "Write down key notes for making habits obvious, attractive, easy, and satisfying.",
          dueDate: getRelativeDate(-3),
          estimatedHours: 1,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 3).toISOString()
        }
      ],
      dailyPlan: [
        {
          date: getRelativeDate(-5),
          task: "Purchase or download Atomic Habits book and configure reading environment",
          durationHours: 1
        },
        {
          date: getRelativeDate(-4),
          task: "Read chapters 1 to 10 and note habit cues",
          durationHours: 2
        },
        {
          date: getRelativeDate(-3),
          task: "Summarize takeaways on four laws of behavior change",
          durationHours: 1
        }
      ],
      warnings: [],
      nextBestAction: "Apply the 2-Minute Rule to your next high-priority coding task.",
      progressPercentage: 100,
      productivityScore: 100,
      createdAt: nowStr,
      updatedAt: nowStr
    },
    {
      id: `goal-${userId}-2`,
      userId: userId,
      title: "Organize personal study notes",
      deadline: getRelativeDate(-1),
      difficulty: "low",
      availableHoursPerDay: 2,
      description: "Consolidate and digitize loose note papers and scattered markdown files from recent bootcamps.",
      goalSummary: "Structure system notes by topic folder and index key code snippets for quick lookup.",
      priority: "low",
      riskLevel: "low",
      estimatedEffortHours: 6,
      subtasks: [
        {
          id: `sub-${userId}-2-1`,
          title: "Collect scattered paper notes and digital files",
          description: "Retrieve items from desk drawers, bookmarks, and local desktop downloads.",
          dueDate: getRelativeDate(-3),
          estimatedHours: 2,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 3).toISOString()
        },
        {
          id: `sub-${userId}-2-2`,
          title: "Categorize by subject folders (Frontend, Backend, DevOps)",
          description: "Sort files neatly into logical topic folders.",
          dueDate: getRelativeDate(-2),
          estimatedHours: 2,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 2).toISOString()
        },
        {
          id: `sub-${userId}-2-3`,
          title: "Digitize core snippets into centralized markdown directory",
          description: "Save code templates as searchable snippets.",
          dueDate: getRelativeDate(-1),
          estimatedHours: 2,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 1).toISOString()
        }
      ],
      dailyPlan: [
        {
          date: getRelativeDate(-3),
          task: "Gather and index loose bootcamp paper notes",
          durationHours: 2
        },
        {
          date: getRelativeDate(-2),
          task: "Sort notes into frontend, backend, and infrastructure folders",
          durationHours: 2
        },
        {
          date: getRelativeDate(-1),
          task: "Digitize core snippets into structured markdown folder",
          durationHours: 2
        }
      ],
      warnings: [],
      nextBestAction: "Upload the summarized index to your personal backup drive.",
      progressPercentage: 100,
      productivityScore: 100,
      createdAt: nowStr,
      updatedAt: nowStr
    },
    {
      id: `goal-${userId}-3`,
      userId: userId,
      title: "Update LinkedIn profile",
      deadline: getRelativeDate(5),
      difficulty: "medium",
      availableHoursPerDay: 2,
      description: "Optimize professional profile to increase inbound recruiter engagement.",
      goalSummary: "Refresh professional summary, list recent project milestones, and request skills endorsements.",
      priority: "low",
      riskLevel: "low",
      estimatedEffortHours: 5,
      subtasks: [
        {
          id: `sub-${userId}-3-1`,
          title: "Rewrite professional headline and about bio section",
          description: "Draft an engaging, keywords-optimized professional summary.",
          dueDate: getRelativeDate(-1),
          estimatedHours: 1,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 1).toISOString()
        },
        {
          id: `sub-${userId}-3-2`,
          title: "Detail achievements from your latest Hackathon React Frontend project",
          description: "Describe technical challenges, frameworks used, and measurable results.",
          dueDate: getRelativeDate(2),
          estimatedHours: 2,
          completed: false
        },
        {
          id: `sub-${userId}-3-3`,
          title: "Request recommendations from former team leads and colleagues",
          description: "Send friendly direct outreach asking for recommendations on key achievements.",
          dueDate: getRelativeDate(5),
          estimatedHours: 2,
          completed: false
        }
      ],
      dailyPlan: [
        {
          date: getRelativeDate(-1),
          task: "Draft headlines, professional summaries, and review skills list",
          durationHours: 1
        },
        {
          date: getRelativeDate(2),
          task: "Detail key project outcomes and add relevant visual links",
          durationHours: 2
        },
        {
          date: getRelativeDate(5),
          task: "Send recommendations request outreach to professional circle",
          durationHours: 2
        }
      ],
      warnings: ["Ensure profile photo is up-to-date and professional."],
      nextBestAction: "Draft a personalized message to 3 colleagues requesting skill recommendations.",
      progressPercentage: 33,
      productivityScore: 33,
      createdAt: nowStr,
      updatedAt: nowStr
    },
    {
      id: `goal-${userId}-4`,
      userId: userId,
      title: "Complete Docker fundamentals course",
      deadline: getRelativeDate(4),
      difficulty: "medium",
      availableHoursPerDay: 3,
      description: "Learn containerization basics, multi-stage builds, and docker-compose management.",
      goalSummary: "Master core container operations, image optimization, and volume mounts.",
      priority: "medium",
      riskLevel: "low",
      estimatedEffortHours: 9,
      subtasks: [
        {
          id: `sub-${userId}-4-1`,
          title: "Complete lecture modules on Containers vs VMs and Basic Commands",
          description: "Watch standard online training modules and practice CLI commands.",
          dueDate: getRelativeDate(-2),
          estimatedHours: 3,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 2).toISOString()
        },
        {
          id: `sub-${userId}-4-2`,
          title: "Practice writing Dockerfiles for React and Node.js applications",
          description: "Configure layer caching and multi-stage production builds.",
          dueDate: getRelativeDate(-1),
          estimatedHours: 3,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 1).toISOString()
        },
        {
          id: `sub-${userId}-4-3`,
          title: "Set up a multi-container database & api flow using Docker Compose",
          description: "Coordinate service linkages and configure environment ports.",
          dueDate: getRelativeDate(3),
          estimatedHours: 3,
          completed: false
        }
      ],
      dailyPlan: [
        {
          date: getRelativeDate(-2),
          task: "Watch lectures and practice core Docker terminal commands",
          durationHours: 3
        },
        {
          date: getRelativeDate(-1),
          task: "Write optimized multi-stage Dockerfiles for node and client builds",
          durationHours: 3
        },
        {
          date: getRelativeDate(3),
          task: "Compose container linkages and test environment variables passing",
          durationHours: 3
        }
      ],
      warnings: ["Ensure local Docker Desktop has sufficient system resources allocated."],
      nextBestAction: "Practice creating multi-stage Dockerfiles to minimize asset bundle size.",
      progressPercentage: 66,
      productivityScore: 66,
      createdAt: nowStr,
      updatedAt: nowStr
    },
    {
      id: `goal-${userId}-5`,
      userId: userId,
      title: "Build personal portfolio website",
      deadline: getRelativeDate(8),
      difficulty: "high",
      availableHoursPerDay: 4,
      description: "Create an interactive, accessible portfolio showcasing completed engineering projects.",
      goalSummary: "Develop responsive layouts, interactive project bento grids, and contact form handlers.",
      priority: "medium",
      riskLevel: "low",
      estimatedEffortHours: 12,
      subtasks: [
        {
          id: `sub-${userId}-5-1`,
          title: "Design wireframe sketches and draft content copywriting",
          description: "Outline layout blueprints and define main taglines.",
          dueDate: getRelativeDate(-2),
          estimatedHours: 3,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 2).toISOString()
        },
        {
          id: `sub-${userId}-5-2`,
          title: "Build custom CSS layout structures and interactive bento components",
          description: "Style bento elements with modern tailwind gradients.",
          dueDate: getRelativeDate(2),
          estimatedHours: 3,
          completed: false
        },
        {
          id: `sub-${userId}-5-3`,
          title: "Configure contact form with serverless handler integration",
          description: "Establish api triggers to receive user messages.",
          dueDate: getRelativeDate(5),
          estimatedHours: 3,
          completed: false
        },
        {
          id: `sub-${userId}-5-4`,
          title: "Deploy the final static build using cloud hosting provider",
          description: "Bind custom DNS settings and secure HTTPS endpoints.",
          dueDate: getRelativeDate(8),
          estimatedHours: 3,
          completed: false
        }
      ],
      dailyPlan: [
        {
          date: getRelativeDate(-2),
          task: "Review inspiration designs and write copywriting for projects",
          durationHours: 3
        },
        {
          date: getRelativeDate(2),
          task: "Implement desktop-first grid styles and dynamic details modals",
          durationHours: 3
        },
        {
          date: getRelativeDate(5),
          task: "Configure form API endpoints and secure custom domains",
          durationHours: 3
        },
        {
          date: getRelativeDate(8),
          task: "Build optimized output bundles and push live deployment",
          durationHours: 3
        }
      ],
      warnings: ["Consider page loading performance with compressed media assets."],
      nextBestAction: "Optimize project showcase cards for high contrast and modern typography.",
      progressPercentage: 25,
      productivityScore: 25,
      createdAt: nowStr,
      updatedAt: nowStr
    },
    {
      id: `goal-${userId}-6`,
      userId: userId,
      title: "Learn Terraform basics",
      deadline: getRelativeDate(2),
      difficulty: "medium",
      availableHoursPerDay: 2,
      description: "Understand Infrastructure as Code principles using HashiCorp Configuration Language (HCL).",
      goalSummary: "Learn declarative syntax, resource provisioning, state tracking, and remote backend configs.",
      priority: "medium",
      riskLevel: "medium",
      estimatedEffortHours: 6,
      subtasks: [
        {
          id: `sub-${userId}-6-1`,
          title: "Study HCL syntax, providers, and basic resource declarations",
          description: "Complete reading modules and practice local code templates.",
          dueDate: getRelativeDate(-2),
          estimatedHours: 2,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 2).toISOString()
        },
        {
          id: `sub-${userId}-6-2`,
          title: "Provision local resources using Docker provider locally",
          description: "Spin up containers programmatically using terraform configs.",
          dueDate: getRelativeDate(-1),
          estimatedHours: 2,
          completed: false
        },
        {
          id: `sub-${userId}-6-3`,
          title: "Configure remote state storage with locking using AWS S3 & DynamoDB",
          description: "Setup robust state safeguards for remote teams.",
          dueDate: getRelativeDate(2),
          estimatedHours: 2,
          completed: false
        }
      ],
      dailyPlan: [
        {
          date: getRelativeDate(-2),
          task: "Watch syntax introductory modules and review provider structures",
          durationHours: 2
        },
        {
          date: getRelativeDate(-1),
          task: "Construct and apply your first local configuration file",
          durationHours: 2
        },
        {
          date: getRelativeDate(2),
          task: "Configure cloud backend storage and test state locking",
          durationHours: 2
        }
      ],
      warnings: [
        "Delayed Milestone: 'Provision local resources' was set for yesterday but remains pending.",
        "Short timeline: 2 days remaining to complete the rest of the course modules."
      ],
      nextBestAction: "Complete the local Docker provider resource provisioning exercise immediately.",
      progressPercentage: 33,
      productivityScore: 33,
      createdAt: nowStr,
      updatedAt: nowStr
    },
    {
      id: `goal-${userId}-7`,
      userId: userId,
      title: "Prepare for software engineering interview",
      deadline: getRelativeDate(1),
      difficulty: "high",
      availableHoursPerDay: 8,
      description: "Technical and behavioral preparation for upcoming major platform role.",
      goalSummary: "Review high-frequency coding patterns, scale-out architectures, and soft skills answers.",
      priority: "high",
      riskLevel: "high",
      estimatedEffortHours: 16,
      subtasks: [
        {
          id: `sub-${userId}-7-1`,
          title: "Revise arrays, hash maps, trees, and graphs algorithmic patterns",
          description: "Practice top high-frequency coding problems focusing on optimal complexity.",
          dueDate: getRelativeDate(-3),
          estimatedHours: 4,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 3).toISOString()
        },
        {
          id: `sub-${userId}-7-2`,
          title: "Draft STAR-method responses for top behavioral leadership scenarios",
          description: "Structure answers for soft skills, conflict resolution, and leadership lessons.",
          dueDate: getRelativeDate(-2),
          estimatedHours: 4,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 2).toISOString()
        },
        {
          id: `sub-${userId}-7-3`,
          title: "Conduct mock technical whiteboard session under timed pressure",
          description: "Perform whiteboard mock simulation and evaluate edge cases.",
          dueDate: getRelativeDate(-1),
          estimatedHours: 4,
          completed: false
        },
        {
          id: `sub-${userId}-7-4`,
          title: "Study system design scaling patterns, load balancers, and caching tiers",
          description: "Review multi-region setups, DB replication, and proxy rules.",
          dueDate: getRelativeDate(1),
          estimatedHours: 4,
          completed: false
        }
      ],
      dailyPlan: [
        {
          date: getRelativeDate(-3),
          task: "Revise big-O notation and solve algorithmic patterns",
          durationHours: 4
        },
        {
          date: getRelativeDate(-2),
          task: "Formulate clean stories for behavioral questions",
          durationHours: 4
        },
        {
          date: getRelativeDate(-1),
          task: "Conduct mock whiteboard technical coding interview sessions",
          durationHours: 4
        },
        {
          date: getRelativeDate(1),
          task: "Revise database replication, caching, and scalable load balancers",
          durationHours: 4
        }
      ],
      warnings: [
        "Critical Overdue: Mock whiteboard tech session is overdue.",
        "Extremely high pressure: 1 day left before the interview date."
      ],
      nextBestAction: "Run through a timed 45-minute coding simulation on a dynamic array problem.",
      progressPercentage: 50,
      productivityScore: 50,
      createdAt: nowStr,
      updatedAt: nowStr
    },
    {
      id: `goal-${userId}-8`,
      userId: userId,
      title: "Complete AWS Solutions Architect preparation",
      deadline: getRelativeDate(3),
      difficulty: "high",
      availableHoursPerDay: 4,
      description: "Study core cloud services to pass the AWS Certified Solutions Architect Associate exam.",
      goalSummary: "Review architectural best practices across compute, storage, networking, and security tiers.",
      priority: "high",
      riskLevel: "high",
      estimatedEffortHours: 12,
      subtasks: [
        {
          id: `sub-${userId}-8-1`,
          title: "Study AWS global infrastructure, EC2 virtual servers, and IAM roles",
          description: "Complete module notes and review policy definitions.",
          dueDate: getRelativeDate(-3),
          estimatedHours: 3,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 3).toISOString()
        },
        {
          id: `sub-${userId}-8-2`,
          title: "Configure isolated VPC subnets, NAT gateways, and routing tables in a lab",
          description: "Construct mock architectures and configure network rules.",
          dueDate: getRelativeDate(-2),
          estimatedHours: 3,
          completed: false
        },
        {
          id: `sub-${userId}-8-3`,
          title: "Practice setup of RDS and DynamoDB multi-region databases",
          description: "Set up replication rules and understand failover conditions.",
          dueDate: getRelativeDate(-1),
          estimatedHours: 3,
          completed: false
        },
        {
          id: `sub-${userId}-8-4`,
          title: "Complete full solutions architect practice test under timed exam rules",
          description: "Solve sixty-five complex questions inside the simulator.",
          dueDate: getRelativeDate(3),
          estimatedHours: 3,
          completed: false
        }
      ],
      dailyPlan: [
        {
          date: getRelativeDate(-3),
          task: "Study core computing, billing boundaries, and IAM principles",
          durationHours: 3
        },
        {
          date: getRelativeDate(-2),
          task: "Create multi-subnet VPCs and test security rules",
          durationHours: 3
        },
        {
          date: getRelativeDate(-1),
          task: "Deploy RDS databases and test load balancing config",
          durationHours: 3
        },
        {
          date: getRelativeDate(3),
          task: "Take mock solutions architect exam and review incorrect answers",
          durationHours: 3
        }
      ],
      warnings: [
        "Urgent Schedule Deficit: Multiple cloud labs are behind schedule by 2 days.",
        "Only 3 days left with 3 major syllabus domains remaining."
      ],
      nextBestAction: "Complete the VPC subnets configuration and routing tables lab today.",
      progressPercentage: 25,
      productivityScore: 25,
      createdAt: nowStr,
      updatedAt: nowStr
    },
    {
      id: `goal-${userId}-9`,
      userId: userId,
      title: "Submit Hackathon Project before deadline",
      deadline: getRelativeDate(1),
      difficulty: "high",
      availableHoursPerDay: 6,
      description: "Submit the Deadline Guardian AI full-stack submission before the official review window closes.",
      goalSummary: "Verify backend API stability, polish user dashboard charts, and connect live OAuth sync.",
      priority: "urgent",
      riskLevel: "high",
      estimatedEffortHours: 16,
      subtasks: [
        {
          id: `sub-${userId}-9-1`,
          title: "Implement responsive dashboard views and mobile drawer layout",
          description: "Structure layout metrics with clean grid spacing.",
          dueDate: getRelativeDate(-3),
          estimatedHours: 4,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 3).toISOString()
        },
        {
          id: `sub-${userId}-9-2`,
          title: "Wire up backend API endpoints and secure credentials proxy routing",
          description: "Establish safe local express server routes.",
          dueDate: getRelativeDate(-2),
          estimatedHours: 4,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 2).toISOString()
        },
        {
          id: `sub-${userId}-9-3`,
          title: "Connect Google OAuth 2.0 flow using client-side GIS wrapper",
          description: "Build secure authentication redirects.",
          dueDate: getRelativeDate(0),
          estimatedHours: 4,
          completed: true,
          completedAt: new Date().toISOString()
        },
        {
          id: `sub-${userId}-9-4`,
          title: "Conduct final deployment verification and submit workspace video",
          description: "Finalize submission forms and record pitch summary.",
          dueDate: getRelativeDate(1),
          estimatedHours: 4,
          completed: false
        }
      ],
      dailyPlan: [
        {
          date: getRelativeDate(-3),
          task: "Design modular components, navigation paths, and user feedback cards",
          durationHours: 4
        },
        {
          date: getRelativeDate(-2),
          task: "Implement backend routes, proxy server ports, and storage databases",
          durationHours: 4
        },
        {
          date: getRelativeDate(-1),
          task: "Secure client authentication and synchronize calendar data",
          durationHours: 4
        },
        {
          date: getRelativeDate(1),
          task: "Verify deployment bundle builds and submit final workspace URL",
          durationHours: 4
        }
      ],
      warnings: [
        "Imminent Submission Deadline: Project must be turned in tomorrow.",
        "Action Needed: Complete deploy checks to prevent boot crashes."
      ],
      nextBestAction: "Deploy backend to Cloud Run, configure port 3000 mapping, and test user session flows.",
      progressPercentage: 75,
      productivityScore: 75,
      createdAt: nowStr,
      updatedAt: nowStr
    },
    {
      id: `goal-${userId}-10`,
      userId: userId,
      title: "Finish Master's Thesis Presentation",
      deadline: getRelativeDate(1),
      difficulty: "high",
      availableHoursPerDay: 6,
      description: "Finalize slide deck and speech delivery for Master's in Computer Science defense.",
      goalSummary: "Synthesize research methodologies, compile validation graphs, and rehearse timing.",
      priority: "urgent",
      riskLevel: "high",
      estimatedEffortHours: 12,
      subtasks: [
        {
          id: `sub-${userId}-10-1`,
          title: "Outline literature review and write down research objectives",
          description: "Verify bibliography details and thesis arguments.",
          dueDate: getRelativeDate(-2),
          estimatedHours: 3,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 2).toISOString()
        },
        {
          id: `sub-${userId}-10-2`,
          title: "Compile experiment results and format validation bar charts",
          description: "Style data comparisons neatly with high resolution labels.",
          dueDate: getRelativeDate(-1),
          estimatedHours: 3,
          completed: true,
          completedAt: new Date(Date.now() - 86400000 * 1).toISOString()
        },
        {
          id: `sub-${userId}-10-3`,
          title: "Draft slides for thesis defense and write key presenter cues",
          description: "Synthesize main contributions on slide slides templates.",
          dueDate: getRelativeDate(0),
          estimatedHours: 3,
          completed: false
        },
        {
          id: `sub-${userId}-10-4`,
          title: "Practice speaking delivery with simulated timer limits",
          description: "Run presentation dry runs under twenty minutes constraint.",
          dueDate: getRelativeDate(1),
          estimatedHours: 3,
          completed: false
        }
      ],
      dailyPlan: [
        {
          date: getRelativeDate(-2),
          task: "Compile literature review summaries and state core research problem",
          durationHours: 3
        },
        {
          date: getRelativeDate(-1),
          task: "Prepare experiment metrics, validation graphs, and accuracy tables",
          durationHours: 3
        },
        {
          date: getRelativeDate(0),
          task: "Create thesis defense slide templates and draft speaker notes",
          durationHours: 3
        },
        {
          date: getRelativeDate(1),
          task: "Rehearse full presentation timing under strict 20 minutes limit",
          durationHours: 3
        }
      ],
      warnings: [
        "High Risk of Overrun: Slide preparation and live presentation speech practice must be completed immediately.",
        "Defense session is tomorrow morning."
      ],
      nextBestAction: "Rehearse the entire presentation speech with a timed timer to ensure it fits under 20 minutes.",
      progressPercentage: 50,
      productivityScore: 50,
      createdAt: nowStr,
      updatedAt: nowStr
    }
  ];
}

// Demo data is now opt-in only through POST /api/users/:uid/load-demo-data.

// Retrieve user goals under isolated users/{uid}/goals path without automatic seeding.
export function getUserGoalsAndSeedIfNeeded(userId: string): any[] {
  const db = readDB();
  const uid = resolveUid(userId);
  const ud = getUserData(db, uid);
  return ud.goals || [];
}

function parseFirestoreValue(value: any): any {
  if (!value || typeof value !== "object") return value;
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("booleanValue" in value) return Boolean(value.booleanValue);
  if ("timestampValue" in value) return value.timestampValue;
  if ("nullValue" in value) return null;
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(parseFirestoreValue);
  if ("mapValue" in value) {
    return Object.fromEntries(
      Object.entries(value.mapValue.fields || {}).map(([key, nestedValue]) => [key, parseFirestoreValue(nestedValue)])
    );
  }
  return value;
}

function parseFirestoreDocument(document: any): any {
  return Object.fromEntries(
    Object.entries(document.fields || {}).map(([key, value]) => [key, parseFirestoreValue(value)])
  );
}

async function fetchFirestoreGoalsForUser(uid: string, idToken?: string | null): Promise<any[] | null> {
  const projectId = process.env.VITE_FIREBASE_PROJECT_ID;
  if (!projectId || !idToken) return null;

  const response = await fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/users/${encodeURIComponent(uid)}/goals`,
    {
      headers: {
        Authorization: `Bearer ${idToken}`
      }
    }
  );

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`firestore.goals_read_failed: ${response.status} ${text}`);
  }

  const payload = await response.json();
  return (payload.documents || []).map(parseFirestoreDocument).map(recalculateGoalStats);
}

function pendingSubtasks(goal: any) {
  return Array.isArray(goal.subtasks) ? goal.subtasks.filter((subtask: any) => !subtask.completed) : [];
}

function scoreGoalImportance(goal: any) {
  const priorityScore: Record<string, number> = { urgent: 120, high: 85, medium: 45, low: 15 };
  const riskScore: Record<string, number> = { high: 80, medium: 40, low: 10 };
  const deadlineMs = new Date(goal.deadline).getTime();
  const daysUntilDeadline = Number.isFinite(deadlineMs)
    ? Math.ceil((deadlineMs - Date.now()) / 86400000)
    : 30;
  const deadlineScore = daysUntilDeadline <= 0 ? 100 : daysUntilDeadline <= 7 ? 90 - daysUntilDeadline * 8 : Math.max(0, 28 - daysUntilDeadline);
  const progressPenalty = Math.max(0, 100 - (Number(goal.progressPercentage) || 0)) * 0.45;
  const pendingScore = pendingSubtasks(goal).length * 12;

  return (
    (priorityScore[String(goal.priority || "low").toLowerCase()] || 0) +
    (riskScore[String(goal.riskLevel || "low").toLowerCase()] || 0) +
    deadlineScore +
    progressPenalty +
    pendingScore
  );
}

function rankImportantGoals(goals: any[]) {
  return goals
    .filter((goal) => (Number(goal.progressPercentage) || 0) < 100)
    .map((goal) => ({
      ...goal,
      pendingSubtaskCount: pendingSubtasks(goal).length,
      importanceScore: Math.round(scoreGoalImportance(goal))
    }))
    .sort((a, b) => b.importanceScore - a.importanceScore);
}

function billingItemsOnlyCommand(command: string) {
  const cmd = command.toLowerCase().trim();
  return cmd.includes("bill") || cmd.includes("money") || cmd.includes("finance") || cmd.includes("payment") || cmd.includes("owe");
}

// Lazy retrieval of the GoogleGenAI instance to avoid startup failures if key is absent
let aiInstance: GoogleGenAI | null = null;
function getAIInstance() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY" || apiKey.trim() === "") {
    return null;
  }
  if (!aiInstance) {
    aiInstance = new GoogleGenAI({
      apiKey: apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build"
        }
      }
    });
  }
  return aiInstance;
}

const getGeminiModel = () => process.env.GEMINI_MODEL || "gemini-flash-lite-latest";

async function generateGeminiContentWithRetry(ai: GoogleGenAI, request: any, attempts = 2) {
  let lastError: any;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await ai.models.generateContent(request);
    } catch (error: any) {
      lastError = error;
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
      }
    }
  }
  throw lastError;
}

const toDateKey = (date: Date) => date.toISOString().split("T")[0];

function compactCalendarEventsForPrompt(calendarEvents?: any[]) {
  if (!Array.isArray(calendarEvents)) return [];
  return calendarEvents
    .filter((event) => event && event.date && event.title)
    .slice(0, 30)
    .map((event) => ({
      title: String(event.title).slice(0, 120),
      date: event.date,
      start: event.start || event.date,
      end: event.end || "",
      allDay: Boolean(event.allDay),
      source: event.source || "calendar"
    }));
}

function buildPlanningPrompt(input: {
  title: string;
  deadline: string;
  difficulty: "low" | "medium" | "high";
  availableHoursPerDay: number;
  description?: string;
  calendarEvents?: any[];
}) {
  const todayStr = toDateKey(new Date());
  const busySlots = compactCalendarEventsForPrompt(input.calendarEvents);
  return `You are Deadline Guardian AI, a proactive productivity agent.
Today is ${todayStr}.

Analyze this user goal:
- Title: ${input.title}
- Deadline: ${input.deadline}
- Difficulty: ${input.difficulty}
- Available hours per day: ${input.availableHoursPerDay}
- Description: ${input.description || "No description provided."}

Connected Google Calendar busy slots for the next 30 days:
${busySlots.length ? JSON.stringify(busySlots, null, 2) : "No connected calendar events were provided."}

Return strict JSON only using this shape:
{
  "goalSummary": "",
  "priority": "low | medium | high | urgent",
  "riskLevel": "low | medium | high",
  "estimatedEffortHours": 0,
  "subtasks": [
    { "title": "", "description": "", "dueDate": "YYYY-MM-DD", "estimatedHours": 0 }
  ],
  "dailyPlan": [
    { "date": "YYYY-MM-DD", "task": "", "durationHours": 0 }
  ],
  "warnings": [],
  "nextBestAction": ""
}

Rules:
- Infer the real domain from the title and description.
- Do not use generic software-build tasks unless this is actually a software-build goal.
- For job interviews, include role mapping, STAR stories, technical drills, project walkthroughs, mock interview practice, questions, and logistics where relevant.
- Each subtask must describe a concrete output and fit between today and the deadline.
- Daily plan should prioritize the next 7 days or all days until deadline, whichever is shorter.
- Use the connected calendar busy slots to schedule on less crowded dates when possible.
- If a dailyPlan item must land on a busy date, keep duration realistic and add a specific warning about the calendar conflict.
- Warnings should be specific and useful, not decorative.
- nextBestAction must be one concrete action the user can begin immediately.`;
}

function planResponseSchema() {
  return {
    type: Type.OBJECT,
    properties: {
      goalSummary: { type: Type.STRING },
      priority: { type: Type.STRING, enum: ["low", "medium", "high", "urgent"] },
      riskLevel: { type: Type.STRING, enum: ["low", "medium", "high"] },
      estimatedEffortHours: { type: Type.NUMBER },
      subtasks: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            description: { type: Type.STRING },
            dueDate: { type: Type.STRING },
            estimatedHours: { type: Type.NUMBER }
          },
          required: ["title", "description", "dueDate", "estimatedHours"]
        }
      },
      dailyPlan: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            date: { type: Type.STRING },
            task: { type: Type.STRING },
            durationHours: { type: Type.NUMBER }
          },
          required: ["date", "task", "durationHours"]
        }
      },
      warnings: {
        type: Type.ARRAY,
        items: { type: Type.STRING }
      },
      nextBestAction: { type: Type.STRING }
    },
    required: [
      "goalSummary",
      "priority",
      "riskLevel",
      "estimatedEffortHours",
      "subtasks",
      "dailyPlan",
      "warnings",
      "nextBestAction"
    ]
  };
}

async function generateAIPlan(input: {
  title: string;
  deadline: string;
  difficulty: "low" | "medium" | "high";
  availableHoursPerDay: number;
  description?: string;
  calendarEvents?: any[];
}) {
  const ai = getAIInstance();
  if (!ai) {
    throw new HttpRouteError(500, "gemini.missing_api_key", "Server-side GEMINI_API_KEY is required for live AI planning.");
  }

  try {
    const response = await generateGeminiContentWithRetry(ai, {
      model: getGeminiModel(),
      contents: buildPlanningPrompt(input),
      config: {
        responseMimeType: "application/json",
        responseSchema: planResponseSchema()
      }
    });

    return JSON.parse((response.text || "{}").trim());
  } catch (apiError: any) {
    console.warn("Gemini plan generation failed:", apiError?.message || apiError);
    throw new HttpRouteError(502, "gemini.plan_failed", `Gemini planning failed: ${apiError?.message || "model request failed"}`);
  }
}

// REST Api routes
// 1. POST /api/goals/analyze
app.post("/api/goals/analyze", async (req, res) => {
  try {
    const { title, deadline, difficulty, availableHoursPerDay, description, calendarEvents } = req.body;
    const parsedHours = Number(availableHoursPerDay);

    if (
      !title?.trim() ||
      !deadline ||
      !["low", "medium", "high"].includes(difficulty) ||
      !Number.isFinite(parsedHours) ||
      parsedHours <= 0 ||
      parsedHours > 24
    ) {
      return res.status(400).json({
        error: "Title, valid deadline, difficulty, and 0.25-24 daily hours are required."
      });
    }

    const plan = await generateAIPlan({
      title: title.trim(),
      deadline,
      difficulty,
      availableHoursPerDay: parsedHours,
      description: description || "",
      calendarEvents: Array.isArray(calendarEvents) ? calendarEvents : []
    });
    return res.json(plan);
  } catch (error: any) {
    console.error("General Analyze Error:", error);
    return res.status(error?.status || 500).json({
      error: error.message || "Failed to analyze with Gemini",
      code: error?.code || "gemini.analyze_failed",
      step: "analyze-goal"
    });
  }
});

app.use("/api/users/:uid", async (req, res, next) => {
  try {
    const expectedUid = resolveUid(req.params.uid);
    await verifyFirebaseRequestUser(req, expectedUid);
    next();
  } catch (error: any) {
    const status = error?.status || 500;
    return res.status(status).json({
      error: error?.message || String(error),
      code: error?.code || "auth.user_route_verification_failed",
      step: "auth.verify-user-route"
    });
  }
});

// POST /api/users/:uid/goals
const handlePostGoal = async (req: express.Request, res: express.Response) => {
  try {
    const { uid } = req.params;
    const { userId, title, deadline, difficulty, availableHoursPerDay, description, aiPlan, calendarEvents } = req.body;
    const parsedHours = Number(availableHoursPerDay);

    const targetUserId = uid || userId;
    if (!targetUserId) {
      return res.status(400).json({ error: "User id is required. Use /api/users/:uid/goals.", step: "create-goal" });
    }
    const resolved = resolveUid(targetUserId);

    if (
      !title?.trim() ||
      !deadline ||
      !["low", "medium", "high"].includes(difficulty) ||
      !Number.isFinite(parsedHours) ||
      parsedHours <= 0 ||
      parsedHours > 24
    ) {
      return res.status(400).json({ error: "Missing or invalid required properties", step: "create-goal" });
    }

    const plan = aiPlan || await generateAIPlan({
      title: title.trim(),
      deadline,
      difficulty,
      availableHoursPerDay: parsedHours,
      description: description || "",
      calendarEvents: Array.isArray(calendarEvents) ? calendarEvents : []
    });

    const subtasksWithIds = (plan.subtasks || []).map((sub: any) => ({
      id: `sub-${crypto.randomUUID()}`,
      title: sub.title || "Focused work block",
      description: sub.description || "Complete the next meaningful checkpoint for this goal.",
      dueDate: sub.dueDate || deadline,
      estimatedHours: Number(sub.estimatedHours) || 1,
      completed: false
    }));

    const newGoal = {
      id: `goal-${crypto.randomUUID()}`,
      userId: resolved,
      title: title.trim(),
      deadline,
      difficulty,
      availableHoursPerDay: parsedHours,
      description: description || "",
      goalSummary: plan.goalSummary || `A structured roadmap for ${title.trim()}.`,
      priority: plan.priority || "medium",
      riskLevel: plan.riskLevel || "medium",
      estimatedEffortHours: Number(plan.estimatedEffortHours) || subtasksWithIds.reduce((sum: number, s: any) => sum + s.estimatedHours, 0),
      subtasks: subtasksWithIds,
      dailyPlan: plan.dailyPlan || [],
      warnings: plan.warnings || [],
      nextBestAction: plan.nextBestAction || "Start the first focused work block today.",
      progressPercentage: 0,
      productivityScore: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const db = readDB();
    const userData = getUserData(db, resolved);
    userData.goals.push(recalculateGoalStats(newGoal));
    writeDB(db);

    return res.status(201).json(newGoal);
  } catch (error: any) {
    console.error("Create Goal Error:", error);
    return res.status(500).json({ error: error.message || String(error), step: "create-goal" });
  }
};

app.post("/api/users/:uid/goals", handlePostGoal);

// GET /api/users/:uid/goals
const handleGetGoals = (req: express.Request, res: express.Response) => {
  try {
    const { uid } = req.params;
    const userId = uid || (req.query.userId as string);
    if (!userId) {
      return res.status(400).json({ error: "User id is required. Use /api/users/:uid/goals.", step: "get-goals" });
    }
    return res.json(getUserGoalsAndSeedIfNeeded(userId));
  } catch (error: any) {
    console.error("Get Goals Error:", error);
    return res.status(500).json({ error: error.message || String(error), step: "get-goals" });
  }
};

app.get("/api/users/:uid/goals", handleGetGoals);

// GET /api/users/:uid/goals/:id
const handleGetGoalById = (req: express.Request, res: express.Response) => {
  try {
    const { uid, id } = req.params;
    const db = readDB();
    let goal = null;
    if (uid) {
      const resolved = resolveUid(uid);
      const userData = getUserData(db, resolved);
      goal = userData.goals.find((g) => g.id === id);
    } else {
      return res.status(400).json({ error: "User id is required. Use /api/users/:uid/goals/:id.", step: "get-goal-by-id" });
    }

    if (!goal) {
      return res.status(404).json({ error: "Goal not found", step: "get-goal-by-id" });
    }
    return res.json(goal);
  } catch (error: any) {
    console.error("Get Goal By ID Error:", error);
    return res.status(500).json({ error: error.message || String(error), step: "get-goal-by-id" });
  }
};

app.get("/api/users/:uid/goals/:id", handleGetGoalById);

// PATCH /api/users/:uid/goals/:id/subtasks/:subtaskId/complete
const handlePatchSubtaskComplete = (req: express.Request, res: express.Response) => {
  try {
    const { uid, id, subtaskId } = req.params;
    const { completed } = req.body;

    const db = readDB();
    let match = null;
    if (uid) {
      const resolved = resolveUid(uid);
      const userData = getUserData(db, resolved);
      const index = userData.goals.findIndex((g) => g.id === id);
      if (index !== -1) {
        match = { goal: userData.goals[index], uid: resolved, index };
      }
    } else {
      return res.status(400).json({ error: "User id is required. Use /api/users/:uid/goals/:id/subtasks/:subtaskId/complete.", step: "patch-subtask" });
    }

    if (!match) {
      return res.status(404).json({ error: "Goal not found", step: "patch-subtask" });
    }

    const { goal, uid: targetUid, index: goalIndex } = match;
    const subtask = goal.subtasks.find((s: any) => s.id === subtaskId);
    if (!subtask) {
      return res.status(404).json({ error: "Subtask not found", step: "patch-subtask" });
    }

    subtask.completed = completed;
    subtask.completedAt = completed ? new Date().toISOString() : undefined;

    recalculateGoalStats(goal);

    const userData = getUserData(db, targetUid);
    userData.goals[goalIndex] = goal;
    writeDB(db);

    return res.json(goal);
  } catch (error: any) {
    console.error("Patch Subtask Error:", error);
    return res.status(500).json({ error: error.message || String(error), step: "patch-subtask" });
  }
};

app.patch("/api/users/:uid/goals/:id/subtasks/:subtaskId/complete", handlePatchSubtaskComplete);

// POST /api/users/:uid/goals/:id/replan
const handlePostReplan = async (req: express.Request, res: express.Response) => {
  try {
    const { uid, id } = req.params;
    const db = readDB();
    const calendarEvents = Array.isArray(req.body?.calendarEvents) ? req.body.calendarEvents : [];
    
    let match = null;
    if (uid) {
      const resolved = resolveUid(uid);
      const userData = getUserData(db, resolved);
      const index = userData.goals.findIndex((g) => g.id === id);
      if (index !== -1) {
        match = { goal: userData.goals[index], uid: resolved, index };
      }
    } else {
      return res.status(400).json({ error: "User id is required. Use /api/users/:uid/goals/:id/replan.", step: "replan-goal" });
    }

    if (!match) {
      return res.status(404).json({ error: "Goal not found", step: "replan-goal" });
    }

    const { goal, uid: targetUid, index: goalIndex } = match;
    const completedList = goal.subtasks.filter((s: any) => s.completed);
    const pendingList = goal.subtasks.filter((s: any) => !s.completed);

    const ai = getAIInstance();
    if (!ai) {
      return res.status(500).json({
        error: "Server-side GEMINI_API_KEY is required for live AI replanning.",
        code: "gemini.missing_api_key",
        step: "replan-goal"
      });
    }

    try {
      const todayStr = new Date().toISOString().split("T")[0];
      const busySlots = compactCalendarEventsForPrompt(calendarEvents);
      const prompt = `You are strict task planner AI agent named Deadline Guardian.
The user is falling behind or updating their plan for the goal: "${goal.title}".
Goal Deadline: "${goal.deadline}" (Current today's date: "${todayStr}")
Total available hours per day: ${goal.availableHoursPerDay}
General Goal description: "${goal.description}"

CURRENT STATE:
- ${completedList.length} subtasks COMPLETED: ${JSON.stringify(completedList.map(t => t.title))}
- ${pendingList.length} subtasks PENDING: ${JSON.stringify(pendingList.map(t => ({ title: t.title, description: t.description, estimatedHours: t.estimatedHours })))}

CONNECTED GOOGLE CALENDAR BUSY SLOTS NEXT 30 DAYS:
${busySlots.length ? JSON.stringify(busySlots, null, 2) : "No connected calendar events were provided."}

Help them replan! Reschedule the PENDING subtasks and construct a revised physical schedule from tomorrow onwards.
Use the calendar busy slots to avoid crowded days when possible. If a conflict cannot be avoided, keep the duration realistic and add a warning naming the conflict risk.
You must output a JSON object adhering STRICTLY to this structure:
{
  "goalSummary": "string (updated plan roadmap focus)",
  "priority": "low" | "medium" | "high" | "urgent",
  "riskLevel": "low" | "medium" | "high",
  "dailyPlan": [
    {
      "date": "string (YYYY-MM-DD)",
      "task": "string",
      "durationHours": number
    }
  ],
  "warnings": [
    "string (warnings specifically about current delay, remaining workload, and risk level)"
  ],
  "nextBestAction": "string (one single immediate actionable next step)"
}

Keep dates within tomorrow (${new Date(Date.now() + 86400000).toISOString().split("T")[0]}) to the final deadline (${goal.deadline}).`;

      const response = await generateGeminiContentWithRetry(ai, {
        model: getGeminiModel(),
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              goalSummary: { type: Type.STRING },
              priority: { type: Type.STRING, enum: ["low", "medium", "high", "urgent"] },
              riskLevel: { type: Type.STRING, enum: ["low", "medium", "high"] },
              dailyPlan: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    date: { type: Type.STRING },
                    task: { type: Type.STRING },
                    durationHours: { type: Type.NUMBER }
                  },
                  required: ["date", "task", "durationHours"]
                }
              },
              warnings: {
                type: Type.ARRAY,
                items: { type: Type.STRING }
              },
              nextBestAction: { type: Type.STRING }
            },
            required: ["goalSummary", "priority", "riskLevel", "dailyPlan", "warnings", "nextBestAction"]
          }
        }
      });

      const parsed = JSON.parse(response.text.trim());

      goal.goalSummary = parsed.goalSummary;
      goal.priority = parsed.priority;
      goal.riskLevel = parsed.riskLevel;
      goal.dailyPlan = parsed.dailyPlan;
      goal.warnings = parsed.warnings;
      goal.nextBestAction = parsed.nextBestAction;
      recalculateGoalStats(goal);

      const userData = getUserData(db, targetUid);
      userData.goals[goalIndex] = goal;
      writeDB(db);

      return res.json(goal);
    } catch (apiError: any) {
      console.warn("Gemini Live Replan failed:", apiError?.message || apiError);
      return res.status(502).json({
        error: `Gemini replan failed: ${apiError?.message || "model request failed"}`,
        code: "gemini.replan_failed",
        step: "replan-goal"
      });
    }
  } catch (error: any) {
    console.error("General Replan Error:", error);
    return res.status(500).json({ error: error.message || String(error), step: "replan-goal" });
  }
};

app.post("/api/users/:uid/goals/:id/replan", handlePostReplan);

// 7. GET /api/dashboard/stats
const handleGetDashboardStats = (req: express.Request, res: express.Response) => {
  try {
    const userId = req.params.uid || (req.query.userId as string);
    if (!userId) {
      return res.status(400).json({ error: "User id is required. Use /api/users/:uid/dashboard/stats.", step: "dashboard-stats" });
    }
    const userGoals = getUserGoalsAndSeedIfNeeded(userId);

    const totalGoals = userGoals.length;
    const activeGoals = userGoals.filter((g) => g.progressPercentage < 100).length;
    const completedGoals = userGoals.filter((g) => g.progressPercentage === 100).length;

    // Productivity Score = completed subtasks / total subtasks * 100 across all goals
    let totalSubtasksAll = 0;
    let completedSubtasksAll = 0;
    let totalWarningsAll = 0;

    const riskBreakdown = { low: 0, medium: 0, high: 0 };
    const priorityBreakdown = { low: 0, medium: 0, high: 0, urgent: 0 };

    userGoals.forEach((g) => {
      totalSubtasksAll += g.subtasks.length;
      completedSubtasksAll += g.subtasks.filter((s: any) => s.completed).length;
      totalWarningsAll += g.warnings.length;

      const risk = (g.riskLevel || "low").toLowerCase();
      if (risk === "high") riskBreakdown.high++;
      else if (risk === "medium") riskBreakdown.medium++;
      else riskBreakdown.low++;

      const priority = (g.priority || "low").toLowerCase();
      if (priority === "urgent") priorityBreakdown.urgent++;
      else if (priority === "high") priorityBreakdown.high++;
      else if (priority === "medium") priorityBreakdown.medium++;
      else priorityBreakdown.low++;
    });

    const overallProductivityScore = totalSubtasksAll > 0 
      ? Math.round((completedSubtasksAll / totalSubtasksAll) * 100) 
      : 0;

    const stats = {
      totalGoals,
      activeGoals,
      completedGoals,
      overallProductivityScore,
      riskBreakdown,
      priorityBreakdown,
      warningCount: totalWarningsAll
    };

    return res.json(stats);
  } catch (error: any) {
    console.error("Dashboard Stats Error:", error);
    return res.status(500).json({ error: error.message || "Failed to calculate stats", step: "dashboard-stats" });
  }
};

app.get("/api/users/:uid/dashboard/stats", handleGetDashboardStats);

// ==========================================
// AUTHENTICATION ENDPOINTS
// ==========================================
function normalizeEmail(email: string): string {
  return email.toLowerCase().trim();
}

function normalizeUsername(username: string): string {
  return username.toLowerCase().trim();
}

function isValidUsername(username: string): boolean {
  return /^[a-z0-9][a-z0-9_-]{2,23}$/.test(normalizeUsername(username));
}

function getCanonicalUid(record: any): string | undefined {
  return record?.uid || (record?.email ? getUidFromEmail(record.email) : undefined);
}

function findEmailOwner(db: LocalDB, email: string, uid?: string) {
  const normalizedEmail = normalizeEmail(email);
  const userOwner = db.users?.find((user) => {
    const ownerUid = getCanonicalUid(user);
    return normalizeEmail(user.email || "") === normalizedEmail && ownerUid !== uid;
  });
  if (userOwner) return userOwner;

  const dataOwner = Object.values(db.users_data || {}).find((profile) => {
    const ownerUid = profile.uid;
    return normalizeEmail(profile.email || "") === normalizedEmail && ownerUid !== uid;
  });
  return dataOwner;
}

function findUsernameOwner(db: LocalDB, username: string, uid?: string) {
  const normalizedUsername = normalizeUsername(username);
  const userOwner = db.users?.find((user) => {
    const ownerUid = getCanonicalUid(user);
    return normalizeUsername(user.username || "") === normalizedUsername && ownerUid !== uid;
  });
  if (userOwner) return userOwner;

  const dataOwner = Object.values(db.users_data || {}).find((profile) => {
    const ownerUid = profile.uid;
    return normalizeUsername(profile.username || "") === normalizedUsername && ownerUid !== uid;
  });
  return dataOwner;
}

function deriveUsername(email: string, uid: string): string {
  const base = normalizeUsername(email.split("@")[0].replace(/[^a-z0-9_-]/gi, "-")).slice(0, 18);
  return isValidUsername(base) ? base : `user-${uid.slice(-6).toLowerCase()}`;
}

function buildUserResponse(profile: UserData) {
  return {
    uid: profile.uid,
    username: profile.username,
    name: profile.name || profile.email,
    email: profile.email,
    photoURL: profile.photoURL
  };
}

app.post("/api/auth/check-availability", (req, res) => {
  try {
    const normalizedEmail = normalizeEmail(req.body.email || "");
    const normalizedUsername = normalizeUsername(req.body.username || "");

    if (!normalizedEmail || !normalizedEmail.includes("@")) {
      return res.status(400).json({ error: "auth/invalid-email" });
    }
    if (!isValidUsername(normalizedUsername)) {
      return res.status(400).json({ error: "Username must be 3-24 characters and use only letters, numbers, underscores, or hyphens." });
    }

    const db = readDB();
    if (findEmailOwner(db, normalizedEmail)) {
      return res.status(409).json({ error: "This email is already registered. Please log in." });
    }
    if (findUsernameOwner(db, normalizedUsername)) {
      return res.status(409).json({ error: "This username is already taken. Please choose another." });
    }

    return res.json({ success: true, available: true });
  } catch (error) {
    return sendRouteError(res, "auth.check-availability", error);
  }
});

app.post("/api/users/:uid/profile/activate", (req, res) => {
  try {
    const uid = resolveUid(req.params.uid);
    const normalizedEmail = normalizeEmail(req.body.email || "");
    const incomingUsername = normalizeUsername(req.body.username || "");
    const emailVerified = req.body.emailVerified === true;

    if (!uid) {
      return res.status(400).json({ error: "Authenticated Firebase UID is required." });
    }
    if (!normalizedEmail || !normalizedEmail.includes("@")) {
      return res.status(400).json({ error: "auth/invalid-email" });
    }
    if (!emailVerified) {
      return res.status(403).json({ error: "Email verification is required before dashboard access." });
    }

    const db = readDB();
    if (!db.users) db.users = [];
    if (!db.users_data) db.users_data = {};

    const existingUser = db.users.find((user) => getCanonicalUid(user) === uid || normalizeEmail(user.email || "") === normalizedEmail);
    const username = incomingUsername || existingUser?.username || db.users_data[uid]?.username || deriveUsername(normalizedEmail, uid);

    if (!isValidUsername(username)) {
      return res.status(400).json({ error: "Username must be 3-24 characters and use only letters, numbers, underscores, or hyphens." });
    }
    if (findEmailOwner(db, normalizedEmail, uid)) {
      return res.status(409).json({ error: "This email is already registered. Please log in." });
    }
    if (findUsernameOwner(db, username, uid)) {
      return res.status(409).json({ error: "This username is already taken. Please choose another." });
    }

    const now = new Date().toISOString();
    const nextUser = {
      ...(existingUser || {}),
      uid,
      email: normalizedEmail,
      username,
      name: req.body.name || existingUser?.name || db.users_data[uid]?.name || normalizedEmail.split("@")[0],
      photoURL: req.body.photoURL || existingUser?.photoURL || db.users_data[uid]?.photoURL,
      provider: "firebase",
      emailVerified: true,
      createdAt: existingUser?.createdAt || now,
      updatedAt: now
    };

    db.users = db.users.filter((user) => getCanonicalUid(user) !== uid && normalizeEmail(user.email || "") !== normalizedEmail);
    db.users.push(nextUser);

    const userData = getUserData(db, uid);
    userData.uid = uid;
    userData.email = normalizedEmail;
    userData.username = username;
    userData.name = nextUser.name;
    userData.photoURL = nextUser.photoURL;
    userData.jobTitle = userData.jobTitle || "Software Developer";
    userData.careerGoal = userData.careerGoal || "Become an expert in AI-augmented engineering";
    userData.timezone = userData.timezone || "Asia/Kolkata";
    userData.preferredWorkingHours = userData.preferredWorkingHours || "09:00 - 17:00";
    userData.skills = userData.skills?.length
      ? userData.skills
      : [
          { name: "React", level: 2, xp: 240 },
          { name: "TypeScript", level: 1, xp: 90 },
          { name: "Node.js", level: 1, xp: 40 },
          { name: "Gemini APIs", level: 1, xp: 10 }
        ];
    userData.productivityHistory = userData.productivityHistory?.length
      ? userData.productivityHistory
      : [{ date: new Date().toISOString().split("T")[0], score: 0 }];

    writeDB(db);

    return res.json({ success: true, user: buildUserResponse(userData) });
  } catch (error) {
    return sendRouteError(res, "auth.activate-profile", error);
  }
});

// ==========================================
// USER PROFILE ENDPOINTS
// ==========================================
const handleGetProfile = (req: express.Request, res: express.Response) => {
  try {
    const { uid } = req.params;
    const uidOrEmail = uid || (req.query.email as string);
    if (!uidOrEmail) {
      return res.status(400).json({ error: "User id is required. Use /api/users/:uid/profile.", step: "get-profile" });
    }
    const resolved = resolveUid(uidOrEmail);
    
    const db = readDB();
    const ud = getUserData(db, resolved);
    const userRecord = db.users?.find(u => u.uid === resolved || getUidFromEmail(u.email) === resolved);
    const profileEmail = ud.email || userRecord?.email || uidOrEmail;
    
    if (!ud.name) {
      ud.name = userRecord?.name || (profileEmail.includes("@")
        ? profileEmail.split("@")[0].replace(/[^a-zA-Z]/g, " ").replace(/\b\w/g, c => c.toUpperCase())
        : "Demo User");
    }
    if (!ud.photoURL) {
      ud.photoURL = undefined;
    }
    if (!ud.jobTitle) {
      ud.jobTitle = "Software Developer";
    }
    if (!ud.careerGoal) {
      ud.careerGoal = "Become an expert in AI-augmented engineering";
    }
    if (!ud.timezone) {
      ud.timezone = "America/Los_Angeles";
    }
    if (!ud.preferredWorkingHours) {
      ud.preferredWorkingHours = "09:00 - 17:00";
    }
    if (!ud.skills || ud.skills.length === 0) {
      ud.skills = [
        { name: "React", level: 2, xp: 240 },
        { name: "TypeScript", level: 1, xp: 90 },
        { name: "Node.js", level: 1, xp: 40 },
        { name: "Gemini APIs", level: 1, xp: 10 }
      ];
    }
    if (!ud.productivityHistory || ud.productivityHistory.length === 0) {
      ud.productivityHistory = [
        { date: "2026-06-19", score: 65 },
        { date: "2026-06-20", score: 70 },
        { date: "2026-06-21", score: 85 },
        { date: "2026-06-22", score: 80 },
        { date: "2026-06-23", score: 95 }
      ];
    }
    
    writeDB(db);
    return res.json(ud);
  } catch (error: any) {
    console.error("Get Profile Error:", error);
    return res.status(500).json({ error: error.message || String(error), step: "get-profile" });
  }
};

app.get("/api/users/:uid/profile", handleGetProfile);

const handlePostProfile = (req: express.Request, res: express.Response) => {
  try {
    const { uid } = req.params;
    const { email, name, photoURL, jobTitle, careerGoal, timezone, preferredWorkingHours, skills, productivityHistory } = req.body;
    
    const targetUserId = uid || email;
    if (!targetUserId) {
      return res.status(400).json({ error: "User id is required. Use /api/users/:uid/profile.", step: "save-profile" });
    }
    const resolved = resolveUid(targetUserId);
    
    const db = readDB();
    const ud = getUserData(db, resolved);
    
    ud.uid = resolved;
    if (email) ud.email = email;
    ud.name = name || ud.name || "Anonymous User";
    if (photoURL !== undefined) ud.photoURL = photoURL;
    ud.jobTitle = jobTitle || ud.jobTitle || "Developer";
    ud.careerGoal = careerGoal || ud.careerGoal || "";
    ud.timezone = timezone || ud.timezone || "America/Los_Angeles";
    ud.preferredWorkingHours = preferredWorkingHours || ud.preferredWorkingHours || "09:00 - 17:00";
    if (skills) ud.skills = skills;
    if (productivityHistory) ud.productivityHistory = productivityHistory;
    
    writeDB(db);
    return res.json(ud);
  } catch (error: any) {
    console.error("Save Profile Error:", error);
    return res.status(500).json({ error: error.message || String(error), step: "save-profile" });
  }
};

app.post("/api/users/:uid/profile", handlePostProfile);

// ==========================================
// BILLING MANAGEMENT ENDPOINTS
// ==========================================
const handleGetBilling = (req: express.Request, res: express.Response) => {
  try {
    const { uid } = req.params;
    const userId = uid || (req.query.userId as string);
    if (!userId) {
      return res.status(400).json({ error: "User id is required. Use /api/users/:uid/billing.", step: "get-billing" });
    }
    const resolved = resolveUid(userId);
    
    const db = readDB();
    const ud = getUserData(db, resolved);

    return res.json(ud.billing || []);
  } catch (error: any) {
    console.error("Get Billing Error:", error);
    return res.status(500).json({ error: error.message || String(error), step: "get-billing" });
  }
};

app.get("/api/users/:uid/billing", handleGetBilling);

const handlePostBilling = (req: express.Request, res: express.Response) => {
  try {
    const { uid } = req.params;
    const { userId, name, category, amount, dueDate, recurring } = req.body;
    
    const targetUserId = uid || userId;
    if (!targetUserId) {
      return res.status(400).json({ error: "User id is required. Use /api/users/:uid/billing.", step: "add-bill" });
    }
    const resolved = resolveUid(targetUserId);
    
    if (!name || !amount || !dueDate) {
      return res.status(400).json({ error: "Required fields missing", step: "add-bill" });
    }
    
    const db = readDB();
    const ud = getUserData(db, resolved);
    
    const newBill = {
      id: `bill-${Date.now()}`,
      userId: resolved,
      name,
      category: category || "subscription",
      amount: Number(amount),
      dueDate,
      paid: false,
      recurring: recurring || "monthly"
    };
    
    ud.billing.push(newBill);
    writeDB(db);
    return res.json(newBill);
  } catch (error: any) {
    console.error("Add Bill Error:", error);
    return res.status(500).json({ error: error.message || String(error), step: "add-bill" });
  }
};

app.post("/api/users/:uid/billing", handlePostBilling);

const handlePayBill = (req: express.Request, res: express.Response) => {
  try {
    const { uid, id } = req.params;
    const db = readDB();
    
    let bill = null;
    let targetUid = "";
    if (uid) {
      targetUid = resolveUid(uid);
      const ud = getUserData(db, targetUid);
      bill = ud.billing.find(b => b.id === id);
    } else {
      return res.status(400).json({ error: "User id is required. Use /api/users/:uid/billing/:id/pay.", step: "pay-bill" });
    }
    
    if (!bill) {
      return res.status(404).json({ error: "Bill not found", step: "pay-bill" });
    }
    
    bill.paid = true;
    writeDB(db);
    return res.json(bill);
  } catch (error: any) {
    console.error("Pay Bill Error:", error);
    return res.status(500).json({ error: error.message || String(error), step: "pay-bill" });
  }
};

app.patch("/api/users/:uid/billing/:id/pay", handlePayBill);

// ==========================================
// USER NOTIFICATION ENDPOINTS
// ==========================================
app.get("/api/users/:uid/notifications", (req, res) => {
  try {
    const { uid } = req.params;
    const resolved = resolveUid(uid);
    const db = readDB();
    const ud = getUserData(db, resolved);
    ud.notifications = (ud.notifications || []).map(normalizeNotification);
    return res.json(ud.notifications);
  } catch (error: any) {
    return res.status(500).json({ error: error.message || String(error), step: "get-notifications" });
  }
});

app.post("/api/users/:uid/notifications", (req, res) => {
  try {
    const { uid } = req.params;
    const { title, description, category, type, message, timestamp, read } = req.body;
    const resolved = resolveUid(uid);
    const db = readDB();
    const ud = getUserData(db, resolved);
    const newNotif = normalizeNotification({
      id: `notif-${crypto.randomUUID()}`,
      type: type || category || "recommendation",
      message: message || description || title || "New Deadline Guardian update",
      timestamp: timestamp || "Just now",
      read
    });
    if (!ud.notifications) ud.notifications = [];
    ud.notifications.push(newNotif);
    writeDB(db);
    return res.json(newNotif);
  } catch (error: any) {
    return res.status(500).json({ error: error.message || String(error), step: "create-notification" });
  }
});

app.patch("/api/users/:uid/notifications/:id", (req, res) => {
  try {
    const { uid, id } = req.params;
    const { read } = req.body;
    const resolved = resolveUid(uid);
    const db = readDB();
    const ud = getUserData(db, resolved);
    const notif = ud.notifications.find(n => n.id === id);
    if (!notif) return res.status(404).json({ error: "Notification not found" });
    notif.read = !!read;
    writeDB(db);
    return res.json(normalizeNotification(notif));
  } catch (error: any) {
    return res.status(500).json({ error: error.message || String(error), step: "patch-notification" });
  }
});

app.delete("/api/users/:uid/notifications/:id", (req, res) => {
  try {
    const { uid, id } = req.params;
    const resolved = resolveUid(uid);
    const db = readDB();
    const ud = getUserData(db, resolved);
    ud.notifications = ud.notifications.filter(n => n.id !== id);
    writeDB(db);
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || String(error), step: "delete-notification" });
  }
});

// ==========================================
// USER DEMO DATA SEED ENDPOINT
// ==========================================
app.post("/api/users/:uid/load-demo-data", (req, res) => {
  try {
    const { uid } = req.params;
    const resolved = resolveUid(uid);
    const db = readDB();
    const ud = getUserData(db, resolved);
    
    // Copy high-fidelity seed goals
    const demoGoals = getSeedGoalsForUser(resolved);
    ud.goals = demoGoals;
    
    // Copy sample bills
    ud.billing = [
      {
        id: `bill-${Date.now()}-1`,
        userId: resolved,
        name: "AWS Cloud Infrastructure Billing",
        category: "utility",
        amount: 84.50,
        dueDate: new Date(Date.now() + 86400000 * 2).toISOString().split("T")[0],
        paid: false,
        recurring: "monthly"
      },
      {
        id: `bill-${Date.now()}-2`,
        userId: resolved,
        name: "GitHub Copilot Pro Subscription",
        category: "subscription",
        amount: 19.00,
        dueDate: new Date(Date.now() + 86400000 * 5).toISOString().split("T")[0],
        paid: false,
        recurring: "monthly"
      }
    ];
    
    // Create notifications
    ud.notifications = [
      {
        id: `notif-${crypto.randomUUID()}`,
        type: "recommendation",
        message: "Demo workspace loaded with high-fidelity roadmap goals, billing items, and calendar-ready deadline signals.",
        read: false,
        timestamp: "Just now"
      }
    ];
    
    writeDB(db);
    return res.json({ success: true, goals: ud.goals, billing: ud.billing, notifications: ud.notifications });
  } catch (error: any) {
    console.error("Load demo data error:", error);
    return res.status(500).json({ error: error.message || String(error), step: "load-demo-data" });
  }
});

// ==========================================
// COGNITIVE EMAIL TASK EXTRACTION (GMAIL API PROXY)
// ==========================================
function sanitizeExtractedGmailTasks(tasks: any[]) {
  const allowedTypes = new Set(["deadline", "bill", "interview", "meeting", "submission", "urgent"]);
  return tasks
    .filter((task) => task && allowedTypes.has(String(task.type || "").toLowerCase()))
    .map((task) => ({
      id: task.id || `gmail-task-${crypto.randomUUID()}`,
      title: String(task.title || "Untitled Gmail commitment").slice(0, 160),
      deadline: String(task.deadline || new Date().toISOString().split("T")[0]).slice(0, 10),
      description: String(task.description || "").slice(0, 500),
      difficulty: ["low", "medium", "high"].includes(String(task.difficulty)) ? task.difficulty : "medium",
      type: String(task.type).toLowerCase(),
      cost: typeof task.cost === "number" ? task.cost : undefined,
      sourceEmail: String(task.sourceEmail || "Recent Gmail message").slice(0, 160),
      extractedAt: new Date().toISOString()
    }));
}

app.post("/api/gmail/extract", async (req, res) => {
  try {
    const { accessToken, userId } = req.body;
    if (!userId) {
      return res.status(400).json({ error: "User id is required for Gmail extraction.", step: "gmail-extract" });
    }

    const resolvedUserId = resolveUid(userId);
    await verifyFirebaseRequestUser(req, resolvedUserId);

    const gmailToken = typeof accessToken === "string" ? accessToken.trim() : "";
    if (!gmailToken) {
      return res.status(400).json({
        error: "Connect Gmail to extract deadline-related tasks.",
        code: "gmail.missing_access_token",
        step: "gmail-extract"
      });
    }

    const listUrl = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
    listUrl.searchParams.set("maxResults", "8");
    listUrl.searchParams.set("q", 'newer_than:30d (deadline OR due OR interview OR meeting OR bill OR invoice OR payment OR submit OR submission OR urgent)');
    listUrl.searchParams.set("fields", "messages/id,nextPageToken,resultSizeEstimate");

    const response = await fetch(listUrl, {
      headers: { Authorization: `Bearer ${gmailToken}` }
    });

    if (!response.ok) {
      const failure = await readGoogleApiFailure(response);
      console.error("Gmail list API failure:", failure);
      return res.status(response.status).json({
        error: "Connect Gmail to extract deadline-related tasks.",
        code: failure.payload?.error?.status || failure.payload?.error?.code || "gmail.api_failed",
        devError: failure.message,
        step: "gmail-extract"
      });
    }

    const listData = await response.json();
    const messages = Array.isArray(listData.messages) ? listData.messages : [];
    const emails = [];
    for (const msg of messages) {
      const detailUrl = new URL(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}`);
      detailUrl.searchParams.set("format", "metadata");
      detailUrl.searchParams.append("metadataHeaders", "Subject");
      detailUrl.searchParams.append("metadataHeaders", "From");
      detailUrl.searchParams.append("metadataHeaders", "Date");
      detailUrl.searchParams.set("fields", "id,snippet,payload/headers");

      const detailRes = await fetch(detailUrl, {
        headers: { Authorization: `Bearer ${gmailToken}` }
      });

      if (!detailRes.ok) {
        const failure = await readGoogleApiFailure(detailRes);
        console.error("Gmail message metadata API failure:", failure);
        return res.status(detailRes.status).json({
          error: "Gmail connection expired or missing Gmail readonly permission. Reconnect Gmail and try again.",
          code: failure.payload?.error?.status || failure.payload?.error?.code || "gmail.message_fetch_failed",
          devError: failure.message,
          step: "gmail-extract"
        });
      }

      const detailData = await detailRes.json();
      const headers = detailData.payload?.headers || [];
      const subject = headers.find((h: any) => h.name.toLowerCase() === "subject")?.value || "No Subject";
      const sender = headers.find((h: any) => h.name.toLowerCase() === "from")?.value || "Unknown Sender";
      const sentDate = headers.find((h: any) => h.name.toLowerCase() === "date")?.value || new Date().toISOString();
      const snippet = detailData.snippet || "";
      emails.push({
        subject,
        sender,
        date: sentDate,
        snippet
      });
    }

    if (emails.length === 0) {
      return res.json({ extracted: [], source: "Gmail Live", message: "No recent Gmail messages found to extract." });
    }

    const ai = getAIInstance();
    if (!ai) {
      return res.status(500).json({
        error: "Server-side GEMINI_API_KEY is required for Gmail task extraction.",
        code: "gemini.missing_api_key",
        step: "gmail-extract"
      });
    }

    const todayStr = new Date().toISOString().split("T")[0];
    const prompt = `You are a privacy-preserving email task extractor. Analyze only the provided Gmail metadata/snippets and extract deadline-related commitments.
Today's Date: ${todayStr}

Recent Gmail metadata/snippets to analyze:
${JSON.stringify(emails, null, 2)}

Only extract emails about deadlines, bills, interviews, meetings, submission dates, or urgent commitments. Ignore newsletters, promotions, status updates, and vague messages.

For each relevant email, extract:
1. A clear concise "title" for the goal.
2. A calculated "deadline" (in YYYY-MM-DD format). If no year is specified, use ${new Date().getFullYear()}.
3. A concise "description" explaining the details and why it was flagged.
4. A "difficulty" ("low", "medium", "high").
5. A "type" ("deadline" | "bill" | "interview" | "meeting" | "submission" | "urgent").
6. An optional "cost" (numeric, if a bill or subscription payment is mentioned).
7. "sourceEmail" (the subject of the email analyzed). Never include full email body text.

Return exactly this JSON shape: { "extracted": [ ... ] }. Do not wrap in backticks or markdown formatting.`;

    try {
      const response = await generateGeminiContentWithRetry(ai, {
        model: getGeminiModel(),
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              extracted: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    deadline: { type: Type.STRING },
                    description: { type: Type.STRING },
                    difficulty: { type: Type.STRING, enum: ["low", "medium", "high"] },
                    type: { type: Type.STRING, enum: ["deadline", "bill", "interview", "meeting", "submission", "urgent"] },
                    cost: { type: Type.NUMBER },
                    sourceEmail: { type: Type.STRING }
                  },
                  required: ["title", "deadline", "description", "difficulty", "type", "sourceEmail"]
                }
              }
            },
            required: ["extracted"]
          }
        }
      });

      const parsed = JSON.parse(response.text.trim());
      const extracted = sanitizeExtractedGmailTasks(Array.isArray(parsed.extracted) ? parsed.extracted : []);
      const db = readDB();
      const ud = getUserData(db, resolvedUserId);
      const existingByKey = new Map((ud.gmailTasks || []).map((task: any) => [`${task.sourceEmail}|${task.title}|${task.deadline}`, task]));
      extracted.forEach((task) => existingByKey.set(`${task.sourceEmail}|${task.title}|${task.deadline}`, task));
      ud.gmailTasks = Array.from(existingByKey.values()).slice(-50);
      writeDB(db);
      return res.json({ extracted, source: "Gmail Live + Gemini", stored: extracted.length });
    } catch (apiError: any) {
      console.warn("Gemini Live Task Extract failed:", apiError?.message || apiError);
      return res.status(502).json({
        error: `Gemini Gmail extraction failed: ${apiError?.message || "model request failed"}`,
        code: "gemini.gmail_extract_failed",
        step: "gmail-extract"
      });
    }
  } catch (error: any) {
    console.error("General Gmail Task Extract Error:", error);
    const status = error?.status || 500;
    return res.status(status).json({
      error: error?.message || "Failed to analyze inbox",
      code: error?.code || "gmail.extract_failed",
      step: "gmail-extract"
    });
  }
});

app.get("/api/users/:uid/gmailTasks", (req, res) => {
  try {
    const { uid } = req.params;
    const db = readDB();
    const resolvedUid = resolveUid(uid);
    return verifyFirebaseRequestUser(req, resolvedUid)
      .then(() => {
        const ud = getUserData(db, resolvedUid);
        return res.json(ud.gmailTasks || []);
      })
      .catch((error: any) => {
        const status = error?.status || 500;
        return res.status(status).json({
          error: error?.message || String(error),
          code: error?.code || "gmail_tasks.fetch_failed",
          step: "get-gmail-tasks"
        });
      });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || String(error), step: "get-gmail-tasks" });
  }
});

// ==========================================
// GOOGLE CALENDAR SYNC PROXY
// ==========================================
const LOCAL_CALENDAR_PREVIEW_TOKEN = "local-preview-token-active-123";
const DEFAULT_CALENDAR_TIMEZONE = process.env.DEFAULT_CALENDAR_TIMEZONE || "Asia/Kolkata";

function getSimulatedCalendarEvents() {
  return [
    {
      id: "gcal-preview-1",
      title: "Hackathon Project Presentation & Pitch Q&A",
      description: "Secure submission, review dynamic layout styles, and confirm active API triggers with judges.",
      date: new Date(Date.now() + 86400000 * 3).toISOString().split("T")[0],
      start: new Date(Date.now() + 86400000 * 3).toISOString(),
      end: new Date(Date.now() + 86400000 * 3 + 60 * 60 * 1000).toISOString(),
      allDay: false,
      source: "simulated"
    },
    {
      id: "gcal-preview-2",
      title: "AWS Cloud Certification Exam (Proctored)",
      description: "Official slot booked. Complete review of VPC, IAM policies, and serverless architectures.",
      date: new Date(Date.now() + 86400000 * 6).toISOString().split("T")[0],
      start: new Date(Date.now() + 86400000 * 6).toISOString(),
      end: new Date(Date.now() + 86400000 * 6 + 2 * 60 * 60 * 1000).toISOString(),
      allDay: false,
      source: "simulated"
    },
    {
      id: "gcal-preview-3",
      title: "Deadline Guardian AI Brainstorm Session",
      description: "Review cognitive planning parameters and priority warning margins.",
      date: new Date(Date.now() + 86400000).toISOString().split("T")[0],
      start: new Date(Date.now() + 86400000).toISOString(),
      end: new Date(Date.now() + 86400000 + 90 * 60 * 1000).toISOString(),
      allDay: false,
      source: "simulated"
    }
  ];
}

async function readGoogleApiFailure(response: Response) {
  const payload = await response.json().catch(async () => {
    const text = await response.text().catch(() => "");
    return text ? { error: { message: text } } : {};
  });
  const message =
    payload?.error?.message ||
    payload?.error_description ||
    payload?.message ||
    `Google API returned HTTP ${response.status}`;
  return { payload, message };
}

function mapGoogleCalendarEvent(item: any) {
  const startRaw = item.start?.dateTime || item.start?.date || "";
  const endRaw = item.end?.dateTime || item.end?.date || "";
  const dateOnly = startRaw.split("T")[0];
  return {
    id: item.id || `gcal-${crypto.randomUUID()}`,
    title: item.summary || "Untitled Google Calendar event",
    description: item.description || "",
    date: dateOnly,
    start: startRaw,
    end: endRaw,
    allDay: Boolean(item.start?.date && !item.start?.dateTime),
    htmlLink: item.htmlLink,
    source: "google"
  };
}

function planItemToCalendarEvent(goal: any, item: any, index: number, source: "simulated" | "deadline-guardian") {
  const date = item.date || goal.deadline || toDateKey(new Date());
  const startHour = 9 + (index % 3) * 3;
  const durationHours = Math.max(0.25, Math.min(8, Number(item.durationHours) || 1));
  const endHour = Math.min(23, startHour + Math.ceil(durationHours));
  const start = `${date}T${String(startHour).padStart(2, "0")}:00:00`;
  const end = `${date}T${String(endHour).padStart(2, "0")}:00:00`;
  return {
    id: `${source}-plan-${goal.id || crypto.randomUUID()}-${index}`,
    title: `Deadline Guardian: ${item.task || goal.title}`,
    description: `Goal: ${goal.title}\nAI plan block generated by Deadline Guardian AI.`,
    date,
    start,
    end,
    allDay: false,
    source
  };
}

app.post("/api/calendar/sync", async (req, res) => {
  try {
    const { accessToken, userId } = req.body;
    if (!userId) {
      return res.status(400).json({ error: "User id is required for calendar sync.", step: "calendar-sync" });
    }

    const resolvedUserId = resolveUid(userId);
    await verifyFirebaseRequestUser(req, resolvedUserId);

    if (!accessToken) {
      return res.status(400).json({ error: "Google Calendar access token is required.", step: "calendar-sync" });
    }

    if (accessToken === LOCAL_CALENDAR_PREVIEW_TOKEN) {
      return res.json({ events: getSimulatedCalendarEvents(), preview: true, source: "local-preview" });
    }

    const timeMin = new Date();
    const timeMax = new Date(Date.now() + 30 * 86400000);
    const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
    url.searchParams.set("timeMin", timeMin.toISOString());
    url.searchParams.set("timeMax", timeMax.toISOString());
    url.searchParams.set("maxResults", "50");
    url.searchParams.set("singleEvents", "true");
    url.searchParams.set("orderBy", "startTime");

    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    if (!response.ok) {
      const failure = await readGoogleApiFailure(response);
      return res.status(response.status).json({
        error: `Google Calendar sync failed (${response.status}): ${failure.message}`,
        googleError: failure.payload,
        step: "calendar-sync"
      });
    }

    const calendarData = await response.json();
    const events = Array.isArray(calendarData.items)
      ? calendarData.items.filter((item: any) => item.summary || item.start).map(mapGoogleCalendarEvent)
      : [];

    return res.json({
      events,
      preview: false,
      source: "google",
      timeMin: timeMin.toISOString(),
      timeMax: timeMax.toISOString()
    });
  } catch (error: any) {
    console.error("Calendar Sync Error:", error);
    const status = error?.status || 500;
    return res.status(status).json({
      error: error?.message || "Failed to sync calendar events",
      code: error?.code || "calendar.sync_failed",
      step: "calendar-sync"
    });
  }
});

app.post("/api/calendar/create-plan-events", async (req, res) => {
  try {
    const { accessToken, userId, goal } = req.body;
    if (!userId) {
      return res.status(400).json({ error: "User id is required for calendar event creation.", step: "calendar-create-plan-events" });
    }
    if (!goal?.id || !Array.isArray(goal.dailyPlan)) {
      return res.status(400).json({ error: "A saved goal with a dailyPlan is required.", step: "calendar-create-plan-events" });
    }

    const resolvedUserId = resolveUid(userId);
    await verifyFirebaseRequestUser(req, resolvedUserId);

    if (!accessToken) {
      return res.status(400).json({ error: "Google Calendar access token is required.", step: "calendar-create-plan-events" });
    }

    const todayKey = toDateKey(new Date());
    const planItems = goal.dailyPlan
      .filter((item: any) => item?.date && item.date >= todayKey)
      .slice(0, 14);

    if (planItems.length === 0) {
      return res.status(400).json({ error: "This AI plan has no upcoming dailyPlan items to add to Calendar.", step: "calendar-create-plan-events" });
    }

    if (accessToken === LOCAL_CALENDAR_PREVIEW_TOKEN) {
      const events = planItems.map((item: any, index: number) => planItemToCalendarEvent(goal, item, index, "simulated"));
      return res.json({ events, preview: true, source: "local-preview" });
    }

    const createdEvents = [];
    for (const [index, item] of planItems.entries()) {
      const localEvent = planItemToCalendarEvent(goal, item, index, "deadline-guardian");
      const eventPayload = {
        summary: localEvent.title,
        description: `${localEvent.description}\n\nGoal summary: ${goal.goalSummary || ""}\nNext best action: ${goal.nextBestAction || ""}`,
        start: {
          dateTime: localEvent.start,
          timeZone: DEFAULT_CALENDAR_TIMEZONE
        },
        end: {
          dateTime: localEvent.end,
          timeZone: DEFAULT_CALENDAR_TIMEZONE
        },
        extendedProperties: {
          private: {
            deadlineGuardianGoalId: goal.id,
            deadlineGuardianSource: "ai-plan"
          }
        }
      };

      const response = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(eventPayload)
      });

      if (!response.ok) {
        const failure = await readGoogleApiFailure(response);
        return res.status(response.status).json({
          error: `Google Calendar event creation failed for "${item.task}" (${response.status}): ${failure.message}`,
          googleError: failure.payload,
          createdEvents,
          step: "calendar-create-plan-events"
        });
      }

      const created = await response.json();
      createdEvents.push(mapGoogleCalendarEvent(created));
    }

    return res.json({ events: createdEvents, preview: false, source: "google" });
  } catch (error: any) {
    console.error("Calendar Event Creation Error:", error);
    const status = error?.status || 500;
    return res.status(status).json({
      error: error?.message || "Failed to create calendar events",
      code: error?.code || "calendar.create_plan_events_failed",
      step: "calendar-create-plan-events"
    });
  }
});

// ==========================================
// VOICE ASSISTANT COMMAND PROCESSOR SERVICE
// ==========================================
app.post("/api/voice/command", async (req, res) => {
  try {
    const { userId, command, idToken, goalsSnapshot, billingSnapshot } = req.body;

    if (!command || typeof command !== "string") {
      return res.status(400).json({ error: "No command provided to processing engine." });
    }
    if (!userId) {
      return res.status(400).json({ error: "User id is required for voice commands." });
    }

    const resolved = resolveUid(userId);
    const db = readDB();
    const userData = getUserData(db, resolved);
    let goals = Array.isArray(goalsSnapshot) ? goalsSnapshot : [];

    if (idToken) {
      try {
        const firestoreGoals = await fetchFirestoreGoalsForUser(resolved, idToken);
        if (firestoreGoals && firestoreGoals.length > 0) {
          goals = firestoreGoals;
        }
      } catch (firestoreError: any) {
        console.warn("Firestore goals read for voice failed:", firestoreError?.message || firestoreError);
      }
    }

    if (!goals.length && !billingItemsOnlyCommand(command)) {
      goals = getUserGoalsAndSeedIfNeeded(userId);
    }

    goals = goals.map(recalculateGoalStats);
    const billingItems = Array.isArray(billingSnapshot) ? billingSnapshot : userData.billing || [];
    const rankedGoals = rankImportantGoals(goals);
    const todayStr = new Date().toISOString().split("T")[0];
    const ai = getAIInstance();

    if (!ai) {
      return res.status(500).json({
        error: "Server-side GEMINI_API_KEY is required for live voice assistant answers.",
        code: "gemini.missing_api_key",
        step: "voice-command",
        rankedGoals: rankedGoals.slice(0, 3)
      });
    }

    const prompt = `You are Deadline Guardian AI, a real productivity agent. Use only this authenticated user's data.
Today is ${todayStr}.

User command:
${command}

Ranked goal candidates computed by the backend using deadline, priority, risk, progress, and pending subtasks:
${JSON.stringify(rankedGoals.slice(0, 8), null, 2)}

All active goals from users/{uid}/goals:
${JSON.stringify(goals, null, 2)}

Billing items from users/{uid}/billing:
${JSON.stringify(billingItems, null, 2)}

Instructions:
- Answer from the user's actual goal data only. Do not invent goals or tasks.
- If asked for billing, payments, money, finance, or what is due, answer from Billing items first. If there are no billing items, say no billing items are recorded. If every bill is paid, say there are no upcoming unpaid bills.
- If asked "What is my most important task this week?", pick the top ranked goal and the best pending subtask. Explain briefly using deadline, priority, risk, progress, and pending subtasks.
- If asked for a daily briefing, summarize the most urgent goal, risk, today's focus, and any near billing item.
- If no goals exist and the question is not about billing, say that plainly and recommend creating a goal.
- Keep the response under 110 words, natural for voice playback, with no markdown.

Return strict JSON only:
{
  "response": "spoken answer",
  "topGoalId": "goal id or empty string",
  "nextBestAction": "one concrete action or empty string"
}`;

    try {
      const response = await generateGeminiContentWithRetry(ai, {
        model: getGeminiModel(),
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              response: { type: Type.STRING },
              topGoalId: { type: Type.STRING },
              nextBestAction: { type: Type.STRING }
            },
            required: ["response", "topGoalId", "nextBestAction"]
          }
        }
      });

      const parsed = JSON.parse((response.text || "{}").trim());
      return res.json({
        response: parsed.response,
        topGoalId: parsed.topGoalId,
        nextBestAction: parsed.nextBestAction,
        mode: "gemini",
        rankedGoals: rankedGoals.slice(0, 3)
      });
    } catch (apiError: any) {
      console.warn("Voice companion Gemini call failed:", apiError?.message || apiError);
      return res.status(502).json({
        error: `Gemini voice assistant failed: ${apiError?.message || "model request failed"}`,
        code: "gemini.voice_failed",
        step: "voice-command",
        rankedGoals: rankedGoals.slice(0, 3)
      });
    }
  } catch (error: any) {
    console.error("Voice command processor error:", error);
    return res.status(500).json({ error: error.message || "Failed to process voice command.", step: "voice-command" });
  }
});

app.use("/api", (req, res) => {
  return res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}`, step: "api-not-found" });
});

// Serve frontend assets
if (process.env.NODE_ENV !== "production" && !isServerlessFunction) {
  startViteWithExpressApp();
} else if (!isServerlessFunction) {
  const distPath = path.join(process.cwd(), "dist");
  app.use(express.static(distPath));
  app.get("*", (req, res) => {
    res.sendFile(path.join(distPath, "index.html"));
  });
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server is running on http://0.0.0.0:${PORT}`);
  });
}

async function startViteWithExpressApp() {
  const { createServer: createViteServer } = await import("vite");
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: "spa"
  });
  app.use(vite.middlewares);
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Development Server is running on http://localhost:${PORT}`);
  });
}

export { app };
