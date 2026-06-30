import React, { useState } from "react";
import { Mail, Sparkles, Plus, CheckCircle, ShieldAlert, BadgeInfo } from "lucide-react";
import { Goal } from "../types";
import { authFetch } from "../api";
import { saveFirestoreGmailTasks } from "../firestoreGmailTasks";

interface GmailExtractorProps {
  hasGmailAccess: boolean;
  onConnectGmail: () => Promise<string | null>;
  isConnectingGmail?: boolean;
  connectError?: string | null;
  onGoalCreated: (newGoal: Goal) => void;
  googleAccessToken?: string | null;
  userId: string;
}

export default function GmailExtractor({
  hasGmailAccess,
  onConnectGmail,
  isConnectingGmail = false,
  connectError,
  onGoalCreated,
  googleAccessToken,
  userId
}: GmailExtractorProps) {
  const [extracting, setExtracting] = useState(false);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [importedIds, setImportedIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<string | null>(null);

  const handleScanInbox = async () => {
    setExtracting(true);
    setError(null);
    setSource(null);
    try {
      let token = hasGmailAccess ? googleAccessToken || "" : "";
      if (!token) {
        setError("Connect Gmail to extract deadline-related tasks.");
        token = await onConnectGmail() || "";
      }

      if (!token) {
        setError("Connect Gmail to extract deadline-related tasks.");
        setExtracting(false);
        return;
      }
      
      const res = await authFetch("/api/gmail/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessToken: token, userId })
      });

      if (res.ok) {
        const data = await res.json();
        const extracted = data.extracted || [];
        setCandidates(extracted);
        setSource(data.source || (token ? "Gmail Live" : "Local Preview"));
        if (extracted.length > 0) {
          await saveFirestoreGmailTasks(userId, extracted).catch((saveError) => {
            console.error("Failed to save extracted Gmail summaries to Firestore", saveError);
          });
        }
      } else {
        const data = await res.json().catch(() => ({}));
        console.error("Gmail extraction API error:", data);
        setError(
          data.code === "gmail.missing_access_token" || res.status === 400 || res.status === 401 || res.status === 403
            ? "Connect Gmail to extract deadline-related tasks."
            : data.error || "Gmail extraction failed. Check dev console for details."
        );
      }
    } catch (err) {
      console.error("Gmail extraction client error:", err);
      setError(err instanceof Error ? err.message : "Network or parsing failure. Please try again.");
    } finally {
      setExtracting(false);
    }
  };

  const handleDeployCandidate = async (candidate: any, index: number) => {
    try {
      const payload = {
        userId: userId,
        title: candidate.title,
        deadline: candidate.deadline,
        difficulty: candidate.difficulty || "medium",
        availableHoursPerDay: 4,
        description: candidate.description
      };

      const res = await authFetch(`/api/users/${encodeURIComponent(userId)}/goals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const newGoal = await res.json();
        onGoalCreated(newGoal);
        setImportedIds((prev) => [...prev, `${candidate.title}-${index}`]);
      }
    } catch (err) {
      console.error("Failed to deploy task from email", err);
    }
  };

  return (
    <div className="rounded border border-white/10 bg-[#0F0F11] p-5">
      <div className="flex items-center justify-between border-b border-white/5 pb-3 mb-4">
        <h3 className="font-sans text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5 text-emerald-400">
          <Mail className="h-4 w-4" />
          Gmail Task Extractor
        </h3>
        
        <span className="font-mono text-[8px] bg-emerald-950/40 text-emerald-400 border border-emerald-900/40 px-2 py-0.5 rounded uppercase tracking-wider">
          AI Coprocessor
        </span>
      </div>

      <div className="mb-4">
        <p className="font-sans text-xs text-white/70 leading-relaxed mb-3">
          Connect Gmail only when you want the agent to scan recent inbox snippets for deadlines, bills, interviews, meetings, submissions, and urgent commitments.
        </p>

        {(!hasGmailAccess || !googleAccessToken) && (
          <div className="mb-3 rounded border border-amber-500/10 bg-amber-950/10 p-3 text-[11px] leading-relaxed text-amber-300">
            Connect Gmail to extract deadline-related tasks.
          </div>
        )}

        {connectError && (
          <div className="mb-3 rounded border border-rose-500/10 bg-rose-950/10 p-3 text-[11px] leading-relaxed text-rose-300">
            {connectError}
          </div>
        )}

        <button
          onClick={handleScanInbox}
          disabled={extracting || isConnectingGmail}
          className="w-full flex items-center justify-center gap-2 rounded bg-emerald-500 hover:bg-emerald-400 font-bold text-xs text-black py-2.5 transition-all cursor-pointer disabled:opacity-50"
        >
          <Sparkles className="h-4 w-4 fill-black" />
          {extracting || isConnectingGmail
            ? isConnectingGmail ? "Opening Gmail Consent..." : "Scanning Recent Inbox & Querying Gemini..."
            : hasGmailAccess ? "Extract Tasks from Inbox" : "Connect Gmail & Extract Tasks"}
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded border border-rose-500/10 bg-rose-950/10 p-3 text-xs font-sans text-rose-400 flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {source && (
        <div className="mb-4 rounded border border-emerald-500/10 bg-emerald-950/10 p-3 text-xs font-sans text-emerald-300">
          Gmail extraction source: {source}
        </div>
      )}

      {/* Extracted Candidates List */}
      <div className="space-y-3 max-h-72 overflow-y-auto">
        {candidates.length > 0 ? (
          candidates.map((cand, idx) => {
            const isImported = importedIds.includes(`${cand.title}-${idx}`);
            
            // Icon mapping for categories
            let badgeColor = "border-white/10 bg-white/5 text-white/80";
            if (cand.type === "interview") badgeColor = "border-sky-500/20 bg-sky-950/20 text-sky-400";
            else if (cand.type === "bill") badgeColor = "border-amber-500/20 bg-amber-950/20 text-amber-400";
            else if (cand.type === "meeting") badgeColor = "border-indigo-500/20 bg-indigo-950/20 text-indigo-300";
            else if (cand.type === "submission") badgeColor = "border-purple-500/20 bg-purple-950/20 text-purple-300";
            else if (cand.type === "deadline" || cand.type === "urgent") badgeColor = "border-rose-500/20 bg-rose-950/20 text-rose-400";

            return (
              <div
                key={idx}
                className="rounded border border-white/5 bg-white/2 p-3 hover:border-white/10 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className={`font-mono text-[8px] uppercase tracking-wider px-1.5 py-0.5 rounded border ${badgeColor}`}>
                        {cand.type}
                      </span>
                      <span className="font-mono text-[8px] text-white/30 uppercase">
                        Source: {cand.sourceEmail.substring(0, 30)}...
                      </span>
                    </div>
                    
                    <h4 className="font-sans text-xs font-bold text-white leading-snug">{cand.title}</h4>
                  </div>

                  {isImported ? (
                    <span className="flex h-6 items-center gap-1 font-mono text-[8px] text-emerald-400 uppercase tracking-wider bg-emerald-950/25 border border-emerald-900/40 px-2 rounded">
                      <CheckCircle className="h-3 w-3" />
                      Deployed
                    </span>
                  ) : (
                    <button
                      onClick={() => handleDeployCandidate(cand, idx)}
                      className="flex h-6 items-center gap-1 rounded bg-emerald-500 hover:bg-emerald-400 text-black px-2.5 font-mono text-[8px] uppercase font-bold tracking-wider cursor-pointer transition-colors"
                    >
                      <Plus className="h-3 w-3" />
                      Deploy
                    </button>
                  )}
                </div>

                <p className="font-sans text-[11px] text-white/50 leading-relaxed mt-2 border-l-2 border-white/10 pl-2">
                  {cand.description}
                </p>

                <div className="flex items-center justify-between mt-3 font-mono text-[8px] text-white/40 uppercase">
                  <span>Calculated Deadline: <strong className="text-emerald-400">{cand.deadline}</strong></span>
                  <span>Complexity: <strong className="text-white/60">{cand.difficulty}</strong></span>
                </div>
              </div>
            );
          })
        ) : (
          !extracting && (
            <div className="text-center py-6 border border-dashed border-white/5 rounded bg-black/10">
              <BadgeInfo className="h-5 w-5 text-white/20 mx-auto mb-2" />
              <p className="font-sans text-xs text-white/30">No scans executed in this session.</p>
            </div>
          )
        )}
      </div>
    </div>
  );
}
