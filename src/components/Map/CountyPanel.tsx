"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getCountyPanelData } from "@/app/actions/officials";
import type { CountyPanelData, Official } from "@/app/actions/officials";
import { partyLabel } from "@/lib/party";
import { termEndShort } from "@/lib/term";
import { ACTIVE_STATE } from "@/lib/stateConfig";

interface Props {
  countyName: string;
  onClose: () => void;
}

function partyClass(party: string | null) {
  if (party === "Democrat") return "text-brand-primary dark:text-brand-light-blue";
  if (party === "Republican") return "text-brand-red";
  return "text-muted";
}

export function CountyPanel({ countyName, onClose }: Props) {
  const router = useRouter();
  const [data, setData]       = useState<CountyPanelData | null>(null);
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState<string | null>(null);
  const [tab, setTab]             = useState<Tab>("county");
  const [city, setCity]           = useState<string | null>(null);
  const [stateView, setStateView] = useState<StateView>("statewide");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setData(null);
    setError(null);
    setTab("county");
    setCity(null);
    setStateView("statewide");

    getCountyPanelData(countyName)
      .then((result) => {
        if (!alive) return;
        setData(result);
        if (result.county.length === 0) {
          setTab(result.cities.length > 0 ? "cities" : result.state.length > 0 ? "state" : result.federal.length > 0 ? "federal" : "county");
        }
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setError("Failed to load officials. Please try again.");
        setLoading(false);
      });

    return () => { alive = false; };
  }, [countyName]);

  const open = (id: string) => router.push(`/officials/${id}`);

  const tabs: { id: Tab; label: string; count: number }[] = data
    ? [
        { id: "federal", label: "Federal", count: data.federal.length },
        { id: "state",   label: "State",   count: data.state.length + data.legislators.senate.length + data.legislators.house.length },
        { id: "county",  label: "County",  count: data.county.length },
        { id: "cities",  label: "Cities",  count: data.cities.length },
      ]
    : [];
  const selectedCity = data?.cities.find((c) => c.city === city) ?? null;
  const empty = !!data && tabs.every((t) => t.count === 0);

  return (
    <div className="w-72 flex-shrink-0 flex flex-col rounded-2xl border border-line bg-surface overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-line">
        <h3 className="font-semibold text-sm text-fg">
          {countyName} County
        </h3>
        <button
          onClick={onClose}
          aria-label="Close panel"
          className="rounded-md p-1 text-muted hover:text-brand-primary dark:hover:text-brand-light-blue hover:bg-fg/5 transition-colors"
        >
          <CloseIcon />
        </button>
      </div>

      {data && !empty && (
        <div role="tablist" className="flex border-b border-line">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => { setTab(t.id); setCity(null); }}
              className={`flex-1 px-1 py-2.5 text-xs font-medium transition-colors border-b-2 -mb-px ${
                tab === t.id
                  ? "border-brand-primary text-brand-primary dark:border-brand-light-blue dark:text-brand-light-blue"
                  : "border-transparent text-muted hover:text-fg"
              }`}
            >
              {t.label} <span className="text-[11px] opacity-70">{t.count}</span>
            </button>
          ))}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 max-h-[420px]">
        {loading ? (
          <ul className="space-y-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <li
                key={i}
                className="animate-pulse space-y-1.5 border-b border-line pb-4 last:border-0"
              >
                <div className="h-2 w-2/3 rounded-full bg-brand-light-gray" />
                <div className="h-3 w-3/4 rounded-full bg-brand-light-gray" />
                <div className="h-2 w-1/3 rounded-full bg-fg/5" />
              </li>
            ))}
          </ul>
        ) : error ? (
          <p className="text-xs text-brand-red leading-relaxed">{error}</p>
        ) : !data || empty ? (
          <p className="text-xs text-muted leading-relaxed">
            No officials on record for {countyName} County.
          </p>
        ) : tab === "federal" ? (
          <div>
            <p className="mb-2 text-[11px] leading-relaxed text-muted">
              {data.mapped
                ? "Senators represent the whole state. House members listed here represent a district that includes part of this county."
                : `Senators represent the whole state. House members are listed for all of ${ACTIVE_STATE.name}, since a county can span several districts.`}
            </p>
            <OfficialList officials={data.federal} onOpen={open} />
          </div>
        ) : tab === "state" ? (
          <div>
            {data.mapped && (
              <div role="tablist" className="mb-3 flex gap-1 rounded-lg bg-fg/5 p-1 text-[11px] font-medium">
                {([
                  ["statewide", "Statewide", data.state.length],
                  ["senate", "Senate", data.legislators.senate.length],
                  ["house", "House", data.legislators.house.length],
                ] as [StateView, string, number][]).map(([id, label, count]) => (
                  <button
                    key={id}
                    role="tab"
                    aria-selected={stateView === id}
                    onClick={() => setStateView(id)}
                    className={`flex-1 rounded-md px-2 py-1.5 transition-colors ${
                      stateView === id ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg"
                    }`}
                  >
                    {label} {count}
                  </button>
                ))}
              </div>
            )}
            <p className="mb-2 text-[11px] leading-relaxed text-muted">
              {!data.mapped
                ? "Statewide offices that serve every county. State legislators depend on your district, so use the address lookup to find yours."
                : stateView === "statewide"
                  ? "Statewide offices that serve every county."
                  : "Legislators whose districts include part of this county. Use the address lookup to find the one for your address."}
            </p>
            <OfficialList
              officials={!data.mapped || stateView === "statewide" ? data.state : stateView === "senate" ? data.legislators.senate : data.legislators.house}
              onOpen={open}
            />
          </div>
        ) : tab === "county" ? (
          data.county.length ? (
            <OfficialList officials={data.county} onOpen={open} />
          ) : (
            <p className="text-xs text-muted leading-relaxed">No county officials on record.</p>
          )
        ) : selectedCity ? (
          <div>
            <button
              onClick={() => setCity(null)}
              className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-brand-primary dark:text-brand-light-blue hover:underline"
            >
              <span aria-hidden>←</span> All cities
            </button>
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted">
              City of {selectedCity.city} · {selectedCity.officials.length}
            </p>
            <OfficialList officials={selectedCity.officials} onOpen={open} />
          </div>
        ) : data.cities.length ? (
          <ul className="space-y-1">
            {data.cities.map((c) => (
              <li key={c.city}>
                <button
                  onClick={() => setCity(c.city)}
                  className="group flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 -mx-3 text-left hover:bg-fg/5 transition-colors"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-fg truncate">{c.city}</span>
                    <span className="block text-xs text-muted">
                      {c.officials.length} {c.officials.length === 1 ? "official" : "officials"}
                    </span>
                  </span>
                  <Chevron />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted leading-relaxed">No city officials on record.</p>
        )}
      </div>
    </div>
  );
}

