"use client";

import { useMemo, useState } from "react";
import type { BillSponsorship } from "@/app/actions/officials";

const INITIAL_VISIBLE = 5;
const PAGE_SIZE = 10;

function formatDate(d: string | null): string | null {
  if (!d) return null;
  const date = new Date(`${d}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return d;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/**
 * A status is only claimed when the latest action says so. Anything else shows the latest action as written,
 * so a bill that stalled is never labelled "passed" and a pending bill is never labelled law.
 */
function status(b: BillSponsorship): { label: string; tone: "green" | "red" | "gray" } {
  const a = b.latest_action ?? "";
  if (/\bvetoed\b/i.test(a)) return { label: "Vetoed", tone: "red" };
  if (/chapter\s+\d+,?\s+laws|signed by governor|governor signed/i.test(a)) return { label: "Signed into law", tone: "green" };
  return { label: "Not signed into law as of the latest action", tone: "gray" };
}

const TONE = {
  green: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
  red: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  gray: "bg-fg/5 text-muted",
} as const;

export function SponsoredBillsList({ bills }: { bills: BillSponsorship[] }) {
  const [showCosponsored, setShowCosponsored] = useState(false);
  const [visible, setVisible] = useState(INITIAL_VISIBLE);

  const cosponsored = useMemo(() => bills.filter((b) => b.sponsorship === "cosponsor").length, [bills]);
  const list = useMemo(
    () => (showCosponsored ? bills : bills.filter((b) => b.sponsorship === "primary")),
    [bills, showCosponsored],
  );

  if (bills.length === 0) {
    return <p className="text-sm text-muted text-center py-4">No sponsored bills on file for this session.</p>;
  }

  const shown = Math.min(visible, list.length);
  const remaining = list.length - shown;
  const btn =
    "flex-1 rounded-xl border border-line px-4 py-2.5 text-sm font-medium text-muted hover:text-brand-primary dark:hover:text-brand-light-blue hover:border-fg/30 transition-all duration-150";

  return (
    <div>
      {cosponsored > 0 && (
        <label className="mb-4 flex items-center gap-2 text-xs text-muted cursor-pointer">
          <input type="checkbox" checked={showCosponsored} onChange={(e) => { setShowCosponsored(e.target.checked); setVisible(INITIAL_VISIBLE); }} />
          Include {cosponsored} co-sponsored {cosponsored === 1 ? "bill" : "bills"}
        </label>
      )}
      {list.length === 0 ? (
        <p className="text-sm text-muted text-center py-4">No bills as primary sponsor. Turn on co-sponsored bills to see more.</p>
      ) : (
        <div className="divide-y divide-line">
          {list.slice(0, shown).map((b) => {
            const st = status(b);
            return (
              <div key={b.id} className="py-5 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-start justify-between gap-3 mb-1.5">
                  <h3 className="text-sm font-semibold text-fg flex-1 min-w-0">
                    {b.bill_name}
                    <span className="ml-2 text-xs font-normal text-muted">
                      {b.sponsorship === "primary" ? "Primary sponsor" : "Co-sponsor"}
                    </span>
                  </h3>
                  <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE[st.tone]}`}>{st.label}</span>
                </div>
                {b.bill_title && <p className="text-[13px] text-muted leading-relaxed">{b.bill_title}</p>}
                <p className="mt-2 text-xs text-muted">
                  {[formatDate(b.introduced_date) && `Introduced ${formatDate(b.introduced_date)}`,
                    b.latest_action && `Latest action: ${b.latest_action}${formatDate(b.latest_action_date) ? ` (${formatDate(b.latest_action_date)})` : ""}`,
                    b.session && `${b.session} session`]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {b.source_url && (
                  <a href={b.source_url} target="_blank" rel="noopener noreferrer"
                     className="mt-2 inline-flex items-center gap-1 text-xs text-brand-primary dark:text-brand-light-blue hover:opacity-75 transition-opacity">
                    View bill ↗
                  </a>
                )}
              </div>
            );
          })}
        </div>
      )}
      {list.length > INITIAL_VISIBLE && (
        <div className="mt-4">
          <p className="mb-2 text-center text-xs text-muted tabular-nums">Showing {shown} of {list.length} bills</p>
          <div className="flex gap-2">
            {remaining > 0 && (
              <button onClick={() => setVisible(shown + PAGE_SIZE)} className={btn}>Show {Math.min(PAGE_SIZE, remaining)} more</button>
            )}
            {shown > INITIAL_VISIBLE && (
              <button onClick={() => setVisible(INITIAL_VISIBLE)} className={btn}>Show fewer</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
