import type { User as FirebaseUser } from "firebase/auth";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { firestoreDb, firebaseStorage } from "./firebase";
import type { UserProfile } from "./types";

export interface FirestoreUserProfile extends UserProfile {
  uid: string;
  username?: string;
  emailVerified?: boolean;
}

interface ProfileSeed {
  name?: string;
  username?: string;
  email?: string | null;
  photoURL?: string | null;
}

function requireFirestore() {
  if (!firestoreDb) {
    throw new Error("Firebase Firestore is not configured.");
  }
  return firestoreDb;
}

function requireStorage() {
  if (!firebaseStorage) {
    throw new Error("Firebase Storage is not configured.");
  }
  return firebaseStorage;
}

function normalizeProfile(uid: string, data: any): FirestoreUserProfile {
  return {
    uid,
    username: data.username,
    emailVerified: Boolean(data.emailVerified),
    email: data.email || "",
    name: data.name || data.email || "Verified User",
    photoURL: data.photoURL || "",
    jobTitle: data.jobTitle || "Software Developer",
    careerGoal: data.careerGoal || "Become an expert in AI-augmented engineering",
    timezone: data.timezone || "Asia/Kolkata",
    preferredWorkingHours: data.preferredWorkingHours || "09:00 - 17:00",
    skills: Array.isArray(data.skills) ? data.skills : [],
    productivityHistory: Array.isArray(data.productivityHistory) ? data.productivityHistory : []
  };
}

export async function getFirestoreProfile(uid: string): Promise<FirestoreUserProfile | null> {
  const db = requireFirestore();
  const snap = await getDoc(doc(db, "users", uid));
  if (!snap.exists()) return null;
  return normalizeProfile(uid, snap.data());
}

export async function saveFirestoreProfile(
  uid: string,
  profile: Partial<FirestoreUserProfile>,
  merge = true
): Promise<FirestoreUserProfile> {
  const db = requireFirestore();
  const payload = {
    ...profile,
    uid,
    updatedAt: serverTimestamp()
  };

  await setDoc(doc(db, "users", uid), payload, { merge });
  return normalizeProfile(uid, payload);
}

export async function activateFirestoreProfile(
  user: FirebaseUser,
  seed: ProfileSeed = {}
): Promise<FirestoreUserProfile> {
  const db = requireFirestore();
  const refDoc = doc(db, "users", user.uid);
  const snap = await getDoc(refDoc);
  const existing = snap.exists() ? snap.data() : {};
  const email = user.email || seed.email || existing.email || "";

  const payload = {
    uid: user.uid,
    email,
    username: seed.username || existing.username,
    name: seed.name || existing.name || user.displayName || email.split("@")[0] || "Verified User",
    photoURL: seed.photoURL || existing.photoURL || user.photoURL || "",
    jobTitle: existing.jobTitle || "Software Developer",
    careerGoal: existing.careerGoal || "Become an expert in AI-augmented engineering",
    timezone: existing.timezone || "Asia/Kolkata",
    preferredWorkingHours: existing.preferredWorkingHours || "09:00 - 17:00",
    skills: Array.isArray(existing.skills) ? existing.skills : [],
    productivityHistory: Array.isArray(existing.productivityHistory) ? existing.productivityHistory : [],
    emailVerified: user.emailVerified,
    createdAt: existing.createdAt || serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  await setDoc(refDoc, payload, { merge: true });
  return normalizeProfile(user.uid, payload);
}

export async function uploadProfileImage(uid: string, file: File): Promise<string> {
  const storage = requireStorage();
  const extension = file.name.split(".").pop()?.toLowerCase() || "jpg";
  const imageRef = ref(storage, `users/${uid}/profile/avatar-${Date.now()}.${extension}`);
  await uploadBytes(imageRef, file, { contentType: file.type });
  return getDownloadURL(imageRef);
}
