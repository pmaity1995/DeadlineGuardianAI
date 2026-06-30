export interface Subtask {
  id: string;
  title: string;
  description: string;
  dueDate: string;
  estimatedHours: number;
  completed: boolean;
  completedAt?: string;
}

export interface DailyPlanItem {
  date: string;
  task: string;
  durationHours: number;
}

export interface Goal {
  id: string;
  userId: string;
  title: string;
  deadline: string;
  difficulty: "low" | "medium" | "high";
  availableHoursPerDay: number;
  description: string;
  
  // AI-generated plan
  goalSummary: string;
  priority: "low" | "medium" | "high" | "urgent";
  riskLevel: "low" | "medium" | "high";
  estimatedEffortHours: number;
  subtasks: Subtask[];
  dailyPlan: DailyPlanItem[];
  warnings: string[];
  nextBestAction: string;

  // Stats / tracking
  progressPercentage: number; // completed subtasks / total subtasks * 100
  productivityScore: number;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardStats {
  totalGoals: number;
  activeGoals: number;
  completedGoals: number;
  overallProductivityScore: number;
  riskBreakdown: {
    low: number;
    medium: number;
    high: number;
  };
  priorityBreakdown: {
    low: number;
    medium: number;
    high: number;
    urgent: number;
  };
  warningCount: number;
}

export interface MockNotification {
  id: string;
  type: "warning" | "focus" | "missed" | "calendar" | "billing" | "recommendation";
  message: string;
  timestamp: string;
  read: boolean;
}

export interface UserProfile {
  name: string;
  email: string;
  photoURL?: string;
  jobTitle?: string;
  careerGoal?: string;
  timezone?: string;
  preferredWorkingHours?: string;
  skills: { name: string; level: number; xp: number }[];
  productivityHistory: { date: string; score: number }[];
}

export interface BillingItem {
  id: string;
  userId: string;
  name: string;
  category: "subscription" | "utility" | "rent" | "emi" | "other";
  amount: number;
  dueDate: string;
  paid: boolean;
  recurring: "monthly" | "yearly" | "once";
}

export interface CalendarEvent {
  id: string;
  title: string;
  description?: string;
  date: string; // YYYY-MM-DD
  start?: string;
  end?: string;
  allDay?: boolean;
  htmlLink?: string;
  source: "google" | "simulated" | "deadline-guardian";
}
