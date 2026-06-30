import { DailyPlanItem, Goal } from "../types";

const compactDate = (value: string) => value.replaceAll("-", "");

const addDays = (value: string, days: number) => {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().split("T")[0];
};

const timedValue = (date: string, hour: number) => {
  const normalizedHour = String(Math.max(0, Math.min(23, hour))).padStart(2, "0");
  return `${compactDate(date)}T${normalizedHour}0000`;
};

const buildGoogleCalendarUrl = (params: {
  title: string;
  details: string;
  start: string;
  end: string;
}) => {
  const search = new URLSearchParams({
    action: "TEMPLATE",
    text: params.title,
    details: params.details,
    dates: `${params.start}/${params.end}`
  });

  return `https://calendar.google.com/calendar/render?${search.toString()}`;
};

const goalDetails = (goal: Goal) => [
  goal.goalSummary,
  "",
  `Priority: ${goal.priority}`,
  `Risk: ${goal.riskLevel}`,
  `Next best action: ${goal.nextBestAction}`
].join("\n");

export const googleCalendarDeadlineUrl = (goal: Goal) => {
  const nextDay = addDays(goal.deadline, 1);
  return buildGoogleCalendarUrl({
    title: `Deadline: ${goal.title}`,
    details: goalDetails(goal),
    start: compactDate(goal.deadline),
    end: compactDate(nextDay)
  });
};

export const googleCalendarFocusUrl = (goal: Goal, item: DailyPlanItem) => {
  const duration = Math.max(1, Math.ceil(Number(item.durationHours) || 1));
  return buildGoogleCalendarUrl({
    title: `Focus: ${item.task}`,
    details: `${goalDetails(goal)}\n\nScheduled by Deadline Guardian AI.`,
    start: timedValue(item.date, 9),
    end: timedValue(item.date, 9 + duration)
  });
};

export const nextCalendarFocus = (goal: Goal) => {
  const today = new Date().toISOString().split("T")[0];
  return goal.dailyPlan.find((item) => item.date >= today) || goal.dailyPlan[0] || null;
};
