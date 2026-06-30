import React, { useState } from "react";
import { Calendar, Brain, ArrowLeft, Hourglass, Sparkles, Check, AlertTriangle, Target, Plus, ShieldCheck } from "lucide-react";
import { CalendarEvent, Goal } from "../types";
import { authFetch } from "../api";

interface CreateGoalProps {
  onBack: () => void;
  onGoalCreated: (newGoal?: Goal) => void | Promise<void>;
  userId: string;
  calendarEvents?: CalendarEvent[];
}

export default function CreateGoal({ onBack, onGoalCreated, userId, calendarEvents = [] }: CreateGoalProps) {
  // Input states
  const [title, setTitle] = useState("");
  const [deadline, setDeadline] = useState("");
  const [difficulty, setDifficulty] = useState<"low" | "medium" | "high">("medium");
  const [availableHoursPerDay, setAvailableHoursPerDay] = useState("3");
  const [description, setDescription] = useState("");

  // AI draft states
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiPlan, setAiPlan] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const parsedDailyHours = Number(availableHoursPerDay);
  const hasValidDailyHours = Number.isFinite(parsedDailyHours) && parsedDailyHours >= 0.25 && parsedDailyHours <= 24;
  const canAnalyze = title.trim().length > 0 && Boolean(deadline) && hasValidDailyHours;

  const triggerAIAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAnalyze) {
      setError("Please enter a title, deadline, and daily hours between 0.25 and 24.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/goals/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          deadline,
          difficulty,
          availableHoursPerDay: parsedDailyHours,
          description,
          calendarEvents: calendarEvents.slice(0, 30),
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `Gemini Agent failed to structure plan with HTTP ${response.status}.`);
      }

      const data = await response.json();
      setAiPlan(data);
    } catch (err: any) {
      setError(err.message || "Something went wrong. Let's retry!");
    } finally {
      setLoading(false);
    }
  };

  const handleSaveGoal = async () => {
    if (!aiPlan) return;
    setSaving(true);
    try {
      const response = await authFetch(`/api/users/${encodeURIComponent(userId)}/goals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          title,
          deadline,
          difficulty,
          availableHoursPerDay: parsedDailyHours,
          description,
          aiPlan,
          calendarEvents: calendarEvents.slice(0, 30),
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `Failed to persist Deadline Guardian plan with HTTP ${response.status}.`);
      }

      const savedGoal = await response.json();
      await onGoalCreated(savedGoal);
    } catch (err: any) {
      setError("Failed to save goal: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Navigation Anchor */}
      <button
        onClick={onBack}
        className="mb-6 flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-white/50 hover:text-white cursor-pointer"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Dashboard
      </button>

      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left Form Panel */}
        <div className="lg:col-span-5">
          <div className="rounded border border-white/10 bg-[#0F0F11] p-6 backdrop-blur-sm">
            <div className="mb-6">
              <span className="font-mono text-[9px] uppercase tracking-widest text-emerald-400 font-bold">
                Goal Configuration
              </span>
              <h2 className="font-sans text-lg font-bold tracking-tight text-white uppercase mt-1">
                Initiate New Task
              </h2>
              <p className="font-serif italic text-xs text-white/60 mt-1">
                Provide specifications so the Gemini Agent can generate an optimal schedule.
              </p>
            </div>

            <form onSubmit={triggerAIAnalysis} className="space-y-4">
              <div>
                <label className="block font-mono text-[10px] uppercase tracking-wider text-white/40 pb-1.5">
                  Goal Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Learn React Three Fiber or Publish MVP"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded border border-white/10 bg-[#0A0A0B] p-3 font-sans text-xs text-white placeholder-white/30 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-mono text-[10px] uppercase tracking-wider text-white/40 pb-1.5">
                    Deadline *
                  </label>
                  <input
                    type="date"
                    required
                    value={deadline}
                    min={new Date().toISOString().split("T")[0]}
                    onChange={(e) => setDeadline(e.target.value)}
                    className="w-full rounded border border-white/10 bg-[#0A0A0B] p-3 font-sans text-xs text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-mono text-[10px] uppercase tracking-wider text-white/40 pb-1.5">
                    Daily Hours *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    aria-invalid={!hasValidDailyHours && availableHoursPerDay.length > 0}
                    placeholder="3"
                    value={availableHoursPerDay}
                    onChange={(e) => {
                      const nextValue = e.target.value.replace(/[^\d.]/g, "");
                      const decimalCount = (nextValue.match(/\./g) || []).length;
                      if (decimalCount <= 1) {
                        setAvailableHoursPerDay(nextValue);
                      }
                    }}
                    className="w-full rounded border border-white/10 bg-[#0A0A0B] p-3 font-sans text-xs text-white focus:border-emerald-500 focus:outline-none"
                  />
                  {!hasValidDailyHours && availableHoursPerDay.length > 0 && (
                    <p className="mt-1 font-sans text-[10px] text-amber-400">
                      Use 0.25 to 24 hours.
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label className="block font-mono text-[10px] uppercase tracking-wider text-white/40 pb-1.5">
                  Difficulty Level
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(["low", "medium", "high"] as const).map((level) => (
                    <button
                      key={level}
                      type="button"
                      onClick={() => setDifficulty(level)}
                      className={`rounded py-2 px-3 text-xs font-semibold capitalize border transition-all cursor-pointer ${
                        difficulty === level
                          ? "bg-emerald-500 border-emerald-400 text-black shadow-md"
                          : "bg-black/40 border-white/10 text-white/60 hover:border-white/20 hover:text-white"
                      }`}
                    >
                      {level}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-mono text-[10px] uppercase tracking-wider text-white/40 pb-1.5">
                  Description / Context (Optional)
                </label>
                <textarea
                  rows={3}
                  placeholder="Tell Gemini about roadblocks, prerequisites, or specific subtasks you must include."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded border border-white/10 bg-[#0A0A0B] p-3 font-sans text-xs text-white placeholder-white/20 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              {error && (
                <div className="rounded border border-rose-900/30 bg-rose-950/20 p-3">
                  <p className="font-sans text-xs text-rose-400 flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4" /> {error}
                  </p>
                </div>
              )}

              {calendarEvents.length > 0 && (
                <div className="rounded border border-emerald-500/20 bg-emerald-950/10 p-3">
                  <p className="font-sans text-xs text-emerald-300 flex items-center gap-2">
                    <Calendar className="h-4 w-4" />
                    Calendar-aware planning enabled with {calendarEvents.length} upcoming busy slot{calendarEvents.length === 1 ? "" : "s"}.
                  </p>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || !canAnalyze}
                className="flex w-full items-center justify-center gap-2.5 rounded bg-emerald-500 py-3 px-4 font-mono text-xs uppercase tracking-widest font-bold text-black hover:bg-emerald-400 focus:outline-none disabled:opacity-50 cursor-pointer"
              >
                {loading ? (
                  <>
                    <div className="h-4.5 w-4.5 animate-spin rounded-full border-2 border-black border-t-transparent" />
                    Analyzing with Gemini...
                  </>
                ) : (
                  <>
                    <Brain className="h-4.5 w-4.5 text-black" />
                    Structure with Gemini AI Agent
                  </>
                )}
              </button>
            </form>
          </div>
        </div>

        {/* Right Draft Summary Panel */}
        <div className="lg:col-span-7">
          {loading ? (
            <div className="flex h-full min-h-[300px] flex-col items-center justify-center rounded border border-dashed border-white/10 bg-[#0F0F11]/30 p-8">
              <div className="relative mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400">
                <Sparkles className="h-6 w-6 animate-spin text-emerald-400" />
              </div>
              <p className="font-sans text-sm font-semibold text-white">Drafting Roadmap...</p>
              <p className="mt-1 text-center font-sans text-xs text-white/50 max-w-xs">
                Gemini is mapping out the optimal pacing, assessing deadline risks, and structuring warnings.
              </p>
            </div>
          ) : aiPlan ? (
            <div className="space-y-5">
              {/* Dynamic Badges Banner */}
              <div className="flex flex-wrap gap-2.5 items-center justify-between rounded border border-white/10 bg-[#0F0F11] p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded bg-white/5 p-2 text-emerald-400 border border-white/10">
                    <Target className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <h3 className="font-sans text-xs font-bold text-white uppercase tracking-wider">AI Plan Draft Locked</h3>
                    <p className="font-mono text-[9px] uppercase tracking-widest text-white/40">
                      Total Effort: <span className="font-semibold text-emerald-400">{aiPlan.estimatedEffortHours} hrs</span>
                    </p>
                  </div>
                </div>

                <div className="flex gap-2">
                  <span
                    className={`rounded px-2.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-widest border ${
                      aiPlan.priority === "urgent"
                        ? "bg-rose-955/35 text-rose-455 text-rose-400 border-rose-900/30"
                        : aiPlan.priority === "high"
                        ? "bg-amber-955/35 text-amber-400 border-amber-900/30"
                        : "bg-emerald-955/25 text-emerald-450 border-emerald-900/20"
                    }`}
                  >
                    Priority: {aiPlan.priority}
                  </span>
                  <span
                    className={`rounded px-2.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-widest border ${
                      aiPlan.riskLevel === "high"
                        ? "bg-rose-955/35 text-rose-450 border-rose-900/30"
                        : "bg-white/5 text-white/40 border-white/10"
                    }`}
                  >
                    Risk: {aiPlan.riskLevel}
                  </span>
                </div>
              </div>

              {/* Goal Summary */}
              <div className="rounded border border-white/10 bg-[#0F0F11]/40 p-5">
                <h4 className="font-mono text-[9px] uppercase tracking-widest text-white/40">Plan Summary</h4>
                <p className="mt-1.5 font-serif italic text-xs text-white/80 leading-relaxed font-semibold">
                  {aiPlan.goalSummary}
                </p>
              </div>

              {/* Warnings */}
              {aiPlan.warnings && aiPlan.warnings.length > 0 && (
                <div className="rounded border border-amber-900/20 bg-amber-950/10 p-5">
                  <h4 className="font-sans text-xs font-bold text-amber-500 flex items-center gap-1.5 uppercase tracking-wider">
                    <AlertTriangle className="h-4 w-4" /> AI Risk Warnings
                  </h4>
                  <ul className="mt-2.5 space-y-1.5">
                    {aiPlan.warnings.map((warning: string, i: number) => (
                      <li key={i} className="font-sans text-xs text-white/75 flex items-start gap-1.5">
                        <span className="text-amber-500 font-bold leading-none mt-0.5">&bull;</span>
                        {warning}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Proposed Subtasks Timeline */}
              <div className="rounded border border-white/10 bg-[#0F0F11]/40 p-5">
                <div className="mb-4 flex items-center justify-between border-b border-white/5 pb-2">
                  <h4 className="font-sans text-xs font-bold text-white uppercase tracking-wider">Generated Subtasks Timeline</h4>
                  <span className="font-mono text-[9px] text-white/40 uppercase tracking-widest">
                    {aiPlan.subtasks.length} modules
                  </span>
                </div>

                <div className="space-y-3">
                  {aiPlan.subtasks.map((task: any, index: number) => (
                    <div key={index} className="rounded bg-black/40 p-3.5 border border-white/5">
                      <div className="flex items-start justify-between gap-1">
                        <div>
                          <p className="font-sans text-xs font-bold text-white">{task.title}</p>
                          <p className="font-sans text-[11px] text-white/50 mt-1">{task.description}</p>
                        </div>
                        <div className="text-right">
                          <span className="rounded bg-white/5 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-emerald-400 border border-white/10">
                            {task.estimatedHours} hrs
                          </span>
                          <p className="font-mono text-[9px] text-white/40 mt-1.5">{task.dueDate}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Next Action & Approve Trigger */}
              <div className="rounded border border-white/10 bg-[#0F0F11]/80 p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div>
                  <h4 className="font-mono text-[9px] uppercase tracking-widest text-emerald-400 font-bold">Recommended Immediate Kick-off</h4>
                  <p className="font-sans text-xs text-white/90 font-semibold">{aiPlan.nextBestAction}</p>
                </div>
                
                <button
                  onClick={handleSaveGoal}
                  disabled={saving}
                  className="flex w-full sm:w-auto items-center justify-center gap-2 rounded bg-emerald-500 hover:bg-emerald-400 py-3 px-5 font-sans text-xs font-bold text-black disabled:opacity-50 cursor-pointer"
                >
                  {saving ? (
                    <div className="h-4 w-4 animate-spin rounded-full border-2 border-black border-t-transparent" />
                  ) : (
                    <>
                      <ShieldCheck className="h-4.5 w-4.5" />
                      Approve & Save Goal
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex h-full min-h-[300px] flex-col items-center justify-center rounded border border-dashed border-white/10 bg-[#0F0F11]/10 p-8 text-center text-white/40">
              <div className="mb-3.5 flex h-10 w-10 items-center justify-center rounded bg-white/5 border border-white/10 text-white/60">
                <Brain className="h-5 w-5" />
              </div>
              <p className="font-sans text-xs text-white/50 max-w-xs leading-relaxed">
                Enter your productivity goal parameters in the configuration panel and hit the structure button to generate your complete AI plan.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
