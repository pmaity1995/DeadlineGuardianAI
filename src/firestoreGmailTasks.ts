import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { firestoreDb } from "./firebase";

export interface ExtractedGmailTaskSummary {
  title: string;
  deadline: string;
  description: string;
  difficulty: "low" | "medium" | "high";
  type: "deadline" | "bill" | "interview" | "meeting" | "submission" | "urgent";
  cost?: number;
  sourceEmail: string;
}

const normalizeIdPart = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "gmail-task";

export async function saveFirestoreGmailTasks(uid: string, tasks: ExtractedGmailTaskSummary[]) {
  if (!firestoreDb || !uid || tasks.length === 0) return;

  await Promise.all(
    tasks.map((task, index) => {
      const taskId = `${normalizeIdPart(task.deadline)}-${normalizeIdPart(task.title)}-${index}`;
      const payload = {
        title: task.title,
        deadline: task.deadline,
        description: task.description,
        difficulty: task.difficulty,
        type: task.type,
        cost: typeof task.cost === "number" ? task.cost : null,
        sourceEmail: task.sourceEmail,
        extractedAt: serverTimestamp()
      };
      return setDoc(doc(firestoreDb, "users", uid, "gmailTasks", taskId), payload, { merge: true });
    })
  );
}
