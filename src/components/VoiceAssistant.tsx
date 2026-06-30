import React, { useState, useEffect, useRef } from "react";
import { Mic, MicOff, Volume2, VolumeX, Terminal, ShieldAlert, Play, Square, Sparkles, Loader2, Keyboard, HelpCircle } from "lucide-react";
import { Goal, BillingItem } from "../types";
import { firebaseAuth } from "../firebase";
import { getFirestoreGoals } from "../firestoreGoals";
import { authFetch } from "../api";

interface VoiceAssistantProps {
  goals: Goal[];
  billing: BillingItem[];
  userId: string;
  onSpeakText?: (text: string) => void;
}

export default function VoiceAssistant({ goals, billing, userId }: VoiceAssistantProps) {
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [speechText, setSpeechText] = useState("");
  const [manualCommand, setManualCommand] = useState("");
  const [permissionState, setPermissionState] = useState<"prompt" | "requesting" | "granted" | "denied" | "unsupported">("prompt");
  const [responseLog, setResponseLog] = useState<string[]>([
    "Guardian Voice Terminal initialized. Click Mic to speak, type below, or run Briefing."
  ]);
  
  const recognitionRef = useRef<any>(null);

  // Initialize SpeechRecognition support
  useEffect(() => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    
    if (!SpeechRecognition) {
      setPermissionState("unsupported");
      console.warn("Speech recognition is not supported in this browser.");
      return;
    }

    // Attempt to query existing permission state if browser supports it
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: "microphone" as any })
        .then((permissionStatus) => {
          if (permissionStatus.state === "granted") {
            setPermissionState("granted");
          } else if (permissionStatus.state === "denied") {
            setPermissionState("denied");
          } else {
            setPermissionState("prompt");
          }

          permissionStatus.onchange = () => {
            if (permissionStatus.state === "granted") {
              setPermissionState("granted");
            } else if (permissionStatus.state === "denied") {
              setPermissionState("denied");
            } else {
              setPermissionState("prompt");
            }
          };
        })
        .catch((err) => {
          console.log("Failed to query permissions API:", err);
        });
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = "en-US";

    recognition.onstart = () => {
      setIsListening(true);
      setSpeechText("Listening for active instruction...");
    };

    recognition.onresult = (event: any) => {
      const text = event.results[0][0].transcript;
      setSpeechText(`"${text}"`);
      processVoiceCommand(text);
    };

    recognition.onerror = (event: any) => {
      console.error("Speech Recognition Error", event.error);
      setIsListening(false);
      if (event.error === "not-allowed") {
        setPermissionState("denied");
        setSpeechText("Microphone permission blocked or denied. Type instructions below instead.");
      } else {
        setSpeechText(`Speech error (${event.error}). Tap mic to retry.`);
      }
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = recognition;

    return () => {
      if (window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleMicToggle = async () => {
    if (permissionState === "unsupported" || !recognitionRef.current) {
      setSpeechText("Speech recognition is unsupported in this browser. Use manual input.");
      return;
    }

    if (isListening) {
      recognitionRef.current.stop();
      return;
    }

    // Stop speaking if active
    if (isSpeaking) {
      stopSpeaking();
    }

    // Request permissions explicitly if currently prompt or requesting
    if (permissionState === "prompt") {
      setPermissionState("requesting");
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        // Clean up stream immediately
        stream.getTracks().forEach((track) => track.stop());
        setPermissionState("granted");
        startListeningSession();
      } catch (err) {
        console.warn("Microphone access denied:", err);
        setPermissionState("denied");
        setSpeechText("Microphone access denied. Please type your command below.");
      }
    } else if (permissionState === "denied") {
      setSpeechText("Microphone permission denied. Please allow microphone in browser or type below.");
    } else {
      startListeningSession();
    }
  };

  const startListeningSession = () => {
    try {
      recognitionRef.current.start();
    } catch (e) {
      console.error("Failed to start speech recognition:", e);
    }
  };

  const speakText = (text: string) => {
    if (!window.speechSynthesis) return;
    
    window.speechSynthesis.cancel();
    
    // Remove emojis or special symbols that speech synth struggles with
    const cleanedText = text
      .replace(/[\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD00-\uDFFF]/g, "")
      .replace(/[*#`_\-<>]/g, "")
      .trim();

    const utterance = new SpeechSynthesisUtterance(cleanedText);
    
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    
    window.speechSynthesis.speak(utterance);
  };

  const stopSpeaking = () => {
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  // Process the command via our server's CommandProcessor service
  const processVoiceCommand = async (command: string) => {
    if (!command.trim()) return;
    if (!userId) {
      setResponseLog((prev) => ["Please sign in before running voice commands.", ...prev].slice(0, 5));
      return;
    }

    setIsProcessing(true);
    stopSpeaking();

    try {
      const liveGoals = await getFirestoreGoals(userId).catch((error) => {
        console.error("Failed to load Firestore goals before voice command", error);
        return goals;
      });
      const idToken = await firebaseAuth?.currentUser?.getIdToken().catch((error) => {
        console.error("Failed to get Firebase ID token for voice command", error);
        return null;
      });
      const liveBilling = await authFetch(`/api/users/${encodeURIComponent(userId)}/billing`)
        .then((res) => (res.ok ? res.json() : billing))
        .catch((error) => {
          console.error("Failed to load live billing before voice command", error);
          return billing;
        });

      const response = await authFetch("/api/voice/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          command,
          idToken,
          goalsSnapshot: liveGoals,
          billingSnapshot: liveBilling
        })
      });

      if (!response.ok) {
        throw new Error(`Processor returned status ${response.status}`);
      }

      const data = await response.json();
      const reply = data.response;

      setResponseLog((prev) => [reply, ...prev].slice(0, 5));
      speakText(reply);
    } catch (error: any) {
      console.error("Voice Command Processor Error:", error);
      const errReply = `Voice assistant could not reach the live agent endpoint: ${error?.message || "unknown error"}. Please retry.`;
      setResponseLog((prev) => [errReply, ...prev].slice(0, 5));
      speakText(errReply);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleTextInputSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCommand.trim()) return;
    
    const cmd = manualCommand;
    setManualCommand("");
    setSpeechText(`Type input: "${cmd}"`);
    processVoiceCommand(cmd);
  };

  const triggerManualBriefing = () => {
    setSpeechText("Requesting manual briefing summary...");
    processVoiceCommand("briefing");
  };

  return (
    <div className="rounded border border-white/10 bg-[#0F0F11] p-5">
      {/* Title & Control buttons */}
      <div className="flex items-center justify-between border-b border-white/5 pb-3 mb-4">
        <h3 className="font-sans text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5 text-emerald-400">
          <Terminal className="h-4 w-4 text-emerald-400" />
          Guardian Command Processor
        </h3>
        
        {isSpeaking ? (
          <button
            onClick={stopSpeaking}
            className="flex h-5 items-center gap-1.5 rounded border border-rose-500/25 bg-rose-950/15 text-rose-400 px-2 font-mono text-[8px] uppercase tracking-wider cursor-pointer hover:bg-rose-950/30 transition-all"
          >
            <Square className="h-2.5 w-2.5 fill-rose-400" />
            Stop Speak
          </button>
        ) : (
          <button
            onClick={triggerManualBriefing}
            disabled={isProcessing}
            className="flex h-5 items-center gap-1.5 rounded border border-emerald-500/25 bg-emerald-950/15 text-emerald-400 px-2 font-mono text-[8px] uppercase tracking-wider cursor-pointer hover:bg-emerald-950/30 disabled:opacity-50 transition-all"
          >
            {isProcessing ? (
              <Loader2 className="h-2.5 w-2.5 animate-spin" />
            ) : (
              <Play className="h-2.5 w-2.5 fill-emerald-400" />
            )}
            Cognitive Briefing
          </button>
        )}
      </div>

      {/* STT/Manual Voice Status Panel */}
      <div className="bg-black/50 rounded border border-white/5 p-4 flex items-center gap-4 mb-3">
        <button
          onClick={handleMicToggle}
          className={`h-12 w-12 rounded-full flex items-center justify-center border transition-all cursor-pointer ${
            isListening
              ? "bg-rose-650 border-rose-550 bg-rose-600 border-rose-500 text-white animate-pulse shadow-lg shadow-rose-900/35"
              : permissionState === "unsupported" || permissionState === "denied"
              ? "bg-zinc-800 border-zinc-700 text-zinc-500 opacity-60 cursor-not-allowed"
              : "bg-emerald-500 hover:bg-emerald-400 border-emerald-600 text-black shadow-lg shadow-emerald-950/30"
          }`}
          title={
            permissionState === "unsupported"
              ? "Microphone STT unsupported in this browser"
              : isListening
              ? "Listening... click to stop"
              : "Start speaking instructions"
          }
        >
          {isListening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>

        <div className="flex-1 min-w-0">
          <p className="font-mono text-[9px] text-white/30 uppercase tracking-widest flex items-center gap-1">
            <span>{isListening ? "Receiver ACTIVE" : isProcessing ? "THINKING..." : "INTELLIGENT COMMAND PROCESSOR"}</span>
            {isProcessing && <Loader2 className="h-2.5 w-2.5 animate-spin text-emerald-400" />}
          </p>
          <p className="font-sans text-xs text-white/90 font-medium truncate mt-0.5">
            {speechText || 'Try: "What is my focus?", "billing summary", or custom briefing requests.'}
          </p>
        </div>

        {/* Waves Animation */}
        {(isListening || isSpeaking || isProcessing) && (
          <div className="flex items-end gap-0.5 h-6">
            <span className="w-1 bg-emerald-500 rounded animate-bounce h-4" style={{ animationDelay: "0.1s" }}></span>
            <span className="w-1 bg-emerald-400 rounded animate-bounce h-6" style={{ animationDelay: "0.3s" }}></span>
            <span className="w-1 bg-emerald-500 rounded animate-bounce h-3" style={{ animationDelay: "0.2s" }}></span>
            <span className="w-1 bg-emerald-400 rounded animate-bounce h-5" style={{ animationDelay: "0.4s" }}></span>
          </div>
        )}
      </div>

      {/* Keyboard Manual Override Input Form */}
      <form onSubmit={handleTextInputSubmit} className="flex gap-2 mb-4">
        <div className="relative flex-1">
          <Keyboard className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-white/20" />
          <input
            type="text"
            value={manualCommand}
            onChange={(e) => setManualCommand(e.target.value)}
            disabled={isProcessing}
            placeholder='Type command: e.g., "focus", "payments", "summary"...'
            className="w-full bg-black/60 rounded border border-white/5 pl-8 pr-3 py-2 font-sans text-xs text-white placeholder-white/20 focus:outline-none focus:border-emerald-500/50 transition-all"
          />
        </div>
        <button
          type="submit"
          disabled={isProcessing || !manualCommand.trim()}
          className="rounded bg-emerald-500 hover:bg-emerald-400 disabled:bg-emerald-850 disabled:text-white/20 text-black px-3 py-2 font-mono text-[10px] font-bold uppercase tracking-wider cursor-pointer transition-all flex items-center gap-1"
        >
          {isProcessing ? <Loader2 className="h-3 w-3 animate-spin" /> : "Send"}
        </button>
      </form>

      {/* Permissions Helper Indicator */}
      {permissionState === "denied" && (
        <div className="mb-4 p-2.5 rounded border border-rose-500/10 bg-rose-950/5 text-rose-300 font-sans text-[11px] leading-normal flex gap-1.5 items-start">
          <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Microphone access blocked.</span> To use voice STT: enable mic permission in browser site details. You can continue typing commands below safely.
          </div>
        </div>
      )}

      {/* Terminal log panel */}
      <div className="rounded bg-black/40 p-3 border border-white/5 font-mono text-[9px] text-white/60 space-y-1.5 max-h-36 overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/5 pb-1.5 mb-1.5">
          <div className="flex items-center gap-1">
            <Sparkles className="h-3 w-3 text-emerald-400" />
            <span className="uppercase text-white/30 tracking-widest text-[8px]">LOGGED COMMONSENSE RESPONSE</span>
          </div>
          <span className="text-[7px] text-emerald-500/50 uppercase font-bold tracking-widest">Connected DB: Live</span>
        </div>
        {responseLog.map((log, index) => (
          <p key={index} className="leading-normal">
            <span className="text-emerald-500 mr-1">&gt;</span> {log}
          </p>
        ))}
      </div>
    </div>
  );
}
