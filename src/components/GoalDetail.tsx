import React, { useState } from "react";
import { ArrowLeft, RefreshCw, AlertTriangle, CheckCircle2, Circle, Calendar, Hourglass, Zap, Flame, CalendarPlus } from "lucide-react";
import { CalendarEvent, Goal } from "../types";
import { googleCalendarDeadlineUrl, googleCalendarFocusUrl, nextCalendarFocus } from "../utils/calendar";
import { getFirestoreGoals, saveFirestoreGoal } from "../firestoreGoals";
import { authFetch } from "../api";

interface GoalDetailProps {
  goalId: string;
  userId: string;
  onBack: () => void;
  onRefresh: () => void;
  googleAccessToken?: string | null;
  isWorkspaceConnected?: boolean;
  calendarEvents?: CalendarEvent[];
  onCalendarEventsCreated?: (events: CalendarEvent[]) => void;
  onReconnectCalendar?: () => void;
}

export default function GoalDetail({
  goalId,
  userId,
  onBack,
  onRefresh,
  googleAccessToken,
  isWorkspaceConnected = false,
  calendarEvents = [],
  onCalendarEventsCreated,
  onReconnectCalendar
}: GoalDetailProps) {
  const [goal, setGoal] = useState<Goal | null>(null);
  const [loading, setLoading] = useState(true);
  const [replanning, setReplanning] = useState(false);
  const [creatingCalendarEvents, setCreatingCalendarEvents] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replanError, setReplanError] = useState<string | null>(null);
  const [calendarActionMessage, setCalendarActionMessage] = useState<string | null>(null);
  const [calendarActionError, setCalendarActionError] = useState<string | null>(null);

  React.useEffect(() => {
    fetchGoal();
  }, [goalId, userId]);

  const fetchGoal = async () => {
    try {
      setLoading(true);
      const firestoreGoal = await getFirestoreGoals(userId)
        .then((items) => items.find((item) => item.id === goalId) || null)
        .catch((error) => {
          console.error("Failed to fetch Firestore goal detail", error);
          return null;
        });

      if (firestoreGoal) {
        setGoal(firestoreGoal);
        setLoading(false);
        return;
      }

      const response = await authFetch(`/api/users/${encodeURIComponent(userId)}/goals/${goalId}`);
      if (!response.ok) {
        throw new Error("Goal not found");
      }
      const data = await response.json();
      setGoal(data);
      await saveFirestoreGoal(userId, data).catch((error) => {
        console.error("Failed to backfill Firestore goal detail", error);
      });
    } catch (err: any) {
      setError(err.message || "Failed to load project details.");
    } finally {
      setLoading(false);
    }
  };

  const handleToggleSubtask = async (subtaskId: string, currentCompleted: boolean) => {
    if (!goal) return;

    // Optimistic local update for responsive checkbox UI
    const updatedSubtasks = goal.subtasks.map((s) => {
      if (s.id === subtaskId) {
        return { ...s, completed: !currentCompleted };
      }
      return s;
    });

    const totalSubtasks = updatedSubtasks.length;
    const completedCount = updatedSubtasks.filter((s) => s.completed).length;
    const progress = totalSubtasks > 0 ? Math.round((completedCount / totalSubtasks) * 100) : 0;

    setGoal({
      ...goal,
      subtasks: updatedSubtasks,
      progressPercentage: progress,
      productivityScore: progress,
    });

    try {
      const response = await authFetch(`/api/users/${encodeURIComponent(userId)}/goals/${goal.id}/subtasks/${subtaskId}/complete`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ completed: !currentCompleted }),
      });

      if (!response.ok) {
        throw new Error("Failed to sync subtask completion state.");
      }
      // Re-fetch database state to ensure perfect synchronization
      const data = await response.json();
      setGoal(data);
      await saveFirestoreGoal(userId, data).catch((error) => {
        console.error("Failed to sync completed subtask to Firestore", error);
      });
      onRefresh(); // Refresh parent stats
    } catch (err: any) {
      console.error(err);
      fetchGoal(); // Rollback to actual db state on failure
    }
  };

  const handleReplanWithAI = async () => {
    if (!goal) return;
    setReplanning(true);
    setReplanError(null);
    try {
      const response = await authFetch(`/api/users/${encodeURIComponent(userId)}/goals/${goal.id}/replan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ calendarEvents: calendarEvents.slice(0, 30) }),
      });

      if (!response.ok) {
        let errorMsg = "Gemini was unable to construct a revised plan.";
        try {
          const body = await response.json();
          if (body?.error) {
            errorMsg = body.error;
          }
        } catch (_) {}
        throw new Error(errorMsg);
      }

      const data = await response.json();
      setGoal(data);
      await saveFirestoreGoal(userId, data).catch((error) => {
        console.error("Failed to sync replanned goal to Firestore", error);
      });
      onRefresh(); // Refresh parent stats
    } catch (err: any) {
      setReplanError(err.message || "AI Replanning failed.");
    } finally {
      setReplanning(false);
    }
  };

  const handleCreatePlanEvents = async () => {
    if (!goal) return;
    if (!googleAccessToken || !isWorkspaceConnected) {
      setCalendarActionError("Connect Google Calendar from the dashboard Schedule Center before creating plan events.");
      return;
    }

    setCreatingCalendarEvents(true);
    setCalendarActionError(null);
    setCalendarActionMessage(null);
    try {
      const response = await authFetch("/api/calendar/create-plan-events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          accessToken: googleAccessToken,
          goal
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Calendar event creation failed with HTTP ${response.status}.`);
      }

      const createdEvents = Array.isArray(data.events) ? data.events : [];
      onCalendarEventsCreated?.(createdEvents);
      setCalendarActionMessage(
        data.preview
          ? `Local preview created ${createdEvents.length} plan event${createdEvents.length === 1 ? "" : "s"}.`
          : `Created ${createdEvents.length} Google Calendar event${createdEvents.length === 1 ? "" : "s"} for this AI plan.`
      );
    } catch (err: any) {
      setCalendarActionError(err?.message || "Could not create Google Calendar events.");
    } finally {
      setCreatingCalendarEvents(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[400px] flex-col items-center justify-center p-8">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
        <p className="mt-4 font-mono text-[10px] uppercase tracking-wider text-white/40">Retrieving core timeline specifications...</p>
      </div>
    );
  }

  if (error || !goal) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12 text-center">
        <div className="mx-auto mb-4 flex h-10 w-10 items-center justify-center rounded bg-rose-950/20 text-rose-455 text-rose-400 border border-rose-950">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <h3 className="font-sans text-sm font-bold text-white uppercase">Project Retrieval Error</h3>
        <p className="mt-1 font-sans text-xs text-white/50">{error || "Could not fetch goal specifications."}</p>
        <button
          onClick={onBack}
          className="mt-6 rounded bg-emerald-500 py-2.5 px-4 font-mono text-xs uppercase tracking-wider font-bold text-black hover:bg-emerald-450 cursor-pointer"
        >
          Go Back
        </button>
      </div>
    );
  }

  const focusForCalendar = nextCalendarFocus(goal);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Detail Header breadcrumb bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-white/5 pb-4">
        <button
          onClick={onBack}
          className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-white/50 hover:text-white cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Dashboard Overview
        </button>

        <div className="flex gap-2">
          <a
            href={googleCalendarDeadlineUrl(goal)}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 rounded border border-white/10 bg-white/5 px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-widest font-bold text-white/55 hover:border-emerald-500/30 hover:text-emerald-400 transition-all"
          >
            <CalendarPlus className="h-3 w-3" />
            Add Deadline
          </a>
          <button
            onClick={handleReplanWithAI}
            disabled={replanning}
            className="flex items-center gap-1.5 rounded border border-emerald-500/20 bg-emerald-500/10 px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-widest font-bold text-emerald-400 hover:bg-emerald-500 hover:text-black disabled:opacity-50 transition-all cursor-pointer"
          >
            <RefreshCw className={`h-3 w-3 ${replanning ? "animate-spin" : ""}`} />
            {replanning ? "Recalculating..." : "Replan with AI"}
          </button>
        </div>
      </div>

      {replanError && (
        <div className="mb-6 rounded border border-rose-500/20 bg-rose-500/10 p-4 flex items-start justify-between gap-4 animate-fadeIn">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-rose-450 text-rose-400 mt-0.5 flex-shrink-0" />
            <div>
              <h4 className="font-sans text-xs font-bold text-rose-400 uppercase tracking-wider">Replanning Notification</h4>
              <p className="mt-1 font-sans text-xs text-white/70">{replanError}</p>
            </div>
          </div>
          <button
            onClick={() => setReplanError(null)}
            className="font-mono text-[10px] text-white/40 hover:text-white uppercase tracking-wider border border-white/10 px-2 py-1 rounded cursor-pointer transition-all"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Grid: Goal Info Header */}
      <div className="mb-8 rounded border border-white/10 bg-[#0F0F11] p-6 sm:p-8 backdrop-blur-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[8px] uppercase tracking-widest text-emerald-400 font-bold bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-900/20">
                Active Guardian
              </span>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[8px] font-bold uppercase tracking-widest border ${
                  goal.priority === "urgent"
                    ? "bg-rose-955/35 text-rose-450 border-rose-900/30"
                    : goal.priority === "high"
                    ? "bg-amber-955/35 text-amber-400 border-amber-900/30"
                    : "bg-emerald-955/30 border-emerald-900/20 text-emerald-400"
                }`}
              >
                {goal.priority}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[8px] font-bold uppercase border bg-white/5 border-white/10 text-white/40`}
              >
                Risk: {goal.riskLevel}
              </span>
            </div>
            <h2 className="mt-2.5 font-sans text-xl font-bold text-white uppercase tracking-tight">
              {goal.title}
            </h2>
            <p className="mt-1 font-serif italic text-xs text-white/60 max-w-2xl leading-relaxed">
              {goal.description || "No general description specified."}
            </p>
          </div>

          <div className="text-right">
            <span className="font-mono text-[8px] uppercase tracking-widest text-white/40">Progress Metrics</span>
            <div className="mt-1 flex items-baseline justify-end gap-1 font-mono text-xl font-bold text-emerald-400">
              {goal.progressPercentage}%
            </div>
            <div className="mt-1 font-mono text-[9px] uppercase tracking-widest text-white/45">
              {goal.estimatedEffortHours}h remaining
            </div>
            <div className="mt-1.5 h-1 w-36 overflow-hidden rounded bg-white/10">
              <div
                className="h-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${goal.progressPercentage}%` }}
              />
            </div>
          </div>
        </div>

        {/* AI preparation summary card */}
        <div className="mt-6 border-t border-white/5 pt-5">
          <h3 className="font-mono text-[9px] uppercase tracking-widest text-emerald-400 font-bold">
            Guardian Agent Plan Summary
          </h3>
          <p className="mt-1 font-sans text-xs leading-relaxed text-[#eee] font-medium">
            {goal.goalSummary}
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: Subtasks Checkboard list */}
        <div className="lg:col-span-7 space-y-6">
          <div className="rounded border border-white/10 bg-[#0F0F11]/40 p-6">
            <div className="mb-4 flex items-center justify-between border-b border-white/5 pb-2">
              <h3 className="font-sans text-xs font-bold text-white uppercase tracking-wider">Subtasks Checkboard</h3>
              <span className="font-mono text-[10px] text-white/45">
                {goal.subtasks.filter((s) => s.completed).length} of {goal.subtasks.length} done
              </span>
            </div>

            <div className="space-y-3.5">
              {goal.subtasks.map((task) => (
                <div
                  key={task.id}
                  onClick={() => handleToggleSubtask(task.id, task.completed)}
                  className={`group flex cursor-pointer items-start gap-3 rounded p-4 transition-all border ${
                    task.completed
                      ? "bg-black/20 border-white/5 opacity-50"
                      : "bg-[#0F0F11] border-white/10 hover:border-emerald-500/30"
                  }`}
                >
                  <button className="mt-0.5 flex items-center justify-center text-white/30 hover:text-white cursor-pointer">
                    {task.completed ? (
                      <CheckCircle2 className="h-4.5 w-4.5 text-emerald-500 animate-pulse" />
                    ) : (
                      <Circle className="h-4.5 w-4.5" />
                    )}
                  </button>

                  <div className="flex-1">
                    <p
                      className={`font-sans text-xs font-semibold ${
                        task.completed ? "text-white/40 line-through" : "text-white"
                      }`}
                    >
                      {task.title}
                    </p>
                    <p className="mt-1 font-sans text-xs text-white/50 leading-normal">
                      {task.description}
                    </p>
                    
                    <div className="mt-2.5 flex flex-wrap gap-2 items-center">
                      <span className="font-mono text-[8px] uppercase tracking-wider rounded bg-white/5 px-1.5 py-0.5 text-white/40 border border-white/5 flex items-center gap-1">
                        <Hourglass className="h-2.5 w-2.5" /> {task.estimatedHours}h block
                      </span>
                      <span className="font-mono text-[8px] uppercase tracking-wider rounded bg-white/5 px-1.5 py-0.5 text-white/40 border border-white/5 flex items-center gap-1">
                        <Calendar className="h-2.5 w-2.5" /> Due {task.dueDate}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Alerts, Next Actions & Daily Plans */}
        <div className="lg:col-span-5 space-y-6">
          {/* Key recommendations */}
          <div className="rounded border border-emerald-500/20 bg-[#0F0F11]/40 p-5">
            <h4 className="font-mono text-[8.5px] uppercase tracking-widest text-emerald-400 font-bold flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5 text-emerald-400" /> RECOMMENDED NEXT BEST ACTION
            </h4>
            <p className="mt-2.5 font-sans text-xs text-white/90 leading-relaxed font-semibold">
              {goal.nextBestAction}
            </p>
          </div>

          {/* Calendar export */}
          <div className="rounded border border-white/10 bg-[#0F0F11]/40 p-5">
            <h4 className="font-mono text-[8.5px] uppercase tracking-widest text-white/50 font-bold flex items-center gap-1.5">
              <CalendarPlus className="h-3.5 w-3.5 text-emerald-400" /> Google Calendar
            </h4>
            <p className="mt-2 font-sans text-xs text-white/55 leading-relaxed">
              Create events from this AI daily plan, or open a prefilled event if OAuth is not connected.
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <button
                onClick={isWorkspaceConnected ? handleCreatePlanEvents : onReconnectCalendar}
                disabled={creatingCalendarEvents}
                className="flex items-center justify-center gap-1.5 rounded bg-emerald-500 px-3 py-2 font-mono text-[9px] font-bold uppercase tracking-widest text-black hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
              >
                <CalendarPlus className="h-3.5 w-3.5" />
                {creatingCalendarEvents ? "Creating..." : isWorkspaceConnected ? "Create Plan Events" : "Connect Calendar"}
              </button>
              {focusForCalendar && (
                <a
                  href={googleCalendarFocusUrl(goal, focusForCalendar)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-center gap-1.5 rounded border border-white/10 bg-black/30 px-3 py-2 font-mono text-[9px] font-bold uppercase tracking-widest text-white/65 hover:border-emerald-500/40 hover:text-emerald-400"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                  Add Focus
                </a>
              )}
              <a
                href={googleCalendarDeadlineUrl(goal)}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center gap-1.5 rounded border border-white/10 bg-black/30 px-3 py-2 font-mono text-[9px] font-bold uppercase tracking-widest text-white/65 hover:border-emerald-500/40 hover:text-emerald-400"
              >
                <Calendar className="h-3.5 w-3.5" />
                Add Deadline
              </a>
            </div>
            {(calendarActionMessage || calendarActionError) && (
              <div
                className={`mt-3 rounded border p-3 font-sans text-xs leading-relaxed ${
                  calendarActionError
                    ? "border-rose-500/20 bg-rose-950/10 text-rose-300"
                    : "border-emerald-500/20 bg-emerald-950/10 text-emerald-300"
                }`}
              >
                {calendarActionError || calendarActionMessage}
              </div>
            )}
          </div>

          {/* Warnings List */}
          {goal.warnings && goal.warnings.length > 0 && (
            <div className="rounded border border-amber-900/20 bg-amber-950/10 p-5">
              <h4 className="font-sans text-xs font-bold text-amber-500 flex items-center gap-1.5 uppercase tracking-wider">
                <AlertTriangle className="h-4 w-4" /> AI Risk Factors ({goal.warnings.length})
              </h4>
              <ul className="mt-3 space-y-2">
                {goal.warnings.map((warn, index) => (
                  <li key={index} className="font-sans text-xs text-white/70 flex items-start gap-1.5">
                    <span className="text-amber-500 font-bold mt-0.5">&bull;</span>
                    {warn}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Daily Schedule Plan */}
          <div className="rounded border border-white/10 bg-[#0F0F11]/30 p-5">
            <h4 className="font-sans text-xs font-bold text-white mb-3 uppercase tracking-wider border-b border-white/5 pb-2">Daily Calendar Plan</h4>
            <div className="max-h-[300px] overflow-y-auto space-y-2.5 pr-1">
              {goal.dailyPlan.map((item, index) => {
                const itemDate = new Date(item.date);
                const isOverdue = itemDate < new Date() && goal.progressPercentage < 100;
                return (
                  <div key={index} className="rounded border border-white/5 bg-black/40 p-3 flex gap-2.5 items-start">
                    <div className="rounded bg-white/5 p-2 text-center text-white/40 flex-shrink-0 border border-white/10">
                      <Calendar className="h-3.5 w-3.5 text-white/30 mx-auto" />
                      <span className="block font-mono text-[8px] mt-1 uppercase font-bold text-emerald-400">
                        {item.date.split("-")[2]} {["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(item.date.split("-")[1]) - 1]}
                      </span>
                    </div>

                    <div className="flex-1">
                      <p className="font-sans text-xs text-white/80">
                        {item.task}
                      </p>
                      <div className="mt-1 flex items-center justify-between">
                        <span className="font-mono text-[9px] text-white/35">
                          Duration: <span className="font-semibold text-white/60">{item.durationHours} hrs</span>
                        </span>
                        
                        {isOverdue && (
                          <span className="font-mono text-[8px] text-rose-400 flex items-center gap-1 bg-rose-950/40 border border-rose-900/30 px-1 rounded-sm">
                            <Flame className="h-2.5 w-2.5 text-rose-500 animate-pulse" /> Overdue
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
