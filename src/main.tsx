import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Handle cross-origin script errors and unhandled rejections from external widgets gracefully.
if (typeof window !== "undefined") {
  const originalOnError = window.onerror;
  window.onerror = function (message, source, lineno, colno, error) {
    const msgString = String(message || "");
    if (
      msgString === "Script error." ||
      msgString.includes("gsi/client") ||
      (source && source.includes("gsi/client")) ||
      (error && (error.message || "").includes("gsi/client"))
    ) {
      console.warn("Muted cross-origin Script error safely:", msgString, source);
      return true; // Prevents the firing of the default event handler and bubbling up
    }
    if (originalOnError) {
      return originalOnError.apply(this, arguments as any);
    }
    return false;
  };

  window.addEventListener("error", (event) => {
    // Standard cross-origin script error details are masked as "Script error." by browsers
    const msg = String(event.message || "");
    const file = String(event.filename || "");
    if (msg === "Script error." || msg.includes("gsi/client") || file.includes("gsi/client") || file.includes("google")) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      console.warn("Handled cross-origin script or iframe resource error safely.");
    }
  }, true);

  window.addEventListener("unhandledrejection", (event) => {
    const message = event.reason?.message || "";
    if (message.includes("Script error") || message.includes("gsi/client") || message.includes("google")) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      console.warn("Handled unhandled promise rejection from cross-origin client library safely.");
    }
  }, true);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
