import React, { Suspense, lazy, useDeferredValue, useMemo, useState } from "react";
import { Plus, Target, Flame, AlertTriangle, ChevronRight, Search, Calendar, Award, CalendarPlus, Sparkles } from "lucide-react";
import { Goal, DashboardStats, MockNotification, BillingItem, UserProfile, CalendarEvent } from "../types";
import { googleCalendarDeadlineUrl } from "../utils/calendar";

const BillingWidget = lazy(() => import("./BillingWidget"));
const CalendarWidget = lazy(() => import("./CalendarWidget"));
const VoiceAssistant = lazy(() => import("./VoiceAssistant"));
const GmailExtractor = lazy(() => import("./GmailExtractor"));
const HabitTracker = lazy(() => import("./HabitTracker"));

interface DashboardProps {
  goals: Goal[];
  stats: DashboardStats | null;
  onSelectGoal: (id: string) => void;
  onCreateGoal: () => void;
  notifications: MockNotification[];
  profile: UserProfile | null;
  billing: BillingItem[];
  userId: string;
  onSyncGoogleCalendar: (forcePreviewMode?: boolean) => void;
  isSyncing: boolean;
  isWorkspaceConnected: boolean;
  syncError?: string | null;
  hasGmailAccess: boolean;
  isConnectingGmail: boolean;
  gmailConnectError?: string | null;
  onConnectGmail: () => Promise<string | null>;
  onGoalCreated: (newGoal: Goal) => void;
  onRefreshBilling: () => void;
  googleAccessToken?: string | null;
  calendarEvents?: CalendarEvent[];
  onLoadDemoData?: () => void;
}

