// Client-side Google Identity Services (GIS) wrapper
// Handles OAuth 2.0 Token Flow for Google Calendar and Gmail APIs

let tokenClient: any = null;
let gisLoaded = false;

// Load the Google Identity Services script dynamically
export function loadGisScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (gisLoaded || (window as any).google?.accounts?.oauth2) {
      gisLoaded = true;
      resolve(true);
      return;
    }

    const existingScript = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existingScript) {
      // Script is already added, wait for it to initialize
      let attempts = 0;
      const maxAttempts = 30; // 3 seconds maximum wait
      const interval = setInterval(() => {
        if ((window as any).google?.accounts?.oauth2) {
          clearInterval(interval);
          gisLoaded = true;
          resolve(true);
        } else {
          attempts++;
          if (attempts >= maxAttempts) {
            clearInterval(interval);
            console.warn("Google Identity Services script did not load within 3 seconds. Local preview mode will be used.");
            resolve(false);
          }
        }
      }, 100);
      return;
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => {
      gisLoaded = true;
      resolve(true);
    };
    script.onerror = () => {
      console.warn("Failed to load Google Identity Services script. Local preview mode will be used.");
      resolve(false);
    };
    document.head.appendChild(script);
  });
}

interface RequestTokenParams {
  clientId: string;
  scopes: string[];
  onSuccess: (accessToken: string, tokenResponse: any) => void;
  onError?: (err: any) => void;
  prompt?: "" | "none" | "consent" | "select_account";
}

export const GOOGLE_CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.readonly"
];

export const GOOGLE_GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly"
];

export const GOOGLE_WORKSPACE_SCOPES = [
  ...GOOGLE_CALENDAR_SCOPES,
  ...GOOGLE_GMAIL_SCOPES
];

export function formatGoogleOAuthError(err: any): string {
  if (!err) return "Unknown Google OAuth error.";
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;

  const fields = [
    err.error,
    err.type,
    err.message,
    err.error_description,
    err.details,
    err.status
  ].filter(Boolean);

  if (fields.length) return fields.join(" - ");

  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

// Request Google OAuth Access Token using the GIS Token Client.
export function requestGoogleToken({ clientId, scopes, onSuccess, onError, prompt = "consent" }: RequestTokenParams) {
  try {
    if (!(window as any).google?.accounts?.oauth2) {
      console.error("Google accounts OAuth2 library not loaded");
      if (onError) onError(new Error("Google library not loaded yet"));
      return;
    }

    tokenClient = (window as any).google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: scopes.join(" "),
      include_granted_scopes: true,
      callback: (tokenResponse: any) => {
        if (tokenResponse.error) {
          console.error("OAuth error response:", tokenResponse);
          if (onError) onError(tokenResponse);
          return;
        }
        if (tokenResponse.access_token) {
          onSuccess(tokenResponse.access_token, tokenResponse);
        } else {
          if (onError) onError(new Error("No access token received"));
        }
      },
      error_callback: (error: any) => {
        console.error("OAuth popup/client error:", error);
        if (onError) onError(error);
      }
    });

    tokenClient.requestAccessToken({ prompt });
  } catch (error) {
    console.error("Error initializing Google Token Client:", error);
    if (onError) onError(error);
  }
}
