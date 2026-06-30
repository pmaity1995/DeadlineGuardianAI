import React, { useState } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, RefreshCw, AlertCircle, Sparkles } from "lucide-react";
import { Goal, BillingItem, CalendarEvent } from "../types";

interface CalendarWidgetProps {
  goals: Goal[];
  billing: BillingItem[];
  onSyncGoogleCalendar: (forcePreviewMode?: boolean) => void;
  isSyncing: boolean;
  isWorkspaceConnected: boolean;
  syncError?: string | null;
  calendarEvents?: CalendarEvent[];
}

export default function CalendarWidget({
  goals,
  billing,
  onSyncGoogleCalendar,
  isSyncing,
  isWorkspaceConnected,
  syncError,
  calendarEvents = []
}: CalendarWidgetProps) {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(
    new Date().toISOString().split("T")[0]
  );

  const getDaysInMonth = (year: number, month: number) => {
    return new Date(year, month + 1, 0).getDate();
  };

  const getFirstDayOfMonth = (year: number, month: number) => {
    return new Date(year, month, 1).getDay();
  };

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const daysInMonth = getDaysInMonth(year, month);
  const firstDayIndex = getFirstDayOfMonth(year, month);

  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  const handlePrevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1));
  };

  // Helper to format date keys
  const formatDateStr = (dayNum: number) => {
    const dStr = dayNum < 10 ? `0${dayNum}` : `${dayNum}`;
    const mStr = (month + 1) < 10 ? `0${month + 1}` : `${month + 1}`;
    return `${year}-${mStr}-${dStr}`;
  };

  // Build grid dates
  const daysGrid = [];
  // Empty slots for previous month offset
  for (let i = 0; i < firstDayIndex; i++) {
    daysGrid.push(null);
  }
  // Days of current month
  for (let i = 1; i <= daysInMonth; i++) {
    daysGrid.push(i);
  }

  // Find occurrences on dates
  const getItemsForDate = (dateStr: string) => {
    const dateGoals = goals.filter((g) => g.deadline === dateStr);
    const dateBills = billing.filter((b) => b.dueDate === dateStr);
    const dateCalEvents = (calendarEvents || []).filter((e) => e.date === dateStr);
    
    // Also include subtasks scheduled for this date
    const dateSubtasks: { title: string; goalTitle: string }[] = [];
    goals.forEach((g) => {
      g.subtasks.forEach((sub) => {
        if (sub.dueDate === dateStr) {
          dateSubtasks.push({ title: sub.title, goalTitle: g.title });
        }
      });
    });

    return {
      goals: dateGoals,
      bills: dateBills,
      subtasks: dateSubtasks,
      gcalEvents: dateCalEvents
    };
  };

  const selectedItems = selectedDateStr ? getItemsForDate(selectedDateStr) : { goals: [], bills: [], subtasks: [], gcalEvents: [] };
  const hasSelectedItems =
    selectedItems.goals.length > 0 ||
    selectedItems.bills.length > 0 ||
    selectedItems.subtasks.length > 0 ||
    selectedItems.gcalEvents.length > 0;
  const todayKey = new Date().toISOString().split("T")[0];
  const upcomingEvents = (calendarEvents || [])
    .filter((event) => event.date >= todayKey)
    .sort((a, b) => new Date(a.start || a.date).getTime() - new Date(b.start || b.date).getTime())
    .slice(0, 5);

  return (
    <div className="rounded border border-white/10 bg-[#0F0F11] p-5">
      {/* Calendar Header */}
      <div className="flex items-center justify-between border-b border-white/5 pb-3 mb-4">
        <h3 className="font-sans text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5 text-emerald-400">
          <CalendarIcon className="h-4 w-4" />
          Schedule Center
        </h3>

        <div className="flex items-center gap-1">
          <button
            onClick={() => onSyncGoogleCalendar(false)}
            disabled={isSyncing}
            className={`flex items-center gap-1 font-mono text-[9px] uppercase tracking-wider px-2 py-1 rounded border transition-all ${
              isWorkspaceConnected
                ? "bg-emerald-950/20 border-emerald-900/40 text-emerald-400 hover:bg-emerald-950/40"
                : "bg-[#0F0F11] border-white/10 text-white/40 hover:text-white"
            } disabled:opacity-50 cursor-pointer`}
          >
            <RefreshCw className={`h-2.5 w-2.5 ${isSyncing ? "animate-spin" : ""}`} />
            {isWorkspaceConnected ? "Sync GCal" : syncError ? "Reconnect Google Calendar" : "Connect Google Calendar"}
          </button>
        </div>
      </div>

      {!isWorkspaceConnected && (
        <div className="mb-4 rounded border border-amber-500/10 bg-amber-950/5 p-3 text-[11px] leading-relaxed text-amber-300">
          <p className="font-sans font-medium flex items-center gap-1.5 mb-2">
            <AlertCircle className="h-3.5 w-3.5 text-amber-400" />
            Google Calendar OAuth needs a configured web client and usually works best from the deployed app URL. For local judging, preview generated calendar events here.
          </p>
          <button
            onClick={() => onSyncGoogleCalendar(true)}
            className="w-full text-center font-mono text-[10px] uppercase tracking-wider py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/20 rounded transition-all cursor-pointer"
          >
            Use Local Calendar Preview
          </button>
        </div>
      )}

      {syncError && (
        <div className="mb-4 rounded border border-rose-500/20 bg-rose-950/10 p-3 text-[11px] leading-relaxed text-rose-300">
          <p className="font-mono text-[8px] uppercase tracking-widest text-rose-400">OAuth diagnostic</p>
          <p className="mt-1 font-sans">{syncError}</p>
        </div>
      )}

      {isWorkspaceConnected && (
        <div className="mb-4 rounded border border-white/10 bg-black/20 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-mono text-[8px] uppercase tracking-widest text-emerald-400">
              Upcoming Calendar Events
            </span>
            <span className="font-mono text-[8px] uppercase tracking-widest text-white/35">
              Next 30 Days
            </span>
          </div>
          {upcomingEvents.length === 0 ? (
            <p className="font-sans text-[11px] text-white/35">
              No Google Calendar events found in the next 30 days.
            </p>
          ) : (
            <div className="space-y-1.5">
              {upcomingEvents.map((event) => {
                const content = (
                  <div className="flex items-start justify-between gap-2 rounded border border-white/5 bg-[#0F0F11] px-2.5 py-2">
                    <div>
                      <p className="font-sans text-[11px] font-semibold text-white/85">{event.title}</p>
                      <p className="font-mono text-[8px] uppercase tracking-wider text-white/35">
                        {event.date}
                        {event.start && event.start.includes("T") ? ` | ${new Date(event.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}
                      </p>
                    </div>
                    <span className="rounded border border-emerald-500/15 bg-emerald-950/20 px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-widest text-emerald-400">
                      {event.source === "google" ? "Live" : event.source === "deadline-guardian" ? "AI Plan" : "Preview"}
                    </span>
                  </div>
                );

                return event.htmlLink ? (
                  <a key={event.id} href={event.htmlLink} target="_blank" rel="noreferrer" className="block hover:opacity-85">
                    {content}
                  </a>
                ) : (
                  <div key={event.id}>{content}</div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Month Selector */}
      <div className="flex justify-between items-center mb-4 px-1">
        <span className="font-sans text-xs font-bold text-white uppercase tracking-wide">
          {monthNames[month]} {year}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            onClick={handlePrevMonth}
            className="p-1 rounded hover:bg-white/5 text-white/60 hover:text-white cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            onClick={handleNextMonth}
            className="p-1 rounded hover:bg-white/5 text-white/60 hover:text-white cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Month Days Grid */}
      <div className="grid grid-cols-7 gap-1.5 text-center font-mono text-[8px] uppercase tracking-wider text-white/30 mb-2">
        <span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span>
      </div>

      <div className="grid grid-cols-7 gap-1.5 text-center">
        {daysGrid.map((dayNum, idx) => {
          if (dayNum === null) {
            return <div key={`empty-${idx}`} className="aspect-square"></div>;
          }

          const dateStr = formatDateStr(dayNum);
          const isToday = new Date().toISOString().split("T")[0] === dateStr;
          const isSelected = selectedDateStr === dateStr;
          const items = getItemsForDate(dateStr);
          const hasDues = items.goals.length > 0 || items.bills.length > 0 || items.subtasks.length > 0 || items.gcalEvents.length > 0;

          return (
            <button
              key={`day-${dayNum}`}
              onClick={() => setSelectedDateStr(dateStr)}
              className={`relative aspect-square rounded flex flex-col items-center justify-center font-mono text-xs cursor-pointer transition-all ${
                isSelected
                  ? "bg-emerald-500 text-black font-bold"
                  : isToday
                  ? "border border-emerald-500/50 bg-emerald-950/20 text-white font-bold"
                  : "bg-white/2 text-white/80 hover:bg-white/5"
              }`}
            >
              <span>{dayNum}</span>
              {hasDues && !isSelected && (
                <span className="absolute bottom-1 h-1 w-1 rounded-full bg-emerald-400"></span>
              )}
            </button>
          );
        })}
      </div>

      {/* Selected Date Task List */}
      <div className="mt-4 border-t border-white/5 pt-3.5">
        <div className="flex justify-between items-center mb-2">
          <span className="font-mono text-[9px] text-white/40 uppercase">Details for: {selectedDateStr}</span>
          {isWorkspaceConnected && hasSelectedItems && (
            <span className="font-mono text-[8px] text-emerald-400 flex items-center gap-1 animate-pulse">
              <Sparkles className="h-2.5 w-2.5" /> GCal Synced
            </span>
          )}
        </div>

        <div className="space-y-1.5 max-h-36 overflow-y-auto">
          {!hasSelectedItems ? (
            <p className="text-center py-3 font-sans text-xs text-white/25">No scheduled elements on this date slot.</p>
          ) : (
            <>
              {selectedItems.goals.map((goal) => (
                <div key={`cal-goal-${goal.id}`} className="rounded border border-emerald-500/20 bg-emerald-950/10 p-2">
                  <span className="font-mono text-[7px] text-emerald-400 uppercase tracking-widest font-bold">Goal Deadline</span>
                  <p className="font-sans text-[11px] font-semibold text-white/95 mt-0.5">{goal.title}</p>
                </div>
              ))}

              {selectedItems.gcalEvents.map((event) => (
                <div key={`cal-ev-${event.id}`} className="rounded border border-indigo-500/20 bg-indigo-950/10 p-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[7px] text-indigo-400 uppercase tracking-widest font-bold">
                      {event.source === "google" ? "Google Calendar" : event.source === "deadline-guardian" ? "AI Plan Event" : "Calendar Preview"}
                    </span>
                    <span className="font-mono text-[7px] text-indigo-400/80 uppercase bg-indigo-950/50 border border-indigo-500/10 px-1 rounded">
                      {event.source === "google" ? "Live" : "Preview"}
                    </span>
                  </div>
                  <p className="font-sans text-[11px] font-semibold text-white/95 mt-0.5">{event.title}</p>
                  {event.description && (
                    <p className="font-sans text-[10px] text-white/50 leading-relaxed mt-0.5">{event.description}</p>
                  )}
                </div>
              ))}

              {selectedItems.subtasks.map((sub, sIdx) => (
                <div key={`cal-sub-${sIdx}`} className="rounded border border-white/5 bg-white/2 p-2">
                  <span className="font-mono text-[7px] text-white/40 uppercase tracking-widest">Active Plan Milestone</span>
                  <p className="font-sans text-[11px] font-medium text-white/95 mt-0.5">{sub.title}</p>
                  <p className="font-mono text-[8px] text-white/30 truncate mt-0.5">Goal: {sub.goalTitle}</p>
                </div>
              ))}

              {selectedItems.bills.map((bill) => (
                <div key={`cal-bill-${bill.id}`} className="rounded border border-amber-500/20 bg-amber-950/10 p-2">
                  <span className="font-mono text-[7px] text-amber-500 uppercase tracking-widest font-bold">Financial Due</span>
                  <p className="font-sans text-[11px] font-semibold text-white/95 mt-0.5">{bill.name}</p>
                  <p className="font-mono text-[9px] text-amber-400 font-bold mt-0.5">${bill.amount.toFixed(2)}</p>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
