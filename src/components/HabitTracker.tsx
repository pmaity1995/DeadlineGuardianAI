import React from "react";
import { Award, Calendar, Layers, Activity, Sparkles, TrendingUp } from "lucide-react";
import { UserProfile } from "../types";

interface HabitTrackerProps {
  profile: UserProfile | null;
}

export default function HabitTracker({ profile }: HabitTrackerProps) {
  // Safe default values
  const skills = profile?.skills || [
    { name: "React Layouts", level: 2, xp: 240 },
    { name: "TypeScript Safetey", level: 1, xp: 90 },
    { name: "Full-Stack Express", level: 1, xp: 40 },
    { name: "Gemini Model APIs", level: 1, xp: 10 }
  ];

  const history = profile?.productivityHistory || [
    { date: "2026-06-19", score: 65 },
    { date: "2026-06-20", score: 70 },
    { date: "2026-06-21", score: 85 },
    { date: "2026-06-22", score: 80 },
    { date: "2026-06-23", score: 95 }
  ];

  // Learning heatmap: generate a mock array of 28 blocks for the grid with varying opacity representing score levels
  const heatmapDays = Array.from({ length: 28 }, (_, index) => {
    const dayOffset = 27 - index;
    const d = new Date();
    d.setDate(d.getDate() - dayOffset);
    const dateStr = d.toISOString().split("T")[0];
    
    // Find matching date in history or pick a pseudo-random score
    const matching = history.find((h) => h.date === dateStr);
    const score = matching ? matching.score : Math.floor(Math.random() * 45) + 30; // 30-75 as default
    
    // Determine level color intensity
    let bgClass = "bg-white/5";
    if (score >= 90) bgClass = "bg-emerald-500";
    else if (score >= 75) bgClass = "bg-emerald-650 bg-emerald-600";
    else if (score >= 50) bgClass = "bg-emerald-800";
    else if (score >= 30) bgClass = "bg-emerald-950";

    return {
      date: dateStr,
      score,
      bgClass
    };
  });

  return (
    <div className="rounded border border-white/10 bg-[#0F0F11] p-5">
      <div className="flex items-center justify-between border-b border-white/5 pb-3 mb-4">
        <h3 className="font-sans text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5 text-emerald-400">
          <Activity className="h-4 w-4" />
          AI Memory & Habits
        </h3>
        <span className="font-mono text-[8px] text-white/40 uppercase tracking-widest flex items-center gap-1">
          <TrendingUp className="h-2.5 w-2.5" /> Stable growth
        </span>
      </div>

      <div className="space-y-4">
        {/* Heatmap Section */}
        <div>
          <div className="flex justify-between items-center mb-1.5">
            <span className="font-mono text-[9px] text-white/40 uppercase tracking-wider">Productivity Grid (Last 28 Days)</span>
            <span className="font-mono text-[8px] text-emerald-400 font-bold uppercase">Grid Score: 84%</span>
          </div>
          
          <div className="grid grid-cols-7 gap-1.5 p-2 bg-black/40 rounded border border-white/5">
            {heatmapDays.map((day, idx) => (
              <div
                key={idx}
                className={`aspect-square rounded-sm ${day.bgClass} hover:ring-1 hover:ring-white transition-all cursor-crosshair`}
                title={`${day.date}: ${day.score}% intensity`}
              />
            ))}
          </div>
          <div className="flex justify-between font-mono text-[7px] text-white/30 uppercase mt-1">
            <span>28 Days Ago</span>
            <span>Today</span>
          </div>
        </div>

        {/* Cognitive Skill Bars */}
        <div>
          <span className="block font-mono text-[9px] text-white/40 uppercase tracking-wider mb-2">Cognitive Skill Proficiencies</span>
          <div className="space-y-3.5 bg-black/20 p-3 rounded border border-white/5">
            {skills.map((skill, sIdx) => {
              const maxXP = skill.level * 100 + 100;
              const percentage = Math.min(100, Math.round((skill.xp / maxXP) * 100));
              return (
                <div key={sIdx}>
                  <div className="flex justify-between font-sans text-[11px] mb-1">
                    <span className="font-bold text-white/95">{skill.name}</span>
                    <span className="font-mono text-[9px] text-emerald-400 uppercase tracking-widest">
                      Level {skill.level} <span className="text-white/30">({skill.xp}/{maxXP} XP)</span>
                    </span>
                  </div>
                  <div className="h-1 rounded bg-white/5 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded transition-all duration-500"
                      style={{ width: `${percentage}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Growth timeline */}
        <div>
          <span className="block font-mono text-[9px] text-white/40 uppercase tracking-wider mb-2">Memory Node Log</span>
          <div className="space-y-2 max-h-32 overflow-y-auto pr-1">
            <div className="relative pl-4 border-l border-white/15 pb-2">
              <div className="absolute left-[-4.5px] top-1.5 h-2 w-2 rounded-full bg-emerald-400" />
              <p className="font-sans text-[10px] text-white/80 font-medium">Acquired Gemini Model APIs Milestone</p>
              <span className="font-mono text-[8px] text-white/30 uppercase">Completed AI Replan subtask • +10 XP</span>
            </div>
            <div className="relative pl-4 border-l border-white/15 pb-2">
              <div className="absolute left-[-4.5px] top-1.5 h-2 w-2 rounded-full bg-white/20" />
              <p className="font-sans text-[10px] text-white/80 font-medium">Earned +50 XP in TypeScript Safety</p>
              <span className="font-mono text-[8px] text-white/30 uppercase">Completed schema adjustments • +50 XP</span>
            </div>
            <div className="relative pl-4 border-l border-white/15">
              <div className="absolute left-[-4.5px] top-1.5 h-2 w-2 rounded-full bg-white/20" />
              <p className="font-sans text-[10px] text-white/80 font-medium">Initiated React layouts track</p>
              <span className="font-mono text-[8px] text-white/30 uppercase">Set up landing widgets • +35 XP</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
