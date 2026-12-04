"use client";

import { useState } from "react";
import type { ExecutiveAction } from "@/app/actions/officials";

const INITIAL_VISIBLE = 5;
const PAGE_SIZE = 10;

function ActionBadge({ action }: { action: ExecutiveAction["action"] }) {
  const style =
    action === "Signed"
      ? "bg-brand-primary/10 text-brand-primary dark:text-brand-light-blue"
      : "bg-brand-red/10 text-brand-red";
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${style}`}>{action}</span>;
}

/** Bills a governor signed or vetoed, shown a few at a time like voting records. */
export function ExecutiveActionsList({ actions }: { actions: ExecutiveAction[] }) {
  const [visible, setVisible] = useState(INITIAL_VISIBLE);
  const shown = Math.min(visible, actions.length);
  const remaining = actions.length - shown;
  const buttonClass =
    "flex-1 rounded-xl border border-line px-4 py-2.5 text-sm font-medium text-muted hover:text-brand-primary dark:hover:text-brand-light-blue hover:border-fg/30 transition-all duration-150";

  return (
    <div>
      <div className="divide-y divide-line">
        {actions.slice(0, shown).map((a) => (
          <div key={a.id} className="py-5 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-1.5">
              <h3 className="text-sm font-semibold text-fg flex-1 min-w-0">{a.bill_name}</h3>
              <ActionBadge action={a.action} />
            </div>
            {a.bill_description && <p className="text-[13px] text-muted leading-relaxed mb-2">{a.bill_description}</p>}
            <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
              <span>{a.action_date}</span>
              {a.source_url && (
                <a
                  href={a.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-brand-primary dark:text-brand-light-blue hover:opacity-75 transition-opacity"
                >
                  View bill
                </a>
              )}
            </div>
          </div>
        ))}
      </div>
      {actions.length > INITIAL_VISIBLE && (
        <div className="mt-4">
          <p className="mb-2 text-center text-xs text-muted tabular-nums">
            Showing {shown} of {actions.length} bills
          </p>
          <div className="flex gap-2">
            {remaining > 0 && (
              <button onClick={() => setVisible(shown + PAGE_SIZE)} className={buttonClass}>
                Show {Math.min(PAGE_SIZE, remaining)} more
              </button>
            )}
            {shown > INITIAL_VISIBLE && (
              <button onClick={() => setVisible(INITIAL_VISIBLE)} className={buttonClass}>
                Show fewer
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
