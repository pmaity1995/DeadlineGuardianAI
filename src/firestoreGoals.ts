import { collection, doc, getDocs, serverTimestamp, setDoc } from "firebase/firestore";
import { firestoreDb } from "./firebase";
import type { Goal } from "./types";

function requireFirestore() {
  if (!firestoreDb) {
    throw new Error("Firebase Firestore is not configured.");
  }
  return firestoreDb;
}

export async function getFirestoreGoals(uid: string): Promise<Goal[]> {
  const db = requireFirestore();
  const snapshot = await getDocs(collection(db, "users", uid, "goals"));
  return snapshot.docs
    .map((goalDoc) => goalDoc.data() as Goal)
    .sort((a, b) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime());
}

export async function saveFirestoreGoal(uid: string, goal: Goal): Promise<void> {
  const db = requireFirestore();
  await setDoc(
    doc(db, "users", uid, "goals", goal.id),
    {
      ...goal,
      userId: uid,
      updatedAt: goal.updatedAt || new Date().toISOString(),
      syncedAt: serverTimestamp()
    },
    { merge: true }
  );
}

export async function saveFirestoreGoals(uid: string, goals: Goal[]): Promise<void> {
  await Promise.all(goals.map((goal) => saveFirestoreGoal(uid, goal)));
}
