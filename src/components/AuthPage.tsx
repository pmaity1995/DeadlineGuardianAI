import React, { useState } from "react";
import {
  AlertTriangle,
  AtSign,
  Check,
  Eye,
  EyeOff,
  LogOut,
  MailCheck,
  RefreshCw,
  Shield,
  UserCheck,
  X
} from "lucide-react";
import {
  createUserWithEmailAndPassword,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User as FirebaseUser
} from "firebase/auth";
import { firebaseAuth, isFirebaseConfigured } from "../firebase";
import { activateFirestoreProfile } from "../firebaseProfile";
import { authFetch } from "../api";

interface ActiveUser {
  name: string;
  email: string;
  username?: string;
  photoURL?: string;
  uid?: string;
}

interface AuthPageProps {
  onLoginSuccess: (user: ActiveUser) => void;
}

interface PendingSignup {
  uid: string;
  name: string;
  username: string;
  email: string;
}

const PENDING_SIGNUP_KEY = "dg_pending_email_verification";

function storePendingSignup(pending: PendingSignup) {
  sessionStorage.setItem(PENDING_SIGNUP_KEY, JSON.stringify(pending));
}

function readPendingSignup(uid?: string): PendingSignup | null {
  try {
    const raw = sessionStorage.getItem(PENDING_SIGNUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingSignup;
    if (uid && parsed.uid !== uid) return null;
    return parsed;
  } catch {
    sessionStorage.removeItem(PENDING_SIGNUP_KEY);
    return null;
  }
}

function clearPendingSignup() {
  sessionStorage.removeItem(PENDING_SIGNUP_KEY);
}

export default function AuthPage({ onLoginSuccess }: AuthPageProps) {
  const [activeTab, setActiveTab] = useState<"login" | "signup">("login");
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [pendingVerificationUser, setPendingVerificationUser] = useState<FirebaseUser | null>(firebaseAuth?.currentUser || null);

  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const hasMinLength = password.length >= 8;
  const hasNumber = /\d/.test(password);
  const hasSpecialChar = /[!@#$%^&*(),.?":{}|<>]/.test(password);
  const passwordsMatch = password === confirmPassword && password !== "";
  const isPasswordValid = hasMinLength && hasNumber && hasSpecialChar;
  const normalizedUsername = username.toLowerCase().trim();
  const isUsernameValid = /^[a-z0-9][a-z0-9_-]{2,23}$/.test(normalizedUsername);
  const verificationUser = pendingVerificationUser || firebaseAuth?.currentUser || null;
  const isWaitingForVerification = Boolean(verificationUser && !verificationUser.emailVerified);

  const handleTabChange = (tab: "login" | "signup") => {
    setActiveTab(tab);
    setErrorMessage(null);
    setSuccessMessage(null);
    setPassword("");
    setConfirmPassword("");
  };

  const translateError = (error: any): string => {
    const code = String(error?.code || error?.message || error?.error || "").toLowerCase();
    if (
      code.includes("auth/api-key-not-valid") ||
      code.includes("api_key_invalid") ||
      code.includes("api-key-not-valid") ||
      code.includes("api key not valid")
    ) {
      return "Firebase Auth rejected the configured Web API key during createUserWithEmailAndPassword. Copy a fresh Web app config from Firebase Console > Project settings > General, update VITE_FIREBASE_API_KEY in .env, then restart npm run dev.";
    }
    if (code.includes("auth/email-already-in-use") || code.includes("already registered") || code.includes("already-in-use")) {
      return "This email is already registered. Please log in.";
    }
    if (code.includes("username") && (code.includes("taken") || code.includes("already"))) {
      return "This username is already taken. Please choose another.";
    }
    if (code.includes("auth/invalid-email") || code.includes("invalid-email")) {
      return "Invalid email address.";
    }
    if (code.includes("auth/weak-password") || code.includes("weak-password")) {
      return "Password is too weak.";
    }
    if (code.includes("auth/invalid-credential") || code.includes("auth/wrong-password") || code.includes("auth/user-not-found")) {
      return "Incorrect email or password.";
    }
    if (code.includes("auth/too-many-requests")) {
      return "Too many attempts. Please wait a moment and try again.";
    }
    if (code.includes("auth/operation-not-allowed")) {
      return "Firebase email/password sign-in is not enabled for this project.";
    }
    if (code.includes("permission-denied") || code.includes("permission_denied") || code.includes("forbidden") || code.includes("blocked")) {
      return "Firestore rules blocked this action.";
    }
    return error?.message || error?.error || "An unexpected error occurred.";
  };

  const checkAvailability = async () => {
    const res = await fetch("/api/auth/check-availability", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, username: normalizedUsername })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || `auth.check-availability failed with HTTP ${res.status}`);
    }
  };

  const activateVerifiedProfile = async (firebaseUser: FirebaseUser, pending?: PendingSignup | null) => {
    await reload(firebaseUser);
    if (!firebaseUser.emailVerified) {
      throw new Error("Email verification is required before dashboard access.");
    }

    const profileSeed = pending || readPendingSignup(firebaseUser.uid);
    const res = await authFetch(`/api/users/${encodeURIComponent(firebaseUser.uid)}/profile/activate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: firebaseUser.email,
        name: profileSeed?.name || firebaseUser.displayName || firebaseUser.email?.split("@")[0],
        username: profileSeed?.username,
        photoURL: firebaseUser.photoURL,
        emailVerified: firebaseUser.emailVerified
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || `auth.activate-profile failed with HTTP ${res.status}`);
    }

    const firestoreProfile = await activateFirestoreProfile(firebaseUser, {
      email: firebaseUser.email,
      name: data.user?.name || profileSeed?.name,
      username: data.user?.username || profileSeed?.username,
      photoURL: data.user?.photoURL || firebaseUser.photoURL
    });

    clearPendingSignup();
    onLoginSuccess({
      ...data.user,
      name: firestoreProfile.name || data.user.name,
      username: firestoreProfile.username || data.user.username,
      photoURL: firestoreProfile.photoURL || data.user.photoURL
    });
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFirebaseConfigured || !firebaseAuth) {
      setErrorMessage("Firebase Authentication is not configured. Add your VITE_FIREBASE_* values to .env.");
      return;
    }
    if (!name.trim()) {
      setErrorMessage("Full name is required.");
      return;
    }
    if (!isUsernameValid) {
      setErrorMessage("Username must be 3-24 characters and use only letters, numbers, underscores, or hyphens.");
      return;
    }
    if (!email.trim() || !email.includes("@")) {
      setErrorMessage("Please enter a valid email address.");
      return;
    }
    if (!isPasswordValid) {
      setErrorMessage("Please ensure your password meets all complexity requirements.");
      return;
    }
    if (!passwordsMatch) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      await checkAvailability();
      const credential = await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password);
      await updateProfile(credential.user, { displayName: name.trim() });

      const pending = {
        uid: credential.user.uid,
        name: name.trim(),
        username: normalizedUsername,
        email: credential.user.email || email.trim().toLowerCase()
      };
      storePendingSignup(pending);
      await sendEmailVerification(credential.user);

      setPendingVerificationUser(credential.user);
      setSuccessMessage("Verification email sent. Please check your inbox.");
      setPassword("");
      setConfirmPassword("");
    } catch (err: any) {
      console.error("Operation failed:", {
        step: "firebase-signup",
        code: err?.code || "signup_error",
        message: err?.message || String(err),
        stack: err?.stack
      });
      setErrorMessage(translateError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFirebaseConfigured || !firebaseAuth) {
      setErrorMessage("Firebase Authentication is not configured. Add your VITE_FIREBASE_* values to .env.");
      return;
    }
    if (!email.trim() || !password) {
      setErrorMessage("Please provide both email and password.");
      return;
    }

    setLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const credential = await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
      await reload(credential.user);

      if (!credential.user.emailVerified) {
        setPendingVerificationUser(credential.user);
        setSuccessMessage("Please verify your email before opening the dashboard.");
        setPassword("");
        return;
      }

      setSuccessMessage("Authentication verified. Redirecting to cockpit...");
      await activateVerifiedProfile(credential.user);
    } catch (err: any) {
      console.error("Operation failed:", {
        step: "firebase-login",
        code: err?.code || "auth_error",
        message: err?.message || String(err),
        stack: err?.stack
      });
      setErrorMessage(translateError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleVerificationCheck = async () => {
    if (!firebaseAuth || !verificationUser) return;
    setLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      await activateVerifiedProfile(verificationUser);
    } catch (err: any) {
      console.error("Operation failed:", {
        step: "firebase-email-verification-check",
        code: err?.code || "email_not_verified",
        message: err?.message || String(err),
        stack: err?.stack
      });
      setErrorMessage(translateError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!verificationUser) return;
    setLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      await sendEmailVerification(verificationUser);
      setSuccessMessage("Verification email sent. Please check your inbox.");
    } catch (err: any) {
      console.error("Operation failed:", {
        step: "firebase-resend-verification",
        code: err?.code || "verification_email_failed",
        message: err?.message || String(err),
        stack: err?.stack
      });
      setErrorMessage(translateError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleUseDifferentAccount = async () => {
    setLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      if (firebaseAuth) {
        await signOut(firebaseAuth);
      }
      clearPendingSignup();
      setPendingVerificationUser(null);
      setActiveTab("login");
      setPassword("");
      setConfirmPassword("");
    } catch (err: any) {
      setErrorMessage(translateError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-[calc(100vh-4rem)] items-center justify-center overflow-hidden bg-[#0A0A0B] px-4 py-12 sm:px-6 lg:px-8">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute left-1/2 top-1/4 h-[550px] w-[550px] -translate-x-1/2 rounded-full bg-emerald-500/5 blur-[110px]" />
      </div>

      <div className="relative w-full max-w-md rounded-xl border border-white/10 bg-[#0F0F11] p-8 shadow-2xl backdrop-blur-md">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded bg-emerald-500 text-black shadow-sm">
            <Shield className="h-5 w-5" />
          </div>
          <h2 className="font-sans text-xl font-bold tracking-tight text-white uppercase">
            DEADLINE GUARDIAN <span className="text-emerald-500">AI</span>
          </h2>
          <p className="mt-2 font-serif text-xs italic text-white/60">
            Verified productivity workspace with isolated user data.
          </p>
        </div>

        {!isWaitingForVerification && (
          <div className="mb-6 flex border-b border-white/5">
            <button
              type="button"
              onClick={() => handleTabChange("login")}
              className={`flex-1 cursor-pointer border-b-2 pb-3 font-mono text-xs font-medium uppercase tracking-wider transition-all ${
                activeTab === "login"
                  ? "border-emerald-500 text-emerald-400 font-bold"
                  : "border-transparent text-white/40 hover:text-white"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => handleTabChange("signup")}
              className={`flex-1 cursor-pointer border-b-2 pb-3 font-mono text-xs font-medium uppercase tracking-wider transition-all ${
                activeTab === "signup"
                  ? "border-emerald-500 text-emerald-400 font-bold"
                  : "border-transparent text-white/40 hover:text-white"
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        {!isFirebaseConfigured && (
          <div className="mb-5 flex items-start gap-2.5 rounded border border-amber-500/20 bg-amber-950/10 p-3.5 text-xs text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>Add Firebase web app credentials to `.env` and enable Email/Password sign-in before using authentication.</span>
          </div>
        )}

        {errorMessage && (
          <div className="mb-5 flex items-start gap-2.5 rounded border border-rose-500/20 bg-rose-950/10 p-3.5 text-xs text-rose-400">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="mb-5 flex items-start gap-2.5 rounded border border-emerald-500/20 bg-emerald-950/10 p-3.5 text-xs text-emerald-400">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span className="flex-1">{successMessage}</span>
          </div>
        )}

        {isWaitingForVerification ? (
          <div className="space-y-5">
            <div className="rounded-lg border border-white/5 bg-white/[0.02] p-4">
              <span className="mb-1 block font-mono text-[9px] uppercase tracking-wider text-white/40">Email awaiting verification</span>
              <p className="font-sans text-sm font-medium text-white">{verificationUser?.email}</p>
              <p className="mt-2 text-xs leading-relaxed text-white/55">
                Open the Firebase verification email, click the link, then return here to unlock your dashboard.
              </p>
            </div>

            <button
              type="button"
              onClick={handleVerificationCheck}
              disabled={loading}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded bg-emerald-500 px-4 py-3 text-sm font-semibold text-black transition-all hover:bg-emerald-400 active:scale-[0.99] disabled:opacity-40"
            >
              {loading ? (
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-black border-t-transparent" />
              ) : (
                <>
                  <UserCheck className="h-4 w-4" />
                  I have verified my email
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleResendVerification}
              disabled={loading}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded border border-white/10 bg-white/[0.03] px-4 py-3 text-sm font-semibold text-white transition-all hover:bg-white/[0.06] disabled:opacity-40"
            >
              <RefreshCw className="h-4 w-4" />
              Resend verification email
            </button>

            <button
              type="button"
              onClick={handleUseDifferentAccount}
              disabled={loading}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded px-4 py-2 text-xs font-medium text-white/45 transition hover:text-white disabled:opacity-40"
            >
              <LogOut className="h-3.5 w-3.5" />
              Use a different account
            </button>
          </div>
        ) : activeTab === "signup" ? (
          <form onSubmit={handleSignupSubmit} className="space-y-5">
            <div>
              <label htmlFor="signup-name" className="mb-2 block font-mono text-[10px] uppercase tracking-wider text-white/40">
                Full Name
              </label>
              <input
                id="signup-name"
                type="text"
                placeholder="Pathikrit Maity"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded border border-white/10 bg-black/40 px-3 py-2.5 font-sans text-xs text-white focus:border-emerald-500 focus:outline-none"
                required
                disabled={loading}
                autoComplete="name"
              />
            </div>

            <div>
              <label htmlFor="signup-username" className="mb-2 block font-mono text-[10px] uppercase tracking-wider text-white/40">
                Username
              </label>
              <div className="relative">
                <AtSign className="absolute left-3 top-2.5 h-3.5 w-3.5 text-white/30" />
                <input
                  id="signup-username"
                  type="text"
                  placeholder="pathikrit"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ""))}
                  className="w-full rounded border border-white/10 bg-black/40 py-2.5 pl-9 pr-3 font-sans text-xs text-white focus:border-emerald-500 focus:outline-none"
                  required
                  disabled={loading}
                  autoComplete="username"
                />
              </div>
              <p className={`mt-1.5 font-sans text-[10px] ${username && !isUsernameValid ? "text-rose-400" : "text-white/35"}`}>
                3-24 characters. Letters, numbers, underscores, or hyphens.
              </p>
            </div>

            <div>
              <label htmlFor="signup-email" className="mb-2 block font-mono text-[10px] uppercase tracking-wider text-white/40">
                Email Address
              </label>
              <input
                id="signup-email"
                type="email"
                placeholder="member@guardian.org"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded border border-white/10 bg-black/40 px-3 py-2.5 font-sans text-xs text-white focus:border-emerald-500 focus:outline-none"
                required
                disabled={loading}
                autoComplete="email"
              />
            </div>

            <div>
              <label htmlFor="signup-password" className="mb-2 block font-mono text-[10px] uppercase tracking-wider text-white/40">
                Password
              </label>
              <div className="relative">
                <input
                  id="signup-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="********"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded border border-white/10 bg-black/40 py-2.5 pl-3 pr-10 font-sans text-xs text-white focus:border-emerald-500 focus:outline-none"
                  required
                  disabled={loading}
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-2.5 cursor-pointer text-white/40 hover:text-white"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div className="mt-2.5 space-y-1 rounded border border-white/[0.02] bg-black/20 p-2">
                <p className="mb-1.5 font-mono text-[8px] uppercase tracking-widest text-white/30">Strength Requirements</p>
                <div className="grid grid-cols-2 gap-1 text-[9px] font-sans">
                  <span className={`flex items-center gap-1 ${hasMinLength ? "text-emerald-400 font-medium" : "text-white/30"}`}>
                    {hasMinLength ? <Check className="h-3 w-3" /> : <X className="h-3 w-3 text-white/20" />}
                    At least 8 characters
                  </span>
                  <span className={`flex items-center gap-1 ${hasNumber ? "text-emerald-400 font-medium" : "text-white/30"}`}>
                    {hasNumber ? <Check className="h-3 w-3" /> : <X className="h-3 w-3 text-white/20" />}
                    Includes 1 number
                  </span>
                  <span className={`flex items-center gap-1 ${hasSpecialChar ? "text-emerald-400 font-medium" : "text-white/30"}`}>
                    {hasSpecialChar ? <Check className="h-3 w-3" /> : <X className="h-3 w-3 text-white/20" />}
                    Includes 1 symbol
                  </span>
                  <span className={`flex items-center gap-1 ${passwordsMatch ? "text-emerald-400 font-medium" : "text-white/30"}`}>
                    {passwordsMatch ? <Check className="h-3 w-3" /> : <X className="h-3 w-3 text-white/20" />}
                    Passwords match
                  </span>
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="signup-confirm-password" className="mb-2 block font-mono text-[10px] uppercase tracking-wider text-white/40">
                Confirm Password
              </label>
              <input
                id="signup-confirm-password"
                type={showPassword ? "text" : "password"}
                placeholder="********"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded border border-white/10 bg-black/40 px-3 py-2.5 font-sans text-xs text-white focus:border-emerald-500 focus:outline-none"
                required
                disabled={loading}
                autoComplete="new-password"
              />
            </div>

            <button
              type="submit"
              disabled={loading || !isFirebaseConfigured || !isUsernameValid || !isPasswordValid || !passwordsMatch}
              className="mt-2 flex w-full cursor-pointer items-center justify-center gap-2 rounded bg-emerald-500 px-4 py-3 text-sm font-semibold text-black transition-all hover:bg-emerald-400 active:scale-[0.99] disabled:opacity-30 disabled:hover:bg-emerald-500"
            >
              {loading ? (
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-black border-t-transparent" />
              ) : (
                <>
                  <MailCheck className="h-4 w-4" />
                  Create account
                </>
              )}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLoginSubmit} className="space-y-5">
            <div>
              <label htmlFor="login-email" className="mb-2 block font-mono text-[10px] uppercase tracking-wider text-white/40">
                Email Address
              </label>
              <input
                id="login-email"
                type="email"
                placeholder="member@guardian.org"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded border border-white/10 bg-black/40 px-3 py-2.5 font-sans text-xs text-white focus:border-emerald-500 focus:outline-none"
                required
                disabled={loading}
                autoComplete="email"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="mb-2 block font-mono text-[10px] uppercase tracking-wider text-white/40">
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="********"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded border border-white/10 bg-black/40 py-2.5 pl-3 pr-10 font-sans text-xs text-white focus:border-emerald-500 focus:outline-none"
                  required
                  disabled={loading}
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-2.5 cursor-pointer text-white/40 hover:text-white"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || !isFirebaseConfigured}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded bg-emerald-500 px-4 py-3 text-sm font-semibold text-black transition-all hover:bg-emerald-400 active:scale-[0.99] disabled:opacity-30 disabled:hover:bg-emerald-500"
            >
              {loading ? (
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-black border-t-transparent" />
              ) : (
                "Access secure cockpit"
              )}
            </button>
          </form>
        )}

        <p className="mt-6 text-center font-mono text-[8px] uppercase tracking-wider text-white/20">
          FIREBASE VERIFIED CORE - USER DATA ISOLATED
        </p>
      </div>
    </div>
  );
}
