import React, { useState, useEffect } from "react";
import { User, Shield, Briefcase, Target, Globe, Clock, Upload, ArrowLeft, Save, Sparkles, Award } from "lucide-react";
import { UserProfile } from "../types";
import InitialsAvatar from "./InitialsAvatar";
import { getFirestoreProfile, saveFirestoreProfile, uploadProfileImage } from "../firebaseProfile";
import { authFetch } from "../api";

interface ProfileProps {
  userId: string;
  email: string;
  onBack: () => void;
  onProfileUpdated: (updated: UserProfile) => void;
}

export default function Profile({ userId, email, onBack, onProfileUpdated }: ProfileProps) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Form Fields
  const [name, setName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [careerGoal, setCareerGoal] = useState("");
  const [timezone, setTimezone] = useState("America/Los_Angeles");
  const [preferredWorkingHours, setPreferredWorkingHours] = useState("09:00 - 17:00");
  const [photoURL, setPhotoURL] = useState("");
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [saveStage, setSaveStage] = useState<string | null>(null);

  useEffect(() => {
    fetchProfile();
  }, [userId]);

  const fetchProfile = async () => {
    try {
      setLoading(true);
      const firestoreProfile = await getFirestoreProfile(userId).catch((error) => {
        console.error("Failed to load Firestore profile", error);
        return null;
      });

      if (firestoreProfile) {
        setProfile(firestoreProfile);
        setName(firestoreProfile.name || "");
        setJobTitle(firestoreProfile.jobTitle || "");
        setCareerGoal(firestoreProfile.careerGoal || "");
        setTimezone(firestoreProfile.timezone || "Asia/Kolkata");
        setPreferredWorkingHours(firestoreProfile.preferredWorkingHours || "09:00 - 17:00");
        setPhotoURL(firestoreProfile.photoURL || "");
        return;
      }

      const res = await fetch(`/api/users/${encodeURIComponent(userId)}/profile`);
      if (res.ok) {
        const data: UserProfile = await res.json();
        setProfile(data);
        setName(data.name || "");
        setJobTitle(data.jobTitle || "");
        setCareerGoal(data.careerGoal || "");
        setTimezone(data.timezone || "America/Los_Angeles");
        setPreferredWorkingHours(data.preferredWorkingHours || "09:00 - 17:00");
        setPhotoURL(data.photoURL || "");
        await saveFirestoreProfile(userId, { ...data, uid: userId, email, emailVerified: true }).catch((error) => {
          console.error("Failed to backfill Firestore profile", error);
        });
      }
    } catch (err) {
      console.error("Failed to load profile", err);
    } finally {
      setLoading(false);
    }
  };

  const processFile = (file: File) => {
    const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      setMessage({ type: "error", text: "Unsupported format. Please upload a valid JPG, JPEG, PNG, or WEBP image." });
      return;
    }

    if (file.size > 1024 * 1024) {
      setMessage({ type: "error", text: "Photo upload larger than 1 MB is rejected. Please compress or select a smaller image." });
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setSelectedImageFile(file);
      setPhotoURL(reader.result as string);
      setMessage({ type: "success", text: "Image preview processed successfully. Click 'Synchronize Profile' to upload it to Firebase Storage." });
    };
    reader.readAsDataURL(file);
  };

  const optimizeProfileImage = async (file: File): Promise<File> => {
    if (!file.type.startsWith("image/")) return file;

    try {
      const bitmap = await createImageBitmap(file);
      const maxSide = 512;
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) return file;
      context.drawImage(bitmap, 0, 0, width, height);
      bitmap.close?.();

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, "image/jpeg", 0.82);
      });
      if (!blob || blob.size >= file.size) return file;

      return new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "profile"}-optimized.jpg`, {
        type: "image/jpeg",
        lastModified: Date.now()
      });
    } catch (error) {
      console.warn("Profile image optimization skipped", error);
      return file;
    }
  };

  const postProfileMirror = async (updatedData: UserProfile) => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 6000);
    try {
      const res = await authFetch(`/api/users/${encodeURIComponent(userId)}/profile`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updatedData),
        signal: controller.signal
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `profile.mirror_sync failed with HTTP ${res.status}`);
      }
      await res.json().catch(() => null);
    } finally {
      window.clearTimeout(timeout);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const translateError = (error: any): string => {
    const code = String(error?.code || error?.message || "").toLowerCase();
    if (
      code.includes("auth/api-key-not-valid") ||
      code.includes("api_key_invalid") ||
      code.includes("api-key-not-valid") ||
      code.includes("api key not valid")
    ) {
      return "Firebase rejected the configured Web API key. Copy a fresh Web app config from Firebase Console, update VITE_FIREBASE_API_KEY in .env, then restart npm run dev.";
    }
    if (code.includes("auth/email-already-in-use") || code.includes("already registered") || code.includes("already-in-use")) {
      return "Email already registered.";
    }
    if (code.includes("auth/invalid-email") || code.includes("invalid-email")) {
      return "Invalid email address.";
    }
    if (code.includes("auth/weak-password") || code.includes("weak-password")) {
      return "Password is too weak.";
    }
    if (code.includes("permission-denied") || code.includes("permission_denied") || code.includes("forbidden") || code.includes("blocked")) {
      return "Firestore rules blocked this action.";
    }
    if (code.includes("not-found") || code.includes("not_found")) {
      return "User profile document not found.";
    }
    if (code.includes("unavailable") || code.includes("service-unavailable")) {
      return "Firebase service unavailable.";
    }
    if (code.includes("storage/unauthorized") || code.includes("storage/unauthenticated")) {
      return "Firebase Storage rules blocked this upload.";
    }
    return error?.message || error?.error || "An unexpected error occurred.";
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setSaveStage(null);
    try {
      let persistedPhotoURL = photoURL;
      if (selectedImageFile) {
        setSaveStage("Optimizing image...");
        const optimizedImage = await optimizeProfileImage(selectedImageFile);
        setSaveStage("Uploading image to Firebase Storage...");
        persistedPhotoURL = await uploadProfileImage(userId, optimizedImage);
        setPhotoURL(persistedPhotoURL);
      }

      const updatedData: UserProfile = {
        email,
        name,
        photoURL: persistedPhotoURL,
        jobTitle,
        careerGoal,
        timezone,
        preferredWorkingHours,
        skills: profile?.skills || [],
        productivityHistory: profile?.productivityHistory || []
      };

      setSaveStage("Saving profile to Firestore...");
      const firestoreProfile = await saveFirestoreProfile(userId, {
        ...updatedData,
        uid: userId,
        emailVerified: true
      });

      setSelectedImageFile(null);
      setProfile(firestoreProfile);
      onProfileUpdated(firestoreProfile);

      void postProfileMirror(updatedData).catch((error) => {
        console.warn("Profile local mirror sync skipped:", error);
      });

      setMessage({ type: "success", text: "Guardian Profile saved to Firestore and Firebase Storage." });
    } catch (err: any) {
      console.error("Operation failed:", {
        step: "profile-save",
        code: err?.code || "network-error",
        message: err?.message || String(err),
        stack: err?.stack
      });
      setMessage({ type: "error", text: translateError(err) });
    } finally {
      setSaving(false);
      setSaveStage(null);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent mx-auto"></div>
          <p className="mt-4 font-mono text-xs text-white/40 uppercase tracking-widest">Consulting secure core archives...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header Back Button */}
      <div className="mb-6 flex items-center justify-between">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 font-mono text-[10px] text-white/50 hover:text-white uppercase tracking-wider border border-white/5 bg-[#0F0F11] px-3 py-1.5 rounded transition-all cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Cockpit
        </button>
        <span className="font-mono text-[9px] text-emerald-500 bg-emerald-950/40 border border-emerald-900/30 px-2 py-0.5 rounded uppercase tracking-widest">
          Guardian Profile Console
        </span>
      </div>

      <div className="grid gap-6 md:grid-cols-12">
        {/* Profile Details Card */}
        <div className="md:col-span-8 rounded border border-white/10 bg-[#0F0F11] p-6 sm:p-8">
          <h2 className="font-sans text-base font-bold text-white uppercase tracking-wide mb-6 flex items-center gap-2 border-b border-white/5 pb-3">
            <Shield className="h-4.5 w-4.5 text-emerald-400" />
            Identity and Preferences
          </h2>

          {message && (
            <div className={`mb-6 rounded border p-4 text-xs font-sans flex items-center justify-between ${
              message.type === "success" 
                ? "bg-emerald-950/10 border-emerald-500/20 text-emerald-400" 
                : "bg-rose-950/10 border-rose-500/20 text-rose-400"
            }`}>
              <span>{message.text}</span>
              <button onClick={() => setMessage(null)} className="font-mono text-[9px] uppercase hover:underline opacity-60">Dismiss</button>
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block font-mono text-[10px] text-white/40 uppercase tracking-wider mb-2">Display Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded border border-white/10 bg-black/40 py-2 px-3 font-sans text-xs text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-mono text-[10px] text-white/40 uppercase tracking-wider mb-2">Professional Job Title</label>
                <div className="relative">
                  <Briefcase className="absolute left-3 top-2.5 h-3.5 w-3.5 text-white/30" />
                  <input
                    type="text"
                    placeholder="e.g. Lead React Developer"
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    className="w-full rounded border border-white/10 bg-black/40 py-2 pl-9 pr-3 font-sans text-xs text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block font-mono text-[10px] text-white/40 uppercase tracking-wider mb-2">Career & Skill Objectives</label>
              <div className="relative">
                <Target className="absolute left-3 top-2.5 h-3.5 w-3.5 text-white/30" />
                <input
                  type="text"
                  placeholder="e.g. Master Cloud System Architecture and Kubernetes pipelines"
                  value={careerGoal}
                  onChange={(e) => setCareerGoal(e.target.value)}
                  className="w-full rounded border border-white/10 bg-black/40 py-2 pl-9 pr-3 font-sans text-xs text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block font-mono text-[10px] text-white/40 uppercase tracking-wider mb-2">Time Zone</label>
                <div className="relative">
                  <Globe className="absolute left-3 top-2.5 h-3.5 w-3.5 text-white/30" />
                  <select
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="w-full rounded border border-white/10 bg-black/40 py-2 pl-9 pr-3 font-sans text-xs text-white focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="America/Los_Angeles">GMT-7 (Pacific Time)</option>
                    <option value="America/New_York">GMT-4 (Eastern Time)</option>
                    <option value="Europe/London">GMT+1 (London Time)</option>
                    <option value="Asia/Kolkata">GMT+5.30 (India Time)</option>
                    <option value="Asia/Singapore">GMT+8 (Singapore Time)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-mono text-[10px] text-white/40 uppercase tracking-wider mb-2">Preferred Peak Working Hours</label>
                <div className="relative">
                  <Clock className="absolute left-3 top-2.5 h-3.5 w-3.5 text-white/30" />
                  <input
                    type="text"
                    value={preferredWorkingHours}
                    onChange={(e) => setPreferredWorkingHours(e.target.value)}
                    className="w-full rounded border border-white/10 bg-black/40 py-2 pl-9 pr-3 font-sans text-xs text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-white/5 pt-5 flex items-center justify-end">
              <button
                type="submit"
                disabled={saving}
                className="flex items-center gap-2 rounded bg-emerald-500 hover:bg-emerald-400 font-bold text-xs text-black py-2.5 px-4 cursor-pointer transition-all disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {saving ? saveStage || "Saving Changes..." : "Synchronize Profile"}
              </button>
            </div>
          </form>
        </div>

        {/* Left column sidebar for Avatar upload & stats */}
        <div className="md:col-span-4 space-y-6">
          {/* Avatar Card */}
          <div className="rounded border border-white/10 bg-[#0F0F11] p-6 text-center">
            <span className="font-mono text-[9px] uppercase tracking-wider text-white/40">Secure Identity Photo</span>
            
            <div 
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`mx-auto my-5 relative group w-24 h-24 rounded-full overflow-hidden border-2 flex items-center justify-center bg-black/40 transition-all duration-200 ${
                isDragging 
                  ? "border-emerald-500 scale-105 shadow-[0_0_15px_rgba(16,185,129,0.4)]" 
                  : "border-white/10"
              }`}
            >
              {photoURL ? (
                <img src={photoURL} alt={name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <InitialsAvatar name={name || "User"} size="xl" className="w-full h-full border-0 rounded-full" />
              )}
              <label className="absolute inset-0 bg-black/70 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 cursor-pointer transition-opacity duration-200">
                <Upload className="h-5 w-5 text-emerald-400 mb-1" />
                <span className="font-mono text-[8px] text-white/80 uppercase">Change Photo</span>
                <input type="file" accept="image/png, image/jpeg, image/jpg, image/webp" onChange={handleImageUpload} className="hidden" />
              </label>
            </div>

            <p className="font-sans text-sm font-bold text-white">{name || "Awaiting Setup..."}</p>
            <p className="font-mono text-[9px] text-emerald-450 text-emerald-400 uppercase mt-0.5 tracking-wider">{jobTitle || "Active Member"}</p>
            <p className="font-mono text-[8px] text-white/30 uppercase mt-3">{email}</p>

            <p className="mt-4 font-mono text-[8px] text-white/40 bg-white/2 border border-white/5 p-2 rounded leading-relaxed uppercase">
              Drag or upload profile images up to <span className="text-emerald-400 font-bold">1 MB</span>. Saved to Firebase Storage under your UID.
            </p>
          </div>

          {/* Productivity Stats */}
          <div className="rounded border border-white/10 bg-[#0F0F11] p-5">
            <h3 className="font-sans text-xs font-bold text-white mb-4 uppercase tracking-wider flex items-center gap-1.5 border-b border-white/5 pb-2">
              <Award className="h-4 w-4 text-emerald-400" />
              Intelligence Stats
            </h3>
            
            <div className="space-y-4">
              <div>
                <div className="flex justify-between font-mono text-[9px] uppercase mb-1">
                  <span className="text-white/50">Core Target Execution</span>
                  <span className="text-emerald-450 text-emerald-400">88%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded bg-white/10">
                  <div className="h-full bg-emerald-500" style={{ width: "88%" }}></div>
                </div>
              </div>

              <div>
                <div className="flex justify-between font-mono text-[9px] uppercase mb-1">
                  <span className="text-white/50">Habit Schedule Stability</span>
                  <span className="text-emerald-400">92%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded bg-white/10">
                  <div className="h-full bg-emerald-500" style={{ width: "92%" }}></div>
                </div>
              </div>

              <div className="pt-2 border-t border-white/5 grid grid-cols-2 gap-2 text-center">
                <div className="bg-white/2 rounded p-2 border border-white/5">
                  <span className="block font-mono text-xs font-bold text-emerald-400">0.95</span>
                  <span className="font-mono text-[8px] text-white/40 uppercase">AI Confidence</span>
                </div>
                <div className="bg-white/2 rounded p-2 border border-white/5">
                  <span className="block font-mono text-xs font-bold text-white">4 Active</span>
                  <span className="font-mono text-[8px] text-white/40 uppercase">Goal Nodes</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
