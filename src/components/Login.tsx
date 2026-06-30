import React, { useState } from "react";
import { Shield, Sparkles, Send, Flame, Clock } from "lucide-react";

interface LoginProps {
  onLogin: (user: { name: string; email: string; photoURL?: string }) => void;
}

export default function Login({ onLogin }: LoginProps) {
  const [loading, setLoading] = useState(false);

  const handleSimulatedLogin = (emailType: "primary" | "judge") => {
    setLoading(true);
    setTimeout(() => {
      if (emailType === "judge") {
        onLogin({
          name: "Hackathon Judge",
          email: "judge@hackathon.org",
        });
      } else {
        onLogin({
          name: "Prasanta Maity",
          email: "prasantamaity549@gmail.com",
        });
      }
      setLoading(false);
    }, 850);
  };

  return (
    <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center bg-[#0A0A0B] px-4 py-12 sm:px-6 lg:px-8">
      {/* Background elegant grid or ambient glow */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[600px] h-[600px] bg-emerald-500/5 rounded-full blur-[120px]" />
      </div>

      <div className="relative w-full max-w-sm rounded border border-white/10 bg-[#0F0F11] p-8 shadow-2xl backdrop-blur-md">
        
        {/* Decorative badge */}
        <div className="mx-auto mb-6 flex h-10 w-10 items-center justify-center rounded bg-emerald-500 text-black font-extrabold shadow-sm">
          <Shield className="h-5 w-5" />
        </div>

        <div className="text-center">
          <h2 className="font-sans text-xl font-bold tracking-tight text-white uppercase">
            DEADLINE GUARDIAN <span className="text-emerald-500">AI</span>
          </h2>
          <p className="mt-2 font-serif italic text-xs text-white/60">
            A proactive AI companion safeguarding your high-stakes deadlines.
          </p>
        </div>

        {/* Feature Highlights */}
        <div className="my-8 space-y-4">
          <div className="flex items-start gap-3 rounded border border-white/5 bg-white/2 p-3.5">
            <Sparkles className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-450 text-emerald-400" />
            <div>
              <p className="font-sans text-xs font-semibold text-white/90">Gemini Task Architect</p>
              <p className="font-sans text-[11px] text-white/50 mt-0.5">Generates deep subtasks, risk analysis, and comprehensive schedules via custom AI models.</p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded border border-white/5 bg-white/2 p-3.5">
            <Flame className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-500" />
            <div>
              <p className="font-sans text-xs font-semibold text-white/90">Autonomous Replanning</p>
              <p className="font-sans text-[11px] text-white/50 mt-0.5">Missed schedules trigger instant server-side target-variance recalculations.</p>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <button
            onClick={() => handleSimulatedLogin("primary")}
            className="group relative flex w-full justify-center rounded bg-emerald-500 px-4 py-3 text-sm font-semibold text-black transition-all hover:bg-emerald-400 active:scale-[0.99] cursor-pointer"
            disabled={loading}
          >
            {loading ? (
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-black border-t-transparent" />
            ) : (
              <span className="flex items-center gap-2">
                Continue as Prasanta Maity
              </span>
            )}
          </button>

          <button
            onClick={() => handleSimulatedLogin("judge")}
            className="flex w-full justify-center rounded border border-white/10 bg-white/5 px-4 py-3 text-sm text-white/80 transition-all hover:bg-white/10 hover:text-white cursor-pointer"
            disabled={loading}
          >
            Continue as Guest / Judge
          </button>
        </div>

        {/* Note Footer */}
        <p className="mt-6 text-center font-mono text-[9px] tracking-wider text-white/30 uppercase">
          SECURE SANDBOX SESSION &bull; SYSTEM ONLINE
        </p>

      </div>
    </div>
  );
}