export default function Dashboard({
  goals,
  stats,
  onSelectGoal,
  onCreateGoal,
  notifications,
  profile,
  billing,
  userId,
  onSyncGoogleCalendar,
  isSyncing,
  isWorkspaceConnected,
  syncError,
  hasGmailAccess,
  isConnectingGmail,
  gmailConnectError,
  onConnectGmail,
  onGoalCreated,
  onRefreshBilling,
  googleAccessToken,
  calendarEvents = [],
  onLoadDemoData,
}: DashboardProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const displayUserId = userId || profile?.email || "";

  const filteredGoals = useMemo(() => {
    const normalizedSearch = deferredSearchQuery.trim().toLowerCase();
    return goals.filter((g) => {
      const matchesSearch =
        !normalizedSearch ||
        g.title.toLowerCase().includes(normalizedSearch) ||
        (g.description || "").toLowerCase().includes(normalizedSearch);
      const matchesPriority = priorityFilter === "all" || g.priority === priorityFilter;
      return matchesSearch && matchesPriority;
    });
  }, [goals, deferredSearchQuery, priorityFilter]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Welcome banner and Trigger */}
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-white/5 pb-6">
        <div>
          <h2 className="font-sans text-xl font-bold text-white uppercase tracking-tight">
            GUARDIAN COCKPIT
          </h2>
          <p className="font-serif italic text-xs text-white/60 mt-1">
            Proactive tracking, automated schedules, and cognitive intelligence aligned directly with your deadlines.
          </p>
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          {onLoadDemoData && (
            <button
              onClick={onLoadDemoData}
              className="flex items-center justify-center gap-1.5 rounded border border-emerald-500/25 bg-[#0F0F11] hover:bg-emerald-500 py-2.5 px-4 text-xs font-bold text-emerald-400 hover:text-black transition-all shadow active:scale-95 cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              Load Demo Data
            </button>
          )}

          <button
            onClick={onCreateGoal}
            className="flex items-center justify-center gap-1.5 rounded bg-emerald-500 hover:bg-emerald-400 py-2.5 px-4 text-xs font-bold text-black transition-all shadow active:scale-95 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Add New Goal
          </button>
        </div>
      </div>

      {/* KPI Stats widgets */}
      {stats && (
        <div className="mb-8 grid gap-4 grid-cols-2 lg:grid-cols-4">
          <div className="rounded border border-white/10 bg-[#0F0F11] p-5">
            <span className="font-mono text-[9px] uppercase tracking-wider text-white/40">Overall Productivity</span>
            <div className="mt-2.5 flex items-baseline justify-between">
              <div className="flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold text-emerald-400">{stats.overallProductivityScore}%</span>
                <Award className="h-4.5 w-4.5 text-emerald-400" />
              </div>
              {/* Custom SVG Mini Sparkline */}
              <svg className="h-6 w-16 text-emerald-500" viewBox="0 0 100 30" fill="none">
                <path
                  d="M 0 25 L 20 20 L 40 5 L 60 12 L 80 2 L 100 8"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div className="mt-2 text-white/50 font-sans text-[11px]">Completed subtask ratio</div>
          </div>

          <div className="rounded border border-white/10 bg-[#0F0F11] p-5">
            <span className="font-mono text-[9px] uppercase tracking-wider text-white/40">Active Goals</span>
            <div className="mt-2.5 flex items-baseline justify-between">
              <div className="flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold text-white">{stats.activeGoals}</span>
                <span className="font-sans text-xs text-white/45">/ {stats.totalGoals} total</span>
              </div>
              {/* Mini static bar indicators */}
              <div className="flex gap-1 h-4 items-end">
                <span className="w-1 bg-white/20 h-2 rounded-sm"></span>
                <span className="w-1 bg-white/40 h-3 rounded-sm"></span>
                <span className="w-1 bg-emerald-500 h-4 rounded-sm animate-pulse"></span>
              </div>
            </div>
            <div className="mt-2 text-white/50 font-sans text-[11px]">Targets in active progress</div>
          </div>

          <div className="rounded border border-white/10 bg-[#0F0F11] p-5">
            <span className="font-mono text-[9px] uppercase tracking-wider text-white/40">Active Risk Profile</span>
            <div className="mt-2.5 flex items-baseline justify-between text-rose-450 text-rose-400">
              <div className="flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold">{stats.riskBreakdown.high}</span>
                <span className="font-mono text-[9px] font-semibold uppercase tracking-widest">High-Risk</span>
              </div>
              <Flame className="h-4.5 w-4.5 animate-pulse" />
            </div>
            <div className="mt-2 text-white/50 font-sans text-[11px]">Slippage hazards flagged</div>
          </div>

          <div className="rounded border border-white/10 bg-[#0F0F11] p-5">
            <span className="font-mono text-[9px] uppercase tracking-wider text-white/40">AI Threat Warnings</span>
            <div className="mt-2.5 flex items-baseline justify-between text-amber-500">
              <div className="flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold">{stats.warningCount}</span>
                <AlertTriangle className="h-4.5 w-4.5" />
              </div>
              <div className="font-mono text-[8px] border border-amber-500/20 bg-amber-950/20 rounded px-1 text-amber-400">Neural Monitor</div>
            </div>
            <div className="mt-2 text-white/50 font-sans text-[11px]">Threat flags across pipelines</div>
          </div>
        </div>
      )}

      {/* Grid Layout of Bento Components */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column (Goals and Integrations) - span 8 */}
        <div className="lg:col-span-8 space-y-6">
          
          {/* Active Goals specification segment */}
          <div className="space-y-4">
            <h3 className="font-sans text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
              <Target className="h-4.5 w-4.5 text-emerald-400" />
              Active Target Roadmaps
            </h3>

            {/* Filters Bar */}
            <div className="flex flex-col sm:flex-row gap-3 items-center justify-between rounded bg-[#0F0F11] p-3 border border-white/10">
              <div className="relative w-full sm:max-w-xs">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-white/40" />
                <input
                  type="text"
                  placeholder="Search active roadmap goals..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full rounded border border-white/10 bg-black/40 py-1.5 pl-9 pr-4 font-sans text-xs text-white placeholder-white/30 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <span className="font-mono text-[10px] text-white/50 uppercase tracking-widest whitespace-nowrap">Filter Priority:</span>
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  className="w-full sm:w-auto rounded border border-white/10 bg-[#0A0A0B] py-1.5 px-3 font-mono text-[11px] text-white/70 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="all">ALL PRIORITIES</option>
                  <option value="urgent">URGENT</option>
                  <option value="high">HIGH</option>
                  <option value="medium">MEDIUM</option>
                  <option value="low">LOW</option>
                </select>
              </div>
            </div>

            {/* Goals Card/Grid */}
            {filteredGoals.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded border border-dashed border-white/10 bg-[#0F0F11]/20 p-12 text-center text-white/30">
                <Target className="h-8 w-8 text-white/20 mb-3.5" />
                <p className="font-sans text-xs font-bold text-white/80">No active goals found</p>
                <p className="font-sans text-[11px] text-white/50 mt-1 max-w-xs mb-4">
                  Launch a clean goal specification from the action bar and allow the Gemini agent to outline a roadmap, or load high-fidelity pre-populated demo data.
                </p>
              </div>
            ) : (
              <div className="grid gap-4">
                {filteredGoals.map((goal) => {
                  const subtasksDone = goal.subtasks.filter((s) => s.completed).length;
                  const subtasksTotal = goal.subtasks.length;
                  
                  return (
                    <div
                      key={goal.id}
                      onClick={() => onSelectGoal(goal.id)}
                      className="group relative cursor-pointer rounded border border-white/10 bg-[#0F0F11] p-5 transition-all duration-300 hover:border-emerald-500/30 hover:bg-neutral-900/30"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[8px] font-bold uppercase tracking-widest border ${
                                goal.priority === "urgent"
                                  ? "bg-rose-950/40 text-rose-400 border-rose-900/30"
                                  : goal.priority === "high"
                                  ? "bg-amber-950/40 text-amber-400 border-amber-900/30"
                                  : "bg-emerald-950/40 text-emerald-400 border-emerald-900/20"
                              }`}
                            >
                              {goal.priority}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[8px] tracking-widest uppercase border ${
                                HighOrMediumRisk(goal.riskLevel)
                                  ? "bg-rose-950/30 border-rose-900/30 text-rose-400"
                                  : "bg-white/5 border-white/10 text-white/40"
                              }`}
                            >
                              Risk: {goal.riskLevel}
                            </span>
                          </div>

                          <h3 className="mt-3 font-sans text-sm font-bold text-white group-hover:text-emerald-400 transition-colors flex items-center gap-1">
                            {goal.title}
                            <ChevronRight className="h-3.5 w-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-emerald-400" />
                          </h3>
                          <p className="mt-1 font-serif italic text-xs text-white/60 max-w-xl leading-relaxed">
                            {goal.goalSummary}
                          </p>
                        </div>

                        <div className="text-left sm:text-right flex-shrink-0">
                          <span className="font-mono text-[10px] text-white/40 flex items-center sm:justify-end gap-1">
                            <Calendar className="h-3.5 w-3.5" /> Due {goal.deadline}
                          </span>
                          
                          <div className="mt-3 font-mono text-[9px] uppercase tracking-widest text-emerald-400 bg-white/5 border border-white/10 rounded px-2.5 py-1 text-center inline-block">
                            Score: {goal.progressPercentage}%
                          </div>
                          <div className="mt-2 font-mono text-[9px] uppercase tracking-widest text-white/45">
                            Effort: <span className="text-white/70">{goal.estimatedEffortHours}h</span>
                          </div>
                          <a
                            href={googleCalendarDeadlineUrl(goal)}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(event) => event.stopPropagation()}
                            className="mt-2 flex items-center justify-center gap-1.5 rounded border border-white/10 bg-black/30 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-widest text-white/55 transition-all hover:border-emerald-500/40 hover:text-emerald-400"
                          >
                            <CalendarPlus className="h-3 w-3" />
                            Calendar
                          </a>
                        </div>
                      </div>

                      {/* Progress slider bar */}
                      <div className="mt-5 border-t border-white/5 pt-3.5 flex items-center justify-between">
                        <span className="font-mono text-[9px] text-white/40 uppercase tracking-wider">
                          Progress: <span className="font-semibold text-white/80">{subtasksDone}/{subtasksTotal} subtasks</span>
                        </span>
                        <div className="h-1 w-1/3 overflow-hidden rounded bg-white/10">
                          <div
                            className="h-full bg-emerald-500 transition-all duration-300"
                            style={{ width: `${goal.progressPercentage}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Inbox extractor panel */}
          <Suspense fallback={<WidgetSkeleton title="Loading Gmail extractor..." />}>
            <GmailExtractor
              hasGmailAccess={hasGmailAccess}
              onConnectGmail={onConnectGmail}
              isConnectingGmail={isConnectingGmail}
              connectError={gmailConnectError}
              onGoalCreated={onGoalCreated}
              googleAccessToken={googleAccessToken}
              userId={displayUserId}
            />
          </Suspense>

          {/* Billing management panel */}
          <Suspense fallback={<WidgetSkeleton title="Loading billing commitments..." />}>
            <BillingWidget
              userId={displayUserId}
              initialBilling={billing}
              onRefreshStats={onRefreshBilling}
            />
          </Suspense>
        </div>

        {/* Right Column (Intelligent Schedule & Stats) - span 4 */}
        <div className="lg:col-span-4 space-y-6">
          {/* Voice Assistant */}
          <Suspense fallback={<WidgetSkeleton title="Loading AI command processor..." />}>
            <VoiceAssistant
              goals={goals}
              billing={billing}
              userId={displayUserId}
            />
          </Suspense>

          {/* Calendar Sync & Preview widget */}
          <Suspense fallback={<WidgetSkeleton title="Loading schedule center..." />}>
            <CalendarWidget
              goals={goals}
              billing={billing}
              onSyncGoogleCalendar={onSyncGoogleCalendar}
              isSyncing={isSyncing}
              isWorkspaceConnected={isWorkspaceConnected}
              syncError={syncError}
              calendarEvents={calendarEvents}
            />
          </Suspense>

          {/* Habits & Memory tracker */}
          <Suspense fallback={<WidgetSkeleton title="Loading habit tracker..." />}>
            <HabitTracker
              profile={profile}
            />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

function HighOrMediumRisk(risk: string) {
  return risk === "high" || risk === "medium" ? risk : "";
}

function WidgetSkeleton({ title }: { title: string }) {
  return (
    <div className="rounded border border-white/10 bg-[#0F0F11] p-5">
      <div className="mb-4 h-3 w-32 animate-pulse rounded bg-white/10" />
      <div className="space-y-2">
        <div className="h-8 animate-pulse rounded bg-white/5" />
        <div className="h-8 animate-pulse rounded bg-white/5" />
      </div>
      <p className="mt-3 font-mono text-[9px] uppercase tracking-widest text-white/35">{title}</p>
    </div>
  );
}
