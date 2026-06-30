import React, { useState, useEffect } from "react";
import { CreditCard, DollarSign, Calendar, Check, AlertCircle, Plus, CheckCircle2, TrendingUp } from "lucide-react";
import { BillingItem } from "../types";
import { authFetch } from "../api";

interface BillingWidgetProps {
  userId: string;
  initialBilling?: BillingItem[];
  onRefreshStats?: () => void;
}

export default function BillingWidget({ userId, initialBilling = [], onRefreshStats }: BillingWidgetProps) {
  const [bills, setBills] = useState<BillingItem[]>(initialBilling);
  const [loading, setLoading] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);

  // Form Fields
  const [name, setName] = useState("");
  const [category, setCategory] = useState<"subscription" | "utility" | "rent" | "emi" | "other">("subscription");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [recurring, setRecurring] = useState<"monthly" | "yearly" | "once">("monthly");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setBills(initialBilling);
    setLoading(false);
  }, [userId, initialBilling]);

  const fetchBills = async () => {
    try {
      setLoading(true);
      const res = await authFetch(`/api/users/${encodeURIComponent(userId)}/billing`);
      if (res.ok) {
        const data = await res.json();
        setBills(data);
      }
    } catch (err) {
      console.error("Failed to load bills", err);
    } finally {
      setLoading(false);
    }
  };

  const handleAddBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name || !amount || !dueDate) {
      setError("Please fill in all fields.");
      return;
    }

    try {
      const res = await authFetch(`/api/users/${encodeURIComponent(userId)}/billing`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          name,
          category,
          amount,
          dueDate,
          recurring
        })
      });

      if (res.ok) {
        setName("");
        setAmount("");
        setDueDate("");
        setShowAddForm(false);
        fetchBills();
        if (onRefreshStats) onRefreshStats();
      } else {
        setError("Failed to create commitment item.");
      }
    } catch (err) {
      setError("Service error. Please retry.");
    }
  };

  const handlePayBill = async (billId: string) => {
    try {
      const res = await authFetch(`/api/users/${encodeURIComponent(userId)}/billing/${billId}/pay`, {
        method: "PATCH"
      });
      if (res.ok) {
        fetchBills();
        if (onRefreshStats) onRefreshStats();
      }
    } catch (err) {
      console.error("Payment registration failed", err);
    }
  };

  if (loading) {
    return (
      <div className="rounded border border-white/10 bg-[#0F0F11] p-5 text-center">
        <div className="h-5 w-5 animate-spin rounded-full border border-emerald-500 border-t-transparent mx-auto"></div>
      </div>
    );
  }

  // Calculate stats
  const totalCommitment = bills.reduce((sum, b) => sum + (b.paid ? 0 : b.amount), 0);
  const overdueBills = bills.filter((b) => !b.paid && new Date(b.dueDate).getTime() < Date.now());
  const upcomingBills = bills.filter((b) => !b.paid && new Date(b.dueDate).getTime() >= Date.now());

  return (
    <div className="rounded border border-white/10 bg-[#0F0F11] p-5">
      <div className="flex items-center justify-between border-b border-white/5 pb-3 mb-4">
        <h3 className="font-sans text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5 text-emerald-400">
          <CreditCard className="h-4 w-4" />
          Financial Guardian
        </h3>
        <button
          onClick={() => setShowAddForm(!showAddForm)}
          className="flex h-6 w-6 items-center justify-center rounded border border-white/10 bg-white/5 hover:bg-white/10 text-white cursor-pointer transition-colors"
          title="Add recurring reminder"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {showAddForm ? (
        <form onSubmit={handleAddBill} className="mb-4 space-y-3 rounded bg-black/40 p-3.5 border border-white/5">
          <div className="flex justify-between items-center mb-1">
            <span className="font-mono text-[9px] text-emerald-400 uppercase tracking-widest font-bold">New Liability Node</span>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="font-mono text-[8px] text-white/40 hover:text-white uppercase"
            >
              Cancel
            </button>
          </div>

          {error && <p className="font-sans text-[10px] text-rose-400">{error}</p>}

          <div>
            <label className="block font-mono text-[8px] text-white/40 uppercase tracking-wider mb-1">Bill Name</label>
            <input
              type="text"
              placeholder="e.g. AWS Cloud Hosting"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded border border-white/10 bg-black/40 py-1 px-2 font-sans text-xs text-white focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-mono text-[8px] text-white/40 uppercase tracking-wider mb-1">Amount ($)</label>
              <input
                type="number"
                step="0.01"
                placeholder="0.00"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded border border-white/10 bg-black/40 py-1 px-2 font-sans text-xs text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-mono text-[8px] text-white/40 uppercase tracking-wider mb-1">Due Date</label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded border border-white/10 bg-black/40 py-1 px-2 font-mono text-[10px] text-white focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-mono text-[8px] text-white/40 uppercase tracking-wider mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as any)}
                className="w-full rounded border border-white/10 bg-black/40 py-1 px-2 font-sans text-xs text-white/70 focus:outline-none"
              >
                <option value="subscription">Subscription</option>
                <option value="utility">Utility</option>
                <option value="rent">Rent / Office</option>
                <option value="emi">EMI / Loan</option>
                <option value="other">Other Liability</option>
              </select>
            </div>

            <div>
              <label className="block font-mono text-[8px] text-white/40 uppercase tracking-wider mb-1">Recurring Frequency</label>
              <select
                value={recurring}
                onChange={(e) => setRecurring(e.target.value as any)}
                className="w-full rounded border border-white/10 bg-black/40 py-1 px-2 font-sans text-xs text-white/70 focus:outline-none"
              >
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
                <option value="once">Once</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            className="w-full rounded bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs py-1.5 cursor-pointer mt-2"
          >
            Deploy Commitment
          </button>
        </form>
      ) : null}

      {/* Financial KPIs Row */}
      <div className="grid grid-cols-3 gap-2 text-center mb-4">
        <div className="bg-white/2 rounded p-2 border border-white/5">
          <span className="block font-mono text-xs font-bold text-white">${totalCommitment.toFixed(2)}</span>
          <span className="font-mono text-[7px] text-white/40 uppercase tracking-wider">Unpaid Total</span>
        </div>
        <div className="bg-white/2 rounded p-2 border border-white/5">
          <span className={`block font-mono text-xs font-bold ${overdueBills.length > 0 ? "text-rose-400 animate-pulse" : "text-emerald-400"}`}>
            {overdueBills.length}
          </span>
          <span className="font-mono text-[7px] text-white/40 uppercase tracking-wider">Overdue Bills</span>
        </div>
        <div className="bg-white/2 rounded p-2 border border-white/5">
          <span className="block font-mono text-xs font-bold text-amber-500">{upcomingBills.length}</span>
          <span className="font-mono text-[7px] text-white/40 uppercase tracking-wider">Upcoming Bills</span>
        </div>
      </div>

      {/* Billing Commitment Lists */}
      <div className="space-y-2 max-h-56 overflow-y-auto">
        {bills.length === 0 ? (
          <p className="py-4 text-center font-sans text-xs text-white/35">No financial liabilities logged.</p>
        ) : (
          bills.map((bill) => {
            const isOverdue = !bill.paid && new Date(bill.dueDate).getTime() < Date.now();
            return (
              <div
                key={bill.id}
                className={`flex items-center justify-between rounded border p-2.5 transition-colors ${
                  bill.paid
                    ? "border-white/5 bg-transparent opacity-35"
                    : isOverdue
                    ? "border-rose-950/40 bg-rose-950/10"
                    : "border-white/5 bg-white/2 hover:border-white/10"
                }`}
              >
                <div className="flex-1 pr-2 min-w-0">
                  <div className="flex items-center gap-1.5">
                    {bill.paid ? (
                      <CheckCircle2 className="h-3 w-3 text-emerald-500 flex-shrink-0" />
                    ) : isOverdue ? (
                      <AlertCircle className="h-3 w-3 text-rose-450 text-rose-400 flex-shrink-0 animate-pulse" />
                    ) : (
                      <div className="h-1.5 w-1.5 rounded-full bg-amber-500 flex-shrink-0" />
                    )}
                    <p className="font-sans text-[11px] font-semibold text-white/95 truncate">{bill.name}</p>
                  </div>
                  <div className="flex items-center gap-2 mt-1 font-mono text-[8px] text-white/40 uppercase">
                    <span className="border border-white/10 rounded px-1">{bill.category}</span>
                    <span>Due {bill.dueDate}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                  <span className={`font-mono text-xs font-bold ${bill.paid ? "text-white/40 line-through" : "text-white"}`}>
                    ${bill.amount.toFixed(2)}
                  </span>
                  
                  {!bill.paid && (
                    <button
                      onClick={() => handlePayBill(bill.id)}
                      className="h-5 w-11 rounded bg-emerald-500/15 hover:bg-emerald-500 hover:text-black font-mono text-[8px] uppercase font-bold text-emerald-400 transition-all border border-emerald-500/20 flex items-center justify-center cursor-pointer"
                    >
                      Pay
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
