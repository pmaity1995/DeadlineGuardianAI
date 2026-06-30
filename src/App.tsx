import React, { useState, useEffect } from "react";
import Header from "./components/Header";
import AuthPage from "./components/AuthPage";
import Dashboard from "./components/Dashboard";
import CreateGoal from "./components/CreateGoal";
import GoalDetail from "./components/GoalDetail";
import Profile from "./components/Profile";
import { Goal, DashboardStats, MockNotification, UserProfile, BillingItem, CalendarEvent } from "./types";
import { formatGoogleOAuthError, GOOGLE_CALENDAR_SCOPES, GOOGLE_GMAIL_SCOPES, loadGisScript, requestGoogleToken } from "./googleAuth";
import { onAuthStateChanged, reload, signOut } from "firebase/auth";
import { firebaseAuth, isFirebaseConfigured } from "./firebase";
import { activateFirestoreProfile, getFirestoreProfile, saveFirestoreProfile } from "./firebaseProfile";
import { getFirestoreGoals, saveFirestoreGoal, saveFirestoreGoals } from "./firestoreGoals";
import { authFetch } from "./api";

type ActiveUser = { name: string; email: string; username?: string; photoURL?: string; uid?: string };

const GOOGLE_TOKEN_KEY = "dg_google_token";
const GOOGLE_TOKEN_EXPIRES_KEY = "dg_google_token_expires_at";
const GOOGLE_GRANTED_SCOPES_KEY = "dg_google_granted_scopes";
const GOOGLE_WORKSPACE_CONNECTED_KEY = "dg_workspace_connected";
const DASHBOARD_STATS_CACHE_PREFIX = "dg_dashboard_stats_";
const LOCAL_CALENDAR_PREVIEW_TOKEN = "local-preview-token-active-123";

const isLocalCalendarPreviewToken = (token: string | null) => token === LOCAL_CALENDAR_PREVIEW_TOKEN;

