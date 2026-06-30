import fs from "node:fs";
import path from "node:path";

const envPath = path.join(process.cwd(), ".env");

function readEnv(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing .env file at ${filePath}`);
  }

  return Object.fromEntries(
    fs
      .readFileSync(filePath, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"))
      .map((line) => {
        const separator = line.indexOf("=");
        if (separator === -1) return [line, ""];
        const key = line.slice(0, separator).trim();
        const value = line.slice(separator + 1).trim().replace(/^["']|["']$/g, "");
        return [key, value];
      })
  );
}

function mask(value) {
  if (!value || value.length < 12) return "<missing>";
  return `${value.slice(0, 8)}...${value.slice(-6)}`;
}

const env = readEnv(envPath);
const required = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_STORAGE_BUCKET",
  "VITE_FIREBASE_MESSAGING_SENDER_ID",
  "VITE_FIREBASE_APP_ID"
];

const missing = required.filter((key) => !env[key] || env[key].startsWith("YOUR_"));
if (missing.length) {
  console.error(`Firebase config is incomplete. Missing or placeholder values: ${missing.join(", ")}`);
  process.exit(1);
}

console.log(`Checking Firebase Web API key ${mask(env.VITE_FIREBASE_API_KEY)} for project ${env.VITE_FIREBASE_PROJECT_ID}...`);

const endpoint = `https://identitytoolkit.googleapis.com/v1/projects?key=${encodeURIComponent(env.VITE_FIREBASE_API_KEY)}`;
const response = await fetch(endpoint);
const body = await response.json().catch(() => ({}));

if (!response.ok) {
  const details = body?.error?.details || [];
  const errorInfo = details.find((detail) => detail?.["@type"]?.includes("google.rpc.ErrorInfo"));
  const reason = errorInfo?.reason || body?.error?.status || "UNKNOWN_FIREBASE_CONFIG_ERROR";
  const service = errorInfo?.metadata?.service || "identitytoolkit.googleapis.com";
  const message = body?.error?.message || `HTTP ${response.status}`;

  console.error("Firebase config check failed.");
  console.error(`Function: Identity Toolkit projects lookup`);
  console.error(`Service: ${service}`);
  console.error(`Reason: ${reason}`);
  console.error(`Message: ${message}`);
  console.error("Fix: copy a fresh Web app config from Firebase Console > Project settings > General, then restart npm run dev.");
  process.exit(1);
}

console.log("Firebase config check passed. The Web API key is accepted by Firebase Auth.");
