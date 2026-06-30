import React from "react";

interface InitialsAvatarProps {
  name: string;
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
}

export default function InitialsAvatar({ name, className = "", size = "md" }: InitialsAvatarProps) {
  const getInitials = (fullName: string) => {
    if (!fullName) return "";
    const parts = fullName.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
    }
    return fullName.trim().charAt(0).toUpperCase();
  };

  const getBackgroundColor = (fullName: string) => {
    if (!fullName) return "bg-emerald-500 text-black";
    const colors = [
      "bg-emerald-500 text-black",
      "bg-amber-500 text-black",
      "bg-sky-500 text-black",
      "bg-indigo-500 text-white",
      "bg-rose-500 text-white",
      "bg-purple-500 text-white",
      "bg-teal-500 text-black",
      "bg-fuchsia-500 text-white",
    ];
    let hash = 0;
    for (let i = 0; i < fullName.length; i++) {
      hash = fullName.charCodeAt(i) + ((hash << 5) - hash);
    }
    const index = Math.abs(hash) % colors.length;
    return colors[index];
  };

  const sizeClasses = {
    sm: "h-8 w-8 text-xs font-semibold",
    md: "h-10 w-10 text-sm font-bold",
    lg: "h-12 w-12 text-base font-extrabold",
    xl: "h-24 w-24 text-2xl font-black",
  };

  return (
    <div
      className={`flex items-center justify-center rounded-full shrink-0 border border-white/10 ${sizeClasses[size]} ${getBackgroundColor(name)} ${className}`}
    >
      {getInitials(name)}
    </div>
  );
}