const readStoredGoogleTokenExpiry = () => {
  const raw = sessionStorage.getItem(GOOGLE_TOKEN_EXPIRES_KEY);
  const parsed = raw ? Number(raw) : 0;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

const readStoredGoogleScopes = () => {
  try {
    const raw = sessionStorage.getItem(GOOGLE_GRANTED_SCOPES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((scope) => typeof scope === "string") : [];
  } catch {
    sessionStorage.removeItem(GOOGLE_GRANTED_SCOPES_KEY);
    return [];
  }
};

const parseGrantedScopes = (tokenResponse: any, requestedScopes: string[], previousScopes: string[]) => {
  const responseScopes = typeof tokenResponse?.scope === "string"
    ? tokenResponse.scope.split(/\s+/).filter(Boolean)
    : [];
  const next = new Set([...previousScopes, ...responseScopes]);
  if (responseScopes.length === 0 && tokenResponse?.access_token) {
    requestedScopes.forEach((scope) => next.add(scope));
  }
  return Array.from(next);
};

const readCachedStats = (uid: string): DashboardStats | null => {
  try {
    const raw = sessionStorage.getItem(`${DASHBOARD_STATS_CACHE_PREFIX}${uid}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    sessionStorage.removeItem(`${DASHBOARD_STATS_CACHE_PREFIX}${uid}`);
    return null;
  }
};

const writeCachedStats = (uid: string, nextStats: DashboardStats) => {
  try {
    sessionStorage.setItem(`${DASHBOARD_STATS_CACHE_PREFIX}${uid}`, JSON.stringify(nextStats));
  } catch {
    // Session cache is best-effort only.
  }
};

export default function App() {
  const [user, setUser] = useState<ActiveUser | null>(null);
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [activeView, setActiveView] = useState<"login" | "dashboard" | "create" | "detail" | "profile">("login");
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);
  
  // App data state
  const [goals, setGoals] = useState<Goal[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [billing, setBilling] = useState<BillingItem[]>([]);
  
  // Google OAuth & Calendar states
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(() => {
    return sessionStorage.getItem(GOOGLE_TOKEN_KEY) || null;
  });
  const [googleTokenExpiresAt, setGoogleTokenExpiresAt] = useState<number | null>(() => {
    return readStoredGoogleTokenExpiry();
  });
  const [googleGrantedScopes, setGoogleGrantedScopes] = useState<string[]>(() => {
    return readStoredGoogleScopes();
  });
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isConnectingGmail, setIsConnectingGmail] = useState(false);
  const [calendarSyncError, setCalendarSyncError] = useState<string | null>(null);
  const [gmailConnectError, setGmailConnectError] = useState<string | null>(null);
  const [isWorkspaceConnected, setIsWorkspaceConnected] = useState(() => {
    return sessionStorage.getItem(GOOGLE_WORKSPACE_CONNECTED_KEY) === "true";
  });

  // Load Google Identity Services on app startup when a real OAuth client is configured.
  useEffect(() => {
    const clientId = (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID;
    const isMockMode = !clientId || clientId === "YOUR_GOOGLE_OAUTH_CLIENT_ID_HERE" || clientId.trim() === "";
    if (!isMockMode) {
      loadGisScript().then((success) => {
        console.log("Google Identity Services script initialized:", success);
      });
    }
  }, []);

  const [notifications, setNotifications] = useState<MockNotification[]>([]);

  const resetUserScopedState = () => {
    setGoals([]);
    setStats(null);
    setProfile(null);
    setBilling([]);
    setNotifications([]);
    setCalendarEvents([]);
    setCalendarSyncError(null);
    setGmailConnectError(null);
    setSelectedGoalId(null);
  };

  const clearDeadlineGuardianStorage = () => {
    [localStorage, sessionStorage].forEach((storage) => {
      Object.keys(storage)
        .filter((key) => key.startsWith("dg_"))
        .forEach((key) => storage.removeItem(key));
    });
  };

  const clearGoogleCalendarSession = (message?: string) => {
    sessionStorage.removeItem(GOOGLE_TOKEN_KEY);
    sessionStorage.removeItem(GOOGLE_TOKEN_EXPIRES_KEY);
    sessionStorage.removeItem(GOOGLE_GRANTED_SCOPES_KEY);
    sessionStorage.removeItem(GOOGLE_WORKSPACE_CONNECTED_KEY);
    setGoogleAccessToken(null);
    setGoogleTokenExpiresAt(null);
    setGoogleGrantedScopes([]);
    setIsWorkspaceConnected(false);
    setCalendarEvents([]);
    if (message) {
      setCalendarSyncError(message);
    }
  };

  const isStoredGoogleTokenExpired = (token: string | null = googleAccessToken, expiresAt: number | null = googleTokenExpiresAt) => {
    if (!token || isLocalCalendarPreviewToken(token)) return false;
    return !expiresAt || Date.now() >= expiresAt;
  };

  const hasGoogleScopes = (scopes: string[]) => {
    if (isStoredGoogleTokenExpired()) return false;
    return scopes.every((scope) => googleGrantedScopes.includes(scope));
  };

  const hasCalendarAccess = Boolean(googleAccessToken && (isLocalCalendarPreviewToken(googleAccessToken) || hasGoogleScopes(GOOGLE_CALENDAR_SCOPES)));
  const hasGmailAccess = Boolean(googleAccessToken && !isLocalCalendarPreviewToken(googleAccessToken) && hasGoogleScopes(GOOGLE_GMAIL_SCOPES));

  const saveGoogleSession = (token: string, tokenResponse: any, requestedScopes: string[]) => {
    const expiresInSeconds = Number(tokenResponse?.expires_in) || 3600;
    const expiresAt = Date.now() + Math.max(60, expiresInSeconds - 60) * 1000;
    const grantedScopes = parseGrantedScopes(tokenResponse, requestedScopes, googleGrantedScopes);

    setGoogleAccessToken(token);
    setGoogleTokenExpiresAt(expiresAt);
    setGoogleGrantedScopes(grantedScopes);
    sessionStorage.setItem(GOOGLE_TOKEN_KEY, token);
    sessionStorage.setItem(GOOGLE_TOKEN_EXPIRES_KEY, String(expiresAt));
    sessionStorage.setItem(GOOGLE_GRANTED_SCOPES_KEY, JSON.stringify(grantedScopes));

    return { expiresAt, grantedScopes };
  };

  const requestGoogleAccess = async (scopes: string[], purpose: "calendar" | "gmail") => {
    const clientId = (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID;
    const isMissingClient = !clientId || clientId === "YOUR_GOOGLE_OAUTH_CLIENT_ID_HERE" || clientId.trim() === "";
    if (isMissingClient) {
      throw new Error(`Google OAuth client ID is not configured for ${purpose}.`);
    }

    if (googleAccessToken && !isLocalCalendarPreviewToken(googleAccessToken) && !isStoredGoogleTokenExpired() && hasGoogleScopes(scopes)) {
      return googleAccessToken;
    }

    const loaded = await loadGisScript();
    if (!loaded) {
      throw new Error("Google Identity Services library did not load. Check network, browser extensions, or iframe restrictions.");
    }

    return new Promise<string>((resolve, reject) => {
      requestGoogleToken({
        clientId,
        scopes,
        prompt: "consent",
        onSuccess: (token, tokenResponse) => {
          const { grantedScopes } = saveGoogleSession(token, tokenResponse, scopes);
          const missingScopes = scopes.filter((scope) => !grantedScopes.includes(scope));
          if (missingScopes.length > 0) {
            reject(new Error(`Google consent did not include required ${purpose} scope.`));
            return;
          }
          resolve(token);
        },
        onError: (err) => {
          console.error(`Google ${purpose} OAuth error:`, err);
          reject(new Error(formatGoogleOAuthError(err)));
        }
      });
    });
  };

  const readCachedActiveUser = (uid: string): ActiveUser | null => {
    try {
      const raw = localStorage.getItem("dg_active_user");
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed?.uid === uid ? parsed : null;
    } catch {
      localStorage.removeItem("dg_active_user");
      return null;
    }
  };

  // Firebase Auth is the session source of truth. Local storage only caches display metadata after verification.
  useEffect(() => {
    if (!isFirebaseConfigured || !firebaseAuth) {
      localStorage.removeItem("dg_active_user");
      setAuthReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(firebaseAuth, async (firebaseUser) => {
      resetUserScopedState();

      if (!firebaseUser) {
        setUser(null);
        localStorage.removeItem("dg_active_user");
        setActiveView("login");
        setAuthReady(true);
        return;
      }

      await reload(firebaseUser).catch((error) => {
        console.error("Failed to reload Firebase user:", error);
      });

      if (!firebaseUser.emailVerified) {
        setUser(null);
        localStorage.removeItem("dg_active_user");
        setActiveView("login");
        setAuthReady(true);
        return;
      }

      const cached = readCachedActiveUser(firebaseUser.uid);
      const activationRes = await authFetch(`/api/users/${encodeURIComponent(firebaseUser.uid)}/profile/activate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: firebaseUser.email,
          name: cached?.name || firebaseUser.displayName || firebaseUser.email?.split("@")[0],
          username: cached?.username,
          photoURL: cached?.photoURL || firebaseUser.photoURL,
          emailVerified: firebaseUser.emailVerified
        })
      });
      const activationData = await activationRes.json().catch(() => ({}));

      if (!activationRes.ok || !activationData.success) {
        console.error("Operation failed:", {
          step: "auth-profile-activation",
          code: activationData.error || `HTTP_${activationRes.status}`,
          message: activationData.error || "Verified user profile activation failed.",
          stack: new Error().stack
        });
        setUser(null);
        localStorage.removeItem("dg_active_user");
        setActiveView("login");
        setAuthReady(true);
        return;
      }

      let firestoreProfile;
      try {
        firestoreProfile = await activateFirestoreProfile(firebaseUser, {
          email: activationData.user.email || firebaseUser.email,
          name: activationData.user.name || cached?.name,
          username: activationData.user.username || cached?.username,
          photoURL: activationData.user.photoURL || cached?.photoURL || firebaseUser.photoURL
        });
      } catch (error: any) {
        console.error("Operation failed:", {
          step: "firestore-profile-activation",
          code: error?.code || "firestore-profile-activation",
          message: error?.message || String(error),
          stack: error?.stack
        });
        setUser(null);
        localStorage.removeItem("dg_active_user");
        setActiveView("login");
        setAuthReady(true);
        return;
      }

      const verifiedUser = {
        uid: activationData.user.uid || firebaseUser.uid,
        email: firestoreProfile.email || activationData.user.email || firebaseUser.email || cached?.email || "",
        name: firestoreProfile.name || activationData.user.name || cached?.name || firebaseUser.displayName || firebaseUser.email?.split("@")[0] || "Verified User",
        username: firestoreProfile.username || activationData.user.username || cached?.username,
        photoURL: firestoreProfile.photoURL || activationData.user.photoURL || cached?.photoURL || firebaseUser.photoURL || undefined
      };

      setUser(verifiedUser);
      setProfile(firestoreProfile);
      localStorage.setItem("dg_active_user", JSON.stringify(verifiedUser));
      setActiveView((view) => (view === "login" ? "dashboard" : view));
      setAuthReady(true);
    });

    return unsubscribe;
  }, []);

  // Fetch goals, statistics, profile, and billing whenever user profile changes or on refresh demands
  useEffect(() => {
    if (user) {
      const uId = user.uid || user.email;
      const cachedStats = readCachedStats(uId);
      if (cachedStats) {
        setStats(cachedStats);
      }
      fetchDashboardContext();
      if (!profile || profile.email !== user.email) {
        fetchProfile();
      }
      fetchBilling();
      fetchNotifications();
    }
  }, [user?.email, user?.uid]);

  const fetchProfile = async () => {
    if (!user) return;
    try {
      const uId = user.uid || user.email;
      if (user.uid) {
        const firestoreProfile = await getFirestoreProfile(user.uid).catch((error) => {
          console.error("Failed to fetch Firestore profile", error);
          return null;
        });

        if (firestoreProfile) {
          setProfile(firestoreProfile);
          const hasNameChanged = firestoreProfile.name && firestoreProfile.name !== user.name;
          const hasPhotoChanged = firestoreProfile.photoURL && firestoreProfile.photoURL !== user.photoURL;
          if (hasNameChanged || hasPhotoChanged) {
            const updatedUser = {
              ...user,
              name: firestoreProfile.name || user.name,
              photoURL: firestoreProfile.photoURL || user.photoURL,
              username: firestoreProfile.username || user.username
            };
            setUser(updatedUser);
            localStorage.setItem("dg_active_user", JSON.stringify(updatedUser));
          }
          return;
        }
      }

      const res = await authFetch(`/api/users/${encodeURIComponent(uId)}/profile`);
      if (res.ok) {
        const data = await res.json();
        setProfile(data);
        if (user.uid) {
          await saveFirestoreProfile(user.uid, {
            ...data,
            uid: user.uid,
            username: user.username,
            email: user.email,
            emailVerified: true
          }).catch((error) => {
            console.error("Failed to backfill Firestore profile", error);
          });
        }
        
        // Sync active user session with fetched profile details if they actually changed to prevent infinite loops
        const hasNameChanged = data.name && data.name !== user.name;
        const hasPhotoChanged = data.photoURL && data.photoURL !== user.photoURL;
        if (hasNameChanged || hasPhotoChanged) {
          const updatedUser = {
            ...user,
            name: data.name || user.name,
            photoURL: data.photoURL || user.photoURL
          };
          setUser(updatedUser);
          localStorage.setItem("dg_active_user", JSON.stringify(updatedUser));
        }
      }
    } catch (err) {
      console.error("Failed to fetch user profile", err);
    }
  };

  const fetchBilling = async () => {
    if (!user) return;
    try {
      const uId = user.uid || user.email;
      const res = await authFetch(`/api/users/${encodeURIComponent(uId)}/billing`);
      if (res.ok) {
        const data = await res.json();
        setBilling(data);
      }
    } catch (err) {
      console.error("Failed to fetch billing records", err);
    }
  };

  const fetchNotifications = async () => {
    if (!user) return;
    try {
      const uId = user.uid || user.email;
      const res = await authFetch(`/api/users/${encodeURIComponent(uId)}/notifications`);
      if (res.ok) {
        const data = await res.json();
        setNotifications(data);
      }
    } catch (err) {
      console.error("Failed to fetch notifications", err);
    }
  };

  const fetchDashboardContext = async () => {
    if (!user) return;
    try {
      const uId = user.uid || user.email;
      let loadedFirestoreGoals: Goal[] | null = null;

      if (user.uid) {
        const firestoreGoals = await getFirestoreGoals(user.uid).catch((error) => {
          console.error("Failed to fetch Firestore goals", error);
          return null;
        });

        if (firestoreGoals && firestoreGoals.length > 0) {
          loadedFirestoreGoals = firestoreGoals;
          setGoals(firestoreGoals);
        }
      }
      
      const goalsRes = await authFetch(`/api/users/${encodeURIComponent(uId)}/goals`);
      if (goalsRes.ok) {
        const goalsData = await goalsRes.json();
        const shouldUseLocalGoals = !user.uid || !loadedFirestoreGoals || loadedFirestoreGoals.length === 0;
        if (shouldUseLocalGoals) {
          setGoals(goalsData);
        }
        if (user.uid && Array.isArray(goalsData) && goalsData.length > 0) {
          await saveFirestoreGoals(user.uid, goalsData).catch((error) => {
            console.error("Failed to backfill Firestore goals", error);
          });
        }
      } else {
        const errData = await goalsRes.json().catch(() => ({}));
        console.error("Operation failed:", {
          step: "goals-fetch",
          code: errData.code || "permission-denied",
          message: errData.error || "Failed to load user goals",
          stack: new Error().stack
        });
      }

      const statsRes = await authFetch(`/api/users/${encodeURIComponent(uId)}/dashboard/stats`);
      if (statsRes.ok) {
        const statsData = await statsRes.json();
        setStats(statsData);
        writeCachedStats(uId, statsData);
      }
    } catch (error: any) {
      console.error("Operation failed:", {
        step: "goals-fetch",
        code: error?.code || "FETCH_ERROR",
        message: error?.message || String(error),
        stack: error?.stack
      });
    }
  };

  const handleLogin = (newUser: ActiveUser) => {
    resetUserScopedState();
    setUser(newUser as any);
    localStorage.setItem("dg_active_user", JSON.stringify(newUser));
    setActiveView("dashboard");
  };

  const handleLogout = async () => {
    if (firebaseAuth) {
      await signOut(firebaseAuth).catch((error) => {
        console.error("Firebase sign-out failed:", error);
      });
    }
    resetUserScopedState();
    setUser(null);
    setIsSyncing(false);
    setGoogleAccessToken(null);
    setGoogleTokenExpiresAt(null);
    setGoogleGrantedScopes([]);
    setIsWorkspaceConnected(false);
    setCalendarSyncError(null);
    setGmailConnectError(null);

    clearDeadlineGuardianStorage();

    setActiveView("login");
  };

  const handleMarkNotificationRead = async (id: string) => {
    if (!user) return;
    try {
      const uId = user.uid || user.email;
      setNotifications(
        notifications.map((n) => (n.id === id ? { ...n, read: true } : n))
      );
      await authFetch(`/api/users/${encodeURIComponent(uId)}/notifications/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ read: true })
      });
    } catch (err) {
      console.error("Failed to mark notification read:", err);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!user) return;
    try {
      const uId = user.uid || user.email;
      setNotifications(notifications.map((n) => ({ ...n, read: true })));
      const unread = notifications.filter(n => !n.read);
      await Promise.all(unread.map(n => 
        authFetch(`/api/users/${encodeURIComponent(uId)}/notifications/${n.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ read: true })
        })
      ));
    } catch (err) {
      console.error("Failed to mark all notifications read:", err);
    }
  };

  const handleClearNotifications = async () => {
    if (!user) return;
    try {
      const uId = user.uid || user.email;
      setNotifications([]);
      await Promise.all(notifications.map(n => 
        authFetch(`/api/users/${encodeURIComponent(uId)}/notifications/${n.id}`, {
          method: "DELETE"
        })
      ));
    } catch (err) {
      console.error("Failed to clear notifications:", err);
    }
  };

  const handleLoadDemoData = async () => {
    if (!user) return;
    try {
      const uId = user.uid || user.email;
      const res = await authFetch(`/api/users/${encodeURIComponent(uId)}/load-demo-data`, {
        method: "POST"
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (user.uid && Array.isArray(data.goals)) {
          await saveFirestoreGoals(user.uid, data.goals).catch((error) => {
            console.error("Failed to sync demo goals to Firestore", error);
          });
        }
        await fetchDashboardContext();
        await fetchBilling();
        await fetchNotifications();
      }
    } catch (err) {
      console.error("Failed to load demo data:", err);
    }
  };

  const handleGoalCreated = async (newGoal?: Goal) => {
    if (user?.uid && newGoal?.id) {
      await saveFirestoreGoal(user.uid, newGoal).catch((error) => {
        console.error("Failed to save goal to Firestore", error);
      });
    }
    await fetchDashboardContext();
    await fetchNotifications();
    if (newGoal?.id) {
      setSelectedGoalId(newGoal.id);
      setActiveView("detail");
    } else {
      setActiveView("dashboard");
    }
  };

  const handleSelectGoal = (id: string) => {
    setSelectedGoalId(id);
    setActiveView("detail");
  };

  const handleCalendarEventsCreated = (newEvents: CalendarEvent[]) => {
    if (!Array.isArray(newEvents) || newEvents.length === 0) return;
    setCalendarEvents((previous) => {
      const byId = new Map<string, CalendarEvent>(previous.map((event) => [event.id, event]));
      newEvents.forEach((event) => byId.set(event.id, event));
      return Array.from(byId.values()).sort((a, b) => {
        const aTime = new Date(a.start || a.date).getTime();
        const bTime = new Date(b.start || b.date).getTime();
        return aTime - bTime;
      });
    });
  };

  const fetchCalendarEvents = async (token: string, expiresAt: number | null = googleTokenExpiresAt) => {
    try {
      const userId = user?.uid || user?.email;
      if (!userId) return;
      if (isStoredGoogleTokenExpired(token, expiresAt)) {
        clearGoogleCalendarSession("Google Calendar session expired. Reconnect Google Calendar to sync live events.");
        return;
      }
      const res = await authFetch("/api/calendar/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessToken: token, userId })
      });
      if (res.ok) {
        const data = await res.json();
        setCalendarEvents(data.events || []);
        setCalendarSyncError(null);
      } else {
        const data = await res.json().catch(() => ({}));
        if ((res.status === 401 || res.status === 403) && !isLocalCalendarPreviewToken(token)) {
          clearGoogleCalendarSession(data.error || "Google Calendar authorization expired. Reconnect Google Calendar.");
        }
        console.error("Calendar sync API error:", data);
        throw new Error(data.error || `calendar.sync failed with HTTP ${res.status}`);
      }
    } catch (err) {
      console.error("Failed to fetch calendar events:", err);
      setCalendarSyncError("Google Calendar could not sync. You can keep using Local Calendar Preview.");
    }
  };

  // Auto fetch calendar events when token/connected state is restored
  useEffect(() => {
    if (isWorkspaceConnected && googleAccessToken && hasCalendarAccess) {
      fetchCalendarEvents(googleAccessToken, googleTokenExpiresAt);
    }
  }, [isWorkspaceConnected, googleAccessToken, googleTokenExpiresAt, user?.uid, user?.email, googleGrantedScopes.join(" ")]);

  const handleSyncGoogleCalendar = async (forcePreviewMode?: boolean) => {
    setIsSyncing(true);
    setCalendarSyncError(null);
    
    // Check for VITE_GOOGLE_CLIENT_ID
    const clientId = (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID;
    const isMockMode = forcePreviewMode || !clientId || clientId === "YOUR_GOOGLE_OAUTH_CLIENT_ID_HERE" || clientId.trim() === "";

    const connectLocalPreview = async (reason?: string) => {
      setIsWorkspaceConnected(true);
      sessionStorage.setItem(GOOGLE_WORKSPACE_CONNECTED_KEY, "true");
      setGoogleAccessToken(LOCAL_CALENDAR_PREVIEW_TOKEN);
      setGoogleTokenExpiresAt(null);
      setGoogleGrantedScopes([]);
      sessionStorage.setItem(GOOGLE_TOKEN_KEY, LOCAL_CALENDAR_PREVIEW_TOKEN);
      sessionStorage.removeItem(GOOGLE_TOKEN_EXPIRES_KEY);
      sessionStorage.removeItem(GOOGLE_GRANTED_SCOPES_KEY);

      await fetchCalendarEvents(LOCAL_CALENDAR_PREVIEW_TOKEN, null);
      setIsSyncing(false);

      if (reason) {
        console.warn("Google Calendar OAuth fallback reason:", reason);
        setCalendarSyncError("Google Calendar could not connect. Local Calendar Preview is active.");
      }

      const newNotif: MockNotification = {
        id: `notif-${Date.now()}`,
        type: reason ? "warning" : "calendar",
        message: reason
          ? "Google Calendar could not connect, so Local Calendar Preview is active."
          : "Calendar preview connected with generated local demo events.",
        timestamp: "Just now",
        read: false
      };
      setNotifications((prev) => [newNotif, ...prev]);
    };

    if (isMockMode) {
      window.setTimeout(() => {
        connectLocalPreview();
      }, 400);
    } else {
      try {
        const token = await requestGoogleAccess(GOOGLE_CALENDAR_SCOPES, "calendar");
        setIsWorkspaceConnected(true);
        sessionStorage.setItem(GOOGLE_WORKSPACE_CONNECTED_KEY, "true");
        setCalendarSyncError(null);
        await fetchCalendarEvents(token, readStoredGoogleTokenExpiry());
        const newNotif: MockNotification = {
          id: `notif-${Date.now()}`,
          type: "calendar",
          message: "Google Calendar connected and upcoming events synchronized.",
          timestamp: "Just now",
          read: false
        };
        setNotifications((prev) => [newNotif, ...prev]);
      } catch (err) {
        console.error("Google Calendar Sync OAuth error:", err);
        await connectLocalPreview(err instanceof Error ? err.message : String(err));
      } finally {
        setIsSyncing(false);
      }
    }
  };

  const handleConnectGmail = async () => {
    setIsConnectingGmail(true);
    setGmailConnectError(null);
    try {
      const token = await requestGoogleAccess(GOOGLE_GMAIL_SCOPES, "gmail");
      setGmailConnectError(null);
      return token;
    } catch (err) {
      console.error("Google Gmail OAuth error:", err);
      setGmailConnectError("Connect Gmail to extract deadline-related tasks.");
      return null;
    } finally {
      setIsConnectingGmail(false);
    }
  };


  // Keep display metadata synchronized with profile state
  const activeUser = user 
    ? { 
        name: profile?.name || user.name, 
        email: user.email, 
        photoURL: profile?.photoURL || user.photoURL 
      } 
    : null;
  const activeUserId = user?.uid || user?.email || "";

  return (
    <div className="min-h-screen bg-[#0A0A0B] text-white flex flex-col justify-between">
      <div>
        <Header
          user={activeUser}
          onLogout={handleLogout}
          productivityScore={stats?.overallProductivityScore || 0}
          notifications={notifications}
          onMarkNotificationRead={handleMarkNotificationRead}
          onClearNotifications={handleClearNotifications}
          onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
          onNavigate={(view: any) => {
            if (view === "dashboard" || view === "profile") {
              setActiveView(view);
            }
          }}
        />

        <main className="relative">
          {!authReady && (
            <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center bg-[#0A0A0B] text-sm text-white/50">
              Checking secure session...
            </div>
          )}

          {authReady && activeView === "login" && (
            <AuthPage onLoginSuccess={handleLogin} />
          )}

          {authReady && activeView === "dashboard" && user && (
            <Dashboard
              goals={goals}
              stats={stats}
              onSelectGoal={handleSelectGoal}
              onCreateGoal={() => setActiveView("create")}
              notifications={notifications}
              profile={profile}
              billing={billing}
              userId={activeUserId}
              onSyncGoogleCalendar={handleSyncGoogleCalendar}
              isSyncing={isSyncing}
              isWorkspaceConnected={isWorkspaceConnected}
              syncError={calendarSyncError}
              hasGmailAccess={hasGmailAccess}
              isConnectingGmail={isConnectingGmail}
              gmailConnectError={gmailConnectError}
              onConnectGmail={handleConnectGmail}
              onGoalCreated={handleGoalCreated}
              onRefreshBilling={fetchBilling}
              googleAccessToken={googleAccessToken}
              calendarEvents={calendarEvents}
              onLoadDemoData={handleLoadDemoData}
            />
          )}

          {authReady && activeView === "create" && user && (
            <CreateGoal
              onBack={() => setActiveView("dashboard")}
              onGoalCreated={handleGoalCreated}
              userId={activeUserId}
              calendarEvents={calendarEvents}
            />
          )}

          {authReady && activeView === "detail" && user && selectedGoalId && (
            <GoalDetail
              goalId={selectedGoalId}
              userId={activeUserId}
              onBack={() => setActiveView("dashboard")}
              onRefresh={fetchDashboardContext}
              googleAccessToken={googleAccessToken}
              isWorkspaceConnected={hasCalendarAccess}
              calendarEvents={calendarEvents}
              onCalendarEventsCreated={handleCalendarEventsCreated}
              onReconnectCalendar={() => handleSyncGoogleCalendar(false)}
            />
          )}

          {authReady && activeView === "profile" && user && (
            <Profile
              userId={activeUserId}
              email={user.email}
              onBack={() => setActiveView("dashboard")}
              onProfileUpdated={(updated) => {
                setProfile(updated);
                // Also update user session
                if (user) {
                  const updatedUser = { ...user, name: updated.name, photoURL: updated.photoURL };
                  setUser(updatedUser);
                  localStorage.setItem("dg_active_user", JSON.stringify(updatedUser));
                }
              }}
            />
          )}
        </main>
      </div>

      {/* Decorative clean footer */}
      <footer className="mt-20 border-t border-white/5 bg-[#0F0F11] py-8 text-center text-white/30 font-mono text-[9px] uppercase tracking-wider">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <p>&copy; 2026 DEADLINE GUARDIAN AI. COGNITIVE PROTECTION ENGINE</p>
          <p className="mt-1 text-[8.5px] text-emerald-500/60 font-mono">System fully operational &bull; Secure user-scoped local state</p>
        </div>
      </footer>
    </div>
  );
}
