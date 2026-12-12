"use client";

import { useCallback, useEffect, useState } from "react";
import { USMap } from "./USMap";
import { CountyPanel } from "./CountyPanel";
import { AddressResultsPanel } from "./AddressResultsPanel";
import { ADDRESS_RESULT_EVENT, clearLookupSession, type AddressResult } from "@/lib/lookup";
import { getDistrictOfficials, getRedistrictedDistricts } from "@/app/actions/districts";
import type { DistrictType, DistrictOfficialMap, RecentlyRedrawn } from "@/app/actions/districts";

interface Props {
  initialState?: string;
}

const MAP_KEY = "communeusa_map";

type LayerMode = "counties" | "districts";
const DISTRICT_LABELS: Record<DistrictType, string> = { congressional: "Congressional", house: "State House", senate: "State Senate" };

function readSaved(): { state?: string; county?: string; fromAddress?: boolean } {
  try {
    return JSON.parse(sessionStorage.getItem(MAP_KEY) || "{}");
  } catch {
    return {};
  }
}

function writeSaved(next: { state?: string; county?: string; fromAddress?: boolean }) {
  try {
    if (!next.state && !next.county) sessionStorage.removeItem(MAP_KEY);
    else sessionStorage.setItem(MAP_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable
  }
}

export function USMapSection({ initialState }: Props) {
  const [selectedCounty, setSelectedCounty] = useState<string | null>(null);
  // The map only reads its starting state once, so wait until we know what was saved.
  const [ready, setReady] = useState(false);
  const [startState, setStartState] = useState<string | undefined>(initialState);
  const [startCounty, setStartCounty] = useState<string | undefined>(undefined);
  // Officials for a typed address, shown beside the map in place of a county panel.
  const [addressResult, setAddressResult] = useState<AddressResult | null>(null);

  // Counties / Districts toggle, shown once the map is zoomed into a state.
  const [inState, setInState] = useState(false);
  const [layerMode, setLayerMode] = useState<LayerMode>("counties");
  const [districtSubType, setDistrictSubType] = useState<DistrictType>("congressional");
  const [districtOfficials, setDistrictOfficials] = useState<DistrictOfficialMap | null>(null);
  const [recentlyRedrawn, setRecentlyRedrawn] = useState<RecentlyRedrawn | null>(null);
  const [loadingOfficials, setLoadingOfficials] = useState(false);

  const handleLayerModeChange = useCallback(async (mode: LayerMode) => {
    setLayerMode(mode);
    if (mode === "districts") {
      // Counties are hidden in this view, so close any open county panel and clear its highlight.
      if (selectedCounty) {
        const { county: _county, ...rest } = readSaved();
        void _county;
        writeSaved(rest);
        setSelectedCounty(null);
        window.dispatchEvent(new CustomEvent("communeusa:county-highlight", { detail: { county: null } }));
      }
      if (!districtOfficials && !loadingOfficials) {
        setLoadingOfficials(true);
        try {
          const [officials, redrawn] = await Promise.all([getDistrictOfficials(), getRedistrictedDistricts()]);
          setDistrictOfficials(officials);
          setRecentlyRedrawn(redrawn);
        } finally {
          setLoadingOfficials(false);
        }
      }
    }
  }, [selectedCounty, districtOfficials, loadingOfficials]);

  // Coming back from a profile: reopen the same state and county.
  useEffect(() => {
    const saved = readSaved();
    if (!initialState && saved.state) setStartState(saved.state);
    if (saved.county) {
      // A county that came from an address keeps its highlight, but the address panel (not the county
      // panel) is what reopens, once the lookup restores itself.
      if (!saved.fromAddress) setSelectedCounty(saved.county);
      setStartCounty(saved.county);
    }
    setReady(true);
  }, [initialState]);

  // An address lookup drives the map: zoom to the state, highlight the county, list the officials.
  useEffect(() => {
    function onAddressResult(e: Event) {
      const result = (e as CustomEvent<{ result: AddressResult | null }>).detail?.result ?? null;
      setAddressResult(result);
      if (result) {
        setSelectedCounty(null);
        writeSaved({ state: "53", county: result.county ?? undefined, fromAddress: true });
      } else {
        writeSaved({});
      }
    }
    window.addEventListener(ADDRESS_RESULT_EVENT, onAddressResult);
    return () => window.removeEventListener(ADDRESS_RESULT_EVENT, onAddressResult);
  }, []);

  return (
    <section id="map" className="px-6 py-10">
      <div className="mx-auto max-w-5xl">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-fg mb-3 text-center">
          Explore Your Government
        </h2>
        <p className="text-base text-muted text-center mb-10 max-w-xl mx-auto leading-relaxed">
          Click any state to drill down into counties, cities, and the officials
          representing you at every level.
        </p>

        <div className="flex items-start gap-4">
          {/* Map shrinks slightly when panel is open */}
          <div className="flex-1 min-w-0">
            {inState && (
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <div className="flex gap-0.5 p-0.5 rounded-xl bg-fg/5">
                  {(["counties", "districts"] as LayerMode[]).map((mode) => (
                    <button
                      key={mode}
                      onClick={() => handleLayerModeChange(mode)}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                        layerMode === mode ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg"
                      }`}
                    >
                      {mode === "counties" ? "Counties" : "Districts"}
                    </button>
                  ))}
                </div>
                {layerMode === "districts" && (
                  <>
                    <div className="flex gap-0.5 p-0.5 rounded-xl bg-fg/5">
                      {(["congressional", "house", "senate"] as DistrictType[]).map((type) => (
                        <button
                          key={type}
                          onClick={() => setDistrictSubType(type)}
                          className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                            districtSubType === type ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg"
                          }`}
                        >
                          {DISTRICT_LABELS[type]}
                        </button>
                      ))}
                    </div>
                    <p className="text-xs text-muted">
                      {loadingOfficials ? "Loading…" : "Click a district to view its representative"}
                    </p>
                  </>
                )}
              </div>
            )}
            {ready ? (
              <USMap
                initialState={startState}
                initialCounty={startCounty}
                onStateViewChange={(v) => { setInState(v); if (!v) setLayerMode("counties"); }}
                districtType={layerMode === "districts" ? districtSubType : null}
                districtOfficials={districtOfficials ?? undefined}
                recentlyRedrawn={recentlyRedrawn ?? undefined}
                onStateClick={(fipsId) => writeSaved({ ...readSaved(), state: fipsId })}
                onStateReset={() => {
                  writeSaved({});
                  setSelectedCounty(null);
                  setAddressResult(null);
                  clearLookupSession();
                }}
                onCountyClick={(name) => {
                  // Picking a county yourself replaces the address results.
                  writeSaved({ state: readSaved().state, county: name });
                  setAddressResult(null);
                  clearLookupSession();
                  setSelectedCounty(name);
                }}
              />
            ) : (
              <div className="h-[420px]" aria-hidden />
            )}
          </div>

          {addressResult && (
            <div className="relative z-10">
              <AddressResultsPanel
                result={addressResult}
                onClose={() => {
                  setAddressResult(null);
                  const { state } = readSaved();
                  writeSaved({ state });
                  clearLookupSession();
                  window.dispatchEvent(new CustomEvent("communeusa:county-highlight", { detail: { county: null } }));
                }}
              />
            </div>
          )}

          {selectedCounty && (
            <div className="relative z-10">
              <CountyPanel
                countyName={selectedCounty}
                onClose={() => {
                  const { county: _county, ...rest } = readSaved();
                  void _county;
                  writeSaved(rest);
                  setSelectedCounty(null);
                  // Closing the panel clears the county highlight on the map.
                  window.dispatchEvent(new CustomEvent("communeusa:county-highlight", { detail: { county: null } }));
                }}
              />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
