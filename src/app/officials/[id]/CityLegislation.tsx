"use client";

import { useMemo, useState } from "react";
import type { CityLegislationItem, CityVote } from "@/app/actions/officials";

const INITIAL_VISIBLE = 5;
const PAGE_SIZE = 10;

/** Weekly claims payments and similar items that would otherwise bury the legislation people care about. */
const ROUTINE = /pay certain claims/i;
const isRoutine = (l: CityLegislationItem) => ROUTINE.test(l.title);

function formatDate(d: string | null): string | null {
  if (!d) return null;
  const date = new Date(`${d}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return d;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function sentence(s: string | null): string | null {
  const t = s?.trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : null;
}

type Outcome = { label: string; tone: "green" | "red" | "amber" };

/** Pending items are labelled as proposed so a proposal is never read as law. */
function outcome(l: CityLegislationItem): Outcome {
  const status = (l.status ?? "").toLowerCase();
  if (status.includes("did not pass") || status.includes("failed")) return { label: "Did not pass", tone: "red" };
  if (status === "passed" || l.passed_date) return { label: "Passed", tone: "green" };
  return { label: "Proposed, not yet passed", tone: "amber" };
}

const TONE = {
  green: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
  red: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
  gray: "bg-fg/5 text-muted",
} as const;

function Badge({ tone, children }: { tone: keyof typeof TONE; children: React.ReactNode }) {
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE[tone]}`}>{children}</span>;
}

/** Legistar vote values in plain words. Anything unrecognised is shown as written. */
function voteLabel(v: string): { label: string; tone: keyof typeof TONE } {
  switch (v) {
    case "In Favor": return { label: "Yes", tone: "green" };
    case "Opposed": return { label: "No", tone: "red" };
    case "Abstain": return { label: "Abstained", tone: "gray" };
    case "Absent(NV)": return { label: "Absent, did not vote", tone: "gray" };
    case "Late Arv(NV)": return { label: "Arrived late, did not vote", tone: "gray" };
    case "Disqualified": return { label: "Disqualified", tone: "gray" };
    default: return { label: v, tone: "gray" };
  }
}

function Paged<T>({ items, noun, render }: { items: T[]; noun: string; render: (item: T) => React.ReactNode }) {
  const [visible, setVisible] = useState(INITIAL_VISIBLE);
  const shown = Math.min(visible, items.length);
  const remaining = items.length - shown;
  const btn =
    "flex-1 rounded-xl border border-line px-4 py-2.5 text-sm font-medium text-muted hover:text-brand-primary dark:hover:text-brand-light-blue hover:border-fg/30 transition-all duration-150";
  return (
    <div>
      <div className="divide-y divide-line">{items.slice(0, shown).map(render)}</div>
      {items.length > INITIAL_VISIBLE && (
        <div className="mt-4">
          <p className="mb-2 text-center text-xs text-muted tabular-nums">
            Showing {shown} of {items.length} {noun}
          </p>
          <div className="flex gap-2">
            {remaining > 0 && (
              <button onClick={() => setVisible(shown + PAGE_SIZE)} className={btn}>
                Show {Math.min(PAGE_SIZE, remaining)} more
              </button>
            )}
            {shown > INITIAL_VISIBLE && (
              <button onClick={() => setVisible(INITIAL_VISIBLE)} className={btn}>
                Show fewer
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function RoutineToggle({ count, show, onChange }: { count: number; show: boolean; onChange: (v: boolean) => void }) {
  if (count === 0) return null;
  return (
    <label className="mb-4 flex items-center gap-2 text-xs text-muted cursor-pointer">
      <input type="checkbox" checked={show} onChange={(e) => onChange(e.target.checked)} />
      Include {count} routine {count === 1 ? "item" : "items"} (weekly claims payments)
    </label>
  );
}

function SourceLink({ url }: { url: string | null }) {
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-2 inline-flex items-center gap-1 text-xs text-brand-primary dark:text-brand-light-blue hover:opacity-75 transition-opacity"
    >
      View on the City Clerk site ↗
    </a>
  );
}

// ── Sponsored legislation ──────────────────────────────────────────────────

export function SponsoredLegislationList({ items }: { items: CityLegislationItem[] }) {
  const [showRoutine, setShowRoutine] = useState(false);
  const routine = useMemo(() => items.filter(isRoutine).length, [items]);
  const list = useMemo(() => (showRoutine ? items : items.filter((l) => !isRoutine(l))), [items, showRoutine]);

  if (items.length === 0) {
    return <p className="text-sm text-muted text-center py-4">No sponsored legislation on file since 2025.</p>;
  }
  return (
    <div>
      <RoutineToggle count={routine} show={showRoutine} onChange={setShowRoutine} />
      <Paged
        items={list}
        noun="items"
        render={(l) => {
          const o = outcome(l);
          return (
            <div key={l.id} className="py-5 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-1.5">
                <h3 className="text-sm font-semibold text-fg flex-1 min-w-0">{l.file_number}</h3>
                <Badge tone={o.tone}>{o.label}</Badge>
              </div>
              <p className="text-[13px] text-muted leading-relaxed">{l.title}</p>
              <p className="mt-2 text-xs text-muted">
                {[l.matter_type, formatDate(l.intro_date) && `Introduced ${formatDate(l.intro_date)}`,
                  o.tone === "amber" && l.body_name && `Now with ${l.body_name}`]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <SourceLink url={l.source_url} />
            </div>
          );
        }}
      />
    </div>
  );
}

// ── Votes ──────────────────────────────────────────────────────────────────

export function CityVotesList({ votes }: { votes: CityVote[] }) {
  const [showRoutine, setShowRoutine] = useState(false);
  const routine = useMemo(() => votes.filter((v) => isRoutine(v.legislation)).length, [votes]);
  const list = useMemo(() => (showRoutine ? votes : votes.filter((v) => !isRoutine(v.legislation))), [votes, showRoutine]);

  if (votes.length === 0) {
    return <p className="text-sm text-muted text-center py-4">No council votes on file since 2025.</p>;
  }
  return (
    <div>
      <p className="mb-4 text-xs leading-relaxed text-muted">
        Each vote is on a specific motion, such as an amendment, a postponement or final passage. The motion is shown
        with every vote so a vote to postpone is not read as a vote on the bill itself.
      </p>
      <RoutineToggle count={routine} show={showRoutine} onChange={setShowRoutine} />
      <Paged
        items={list}
        noun="votes"
        render={(v) => {
          const vl = voteLabel(v.vote);
          const motion = sentence(v.motion);
          return (
            <div key={v.id} className="py-5 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-1.5">
                <h3 className="text-sm font-semibold text-fg flex-1 min-w-0">{v.legislation.file_number}</h3>
                <Badge tone={vl.tone}>{vl.label}</Badge>
              </div>
              <p className="text-[13px] text-muted leading-relaxed">{v.legislation.title}</p>
              <p className="mt-2 text-xs text-muted">
                {[motion && `Motion: ${motion}`, v.result && `Motion ${v.result === "Pass" ? "passed" : v.result.toLowerCase() === "fail" ? "failed" : v.result}`,
                  v.body_name, formatDate(v.action_date)]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <SourceLink url={v.legislation.source_url} />
            </div>
          );
        }}
      />
    </div>
  );
}