type Tab = "federal" | "state" | "county" | "cities";
type StateView = "statewide" | "senate" | "house";

function OfficialList({ officials, onOpen }: { officials: Official[]; onOpen: (id: string) => void }) {
  return (
    <ul className="space-y-1">
      {officials.map((o) => (
        <OfficialRow key={o.id} o={o} onOpen={() => onOpen(o.id)} />
      ))}
    </ul>
  );
}

function Chevron() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-brand-navy/25 group-hover:text-brand-primary dark:group-hover:text-brand-light-blue transition-colors"
    >
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}

function OfficialRow({ o, onOpen }: { o: Official; onOpen: () => void }) {
  return (
    <li>
      <div
        role="button"
        onClick={onOpen}
        className="group flex items-center justify-between gap-3 rounded-xl px-3 py-3 -mx-3 cursor-pointer hover:bg-fg/5 transition-colors"
      >
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
            {o.office_title ?? "—"}
            {o.district && /^\d+$/.test(o.district.trim()) ? ` · District ${o.district.trim()}` : ""}
          </p>
          <p className="mt-0.5 text-sm font-semibold text-fg truncate">{o.official_name}</p>
          <p className={`mt-0.5 text-xs ${partyClass(o.party)}`}>
            {partyLabel(o.party)}
            {o.appointed_or_elected?.trim().toLowerCase() === "appointed" ? " · Appointed" : ""}
            {` · ${termEndShort(o.term_end, o.appointed_or_elected)}`}
          </p>
        </div>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="shrink-0 text-brand-navy/25 group-hover:text-brand-primary dark:group-hover:text-brand-light-blue transition-colors"
        >
          <polyline points="9 18 15 12 9 6" />
        </svg>
      </div>
    </li>
  );
}

function CloseIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}
