import React, { useState, useEffect, useRef } from "react";
import { Shield, Bell, LogOut, Award, Flame, CheckCircle2, AlertTriangle, X, User, Sparkles, Calendar, CreditCard } from "lucide-react";
import { MockNotification } from "../types";
import InitialsAvatar from "./InitialsAvatar";

interface HeaderProps {
  user: { name: string; email: string; photoURL?: string } | null;
  onLogout: () => void;
  productivityScore: number;
  notifications: MockNotification[];
  onMarkNotificationRead: (id: string) => void;
  onClearNotifications: () => void;
  onMarkAllNotificationsRead: () => void;
  onNavigate: (view: string) => void;
}

export default function Header({
  user,
  onLogout,
  productivityScore,
  notifications,
  onMarkNotificationRead,
  onClearNotifications,
  onMarkAllNotificationsRead,
  onNavigate,
}: HeaderProps) {
  const [showNotificationDropdown, setShowNotificationDropdown] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const dropdownRef = useRef<HTMLDivElement>(null);
  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowNotificationDropdown(false);
      }
    }
    if (showNotificationDropdown) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [showNotificationDropdown]);

  // Filter notifications based on active category
  const filteredNotifications = notifications.filter((n) => {
    if (activeCategory === "all") return true;
    if (activeCategory === "warning") return n.type === "warning";
    if (activeCategory === "missed") return n.type === "missed" || n.type === "focus";
    if (activeCategory === "recommendation") return n.type === "recommendation";
    if (activeCategory === "calendar") return n.type === "calendar";
    if (activeCategory === "billing") return n.type === "billing";
    return true;
  });

  const getCategoryUnreadCount = (cat: string) => {
    return notifications.filter((n) => {
      if (n.read) return false;
      if (cat === "warning") return n.type === "warning";
      if (cat === "missed") return n.type === "missed" || n.type === "focus";
      if (cat === "recommendation") return n.type === "recommendation";
      if (cat === "calendar") return n.type === "calendar";
      if (cat === "billing") return n.type === "billing";
      return false;
    }).length;
  };

  return (
    <header className="sticky top-0 z-50 w-full border-b border-white/10 bg-[#0F0F11] backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Brand Logo */}
        <div className="flex items-center gap-3 cursor-pointer" onClick={() => onNavigate("dashboard")}>
          <div className="flex h-8 w-8 items-center justify-center rounded bg-emerald-500 text-black font-extrabold shadow-sm">
            <Shield className="h-4.5 w-4.5" id="brand-logo-icon" />
          </div>
          <div>
            <h1 className="font-sans text-sm font-bold tracking-tight text-white uppercase">
              DEADLINE GUARDIAN <span className="text-emerald-500">AI</span>
            </h1>
            <p className="font-mono text-[8px] uppercase tracking-widest text-white/40">
              Sophisticated Dark Agent
            </p>
          </div>
        </div>

        {/* Action Widgets & User Profile */}
        <div className="flex items-center gap-6">
          {/* Productivity Score Badge */}
          {user && (
            <div className="hidden flex-col items-end sm:flex">
              <span className="text-[9px] uppercase tracking-widest text-white/40 font-mono">
                Productivity Score
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-bold text-emerald-450 text-emerald-400">
                  {productivityScore}%
                </span>
                <div className="h-1.5 w-16 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-500"
                    style={{ width: `${productivityScore}%` }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Notification Bell with Dropdown */}
          {user && (
            <div className="relative" ref={dropdownRef}>
              <button
                id="bell-notification-trigger"
                onClick={() => setShowNotificationDropdown(!showNotificationDropdown)}
                className="relative flex h-9 w-9 items-center justify-center rounded border border-white/10 bg-white/5 text-white/70 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <Bell className="h-4.5 w-4.5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-emerald-500 font-mono text-[9px] font-bold text-black ring-1 ring-[#0F0F11]">
                    {unreadCount}
                  </span>
                )}
              </button>

              {showNotificationDropdown && (
                <div className="absolute right-0 mt-3 w-80 rounded-xl border border-white/10 bg-[#0F0F11] p-4 shadow-2xl ring-1 ring-white/5 animate-in fade-in slide-in-from-top-3 z-50">
                  <div className="mb-3 flex items-center justify-between border-b border-white/5 pb-2">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-white/60">
                      Alerts ({unreadCount})
                    </span>
                    <div className="flex items-center gap-2.5">
                      {unreadCount > 0 && (
                        <button
                          onClick={onMarkAllNotificationsRead}
                          className="font-mono text-[9px] text-[#888] hover:text-emerald-450 cursor-pointer"
                        >
                          Mark All Read
                        </button>
                      )}
                      {notifications.length > 0 && (
                        <button
                          onClick={onClearNotifications}
                          className="font-mono text-[9px] text-[#888] hover:text-emerald-450 cursor-pointer"
                        >
                          Clear All
                        </button>
                      )}
                      <button
                        onClick={() => setShowNotificationDropdown(false)}
                        className="rounded p-1 text-white/40 hover:bg-white/5 hover:text-white cursor-pointer"
                        title="Close notifications"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Notification Category Tabs */}
                  <div className="flex gap-1 overflow-x-auto pb-2 mb-2 border-b border-white/5 scrollbar-thin">
                    {[
                      { id: "all", label: "All", count: unreadCount },
                      { id: "warning", label: "Deadlines", count: getCategoryUnreadCount("warning") },
                      { id: "missed", label: "Risk", count: getCategoryUnreadCount("missed") },
                      { id: "recommendation", label: "AI", count: getCategoryUnreadCount("recommendation") },
                      { id: "calendar", label: "Calendar", count: getCategoryUnreadCount("calendar") },
                      { id: "billing", label: "Billing", count: getCategoryUnreadCount("billing") }
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        onClick={() => setActiveCategory(tab.id)}
                        className={`flex-shrink-0 font-mono text-[8px] uppercase tracking-wider px-2 py-0.5 rounded transition-all cursor-pointer ${
                          activeCategory === tab.id
                            ? "bg-emerald-500 text-black font-bold"
                            : "bg-white/5 text-white/60 hover:bg-white/10"
                        }`}
                      >
                        {tab.label} {tab.count > 0 && `(${tab.count})`}
                      </button>
                    ))}
                  </div>

                  <div className="max-h-64 space-y-2 overflow-y-auto">
                    {filteredNotifications.length === 0 ? (
                      <p className="py-6 text-center font-sans text-xs text-white/40">
                        No category alerts. Guardian is status-green!
                      </p>
                    ) : (
                      filteredNotifications.map((notif) => {
                        let Icon = CheckCircle2;
                        let iconColor = "text-emerald-400";
                        if (notif.type === "warning") {
                          Icon = AlertTriangle;
                          iconColor = "text-amber-500";
                        } else if (notif.type === "focus" || notif.type === "missed") {
                          Icon = Flame;
                          iconColor = "text-red-400";
                        } else if (notif.type === "recommendation") {
                          Icon = Sparkles;
                          iconColor = "text-purple-400";
                        } else if (notif.type === "calendar") {
                          Icon = Calendar;
                          iconColor = "text-sky-400";
                        } else if (notif.type === "billing") {
                          Icon = CreditCard;
                          iconColor = "text-amber-400";
                        }
                        return (
                          <div
                            key={notif.id}
                            onClick={() => onMarkNotificationRead(notif.id)}
                            className={`flex cursor-pointer items-start gap-2.5 rounded p-2.5 transition-colors ${
                              notif.read ? "bg-transparent opacity-40" : "bg-white/5 hover:bg-white/10"
                            }`}
                          >
                            <Icon className={`mt-0.5 h-3.5 w-3.5 flex-shrink-0 ${iconColor}`} />
                            <div className="flex-1">
                              <p className="font-sans text-xs text-white/80">
                                {notif.message}
                              </p>
                              <span className="font-mono text-[8px] text-white/30">
                                {notif.timestamp}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* User Profile / Logout */}
          {user && (
            <div className="flex items-center gap-3">
              <div
                className="flex items-center gap-2 cursor-pointer hover:opacity-85 transition-opacity"
                onClick={() => onNavigate("profile")}
                title="View secure profile roadmaps"
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.name}
                    className="h-8 w-8 rounded-full border border-white/10 object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <InitialsAvatar name={user.name} size="sm" />
                )}
                <span className="hidden font-sans text-xs font-semibold text-white/80 md:inline">
                  {user.name.split(" ")[0]}
                </span>
              </div>

              <button
                onClick={() => onNavigate("profile")}
                className="flex h-8 items-center justify-center gap-1 font-mono text-[9px] uppercase border border-white/5 bg-white/2 px-2 rounded hover:bg-white/5 cursor-pointer text-white/50 hover:text-white"
              >
                <User className="h-3 w-3" />
                Profile
              </button>

              <button
                onClick={onLogout}
                className="flex h-8 items-center justify-center gap-1.5 rounded border border-white/10 bg-white/5 px-2.5 text-xs text-white/60 hover:bg-white/10 hover:text-white transition-all cursor-pointer"
              >
                <LogOut className="h-3 w-3 text-white/50" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

