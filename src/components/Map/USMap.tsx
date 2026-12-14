"use client";

import { useEffect, useRef, useState } from "react";
import * as d3 from "d3";
import * as topojson from "topojson-client";
import type { DistrictType, DistrictOfficialMap, DistrictRep, RecentlyRedrawn } from "@/app/actions/districts";
import { ACTIVE_STATE } from "@/lib/stateConfig";
import { partyGroup, partyLabel, type PartyGroup } from "@/lib/party";

const STATES_URL   = "https://cdn.jsdelivr.net/npm/us-atlas@3/states-10m.json";
const COUNTIES_URL = "https://cdn.jsdelivr.net/npm/us-atlas@3/counties-10m.json";

const DISTRICT_URLS: Record<DistrictType, string> = {
  congressional: "/districts/congressional.geojson",
  house:         "/districts/house_districts_wa.geojson",
  senate:        "/districts/senate_districts_wa.geojson",
};

// GeoJSON property key that holds the (zero-padded) district number
const DISTRICT_NUM_KEY: Record<DistrictType, string> = {
  congressional: "CD119FP",
  house:         "SLDLST",
  senate:        "SLDUST",
};

// Module-level fallback — replaced at runtime by prop from Supabase
const EMPTY_REDRAWN: Record<DistrictType, Set<string>> = {
  congressional: new Set(),
  house:         new Set(),
  senate:        new Set(),
};

const FILL                 = "#B5D4F4";
const FILL_HOVER           = "#185FA5";
const FILL_MUTED           = "#D3D1C7";
const FILL_HIGHLIGHT_LIGHT = "#E24B4A";
const FILL_HIGHLIGHT_DARK  = "#185FA5";
// District fills by party of the sitting representative(s). Split House districts use the striped pattern.
const PARTY_FILL: Record<PartyGroup, string> = { democratic: "#185FA5", republican: "#E24B4A", other: "#B4B2A9" };
const SPLIT_FILL           = "url(#party-split)";
const DISTRICT_OPACITY     = 0.62;
const DISTRICT_OPACITY_HOVER = 0.92;
const STROKE               = "#ffffff";
const WIDTH                = 960;
const HEIGHT               = 600;
const WA_FIPS              = ACTIVE_STATE.fips;
const ZOOM_DURATION        = 750;

const WA_COUNTY_NAMES: Record<string, string> = {
  "53001": "Adams",        "53003": "Asotin",       "53005": "Benton",
  "53007": "Chelan",       "53009": "Clallam",      "53011": "Clark",
  "53013": "Columbia",     "53015": "Cowlitz",      "53017": "Douglas",
  "53019": "Ferry",        "53021": "Franklin",     "53023": "Garfield",
  "53025": "Grant",        "53027": "Grays Harbor", "53029": "Island",
  "53031": "Jefferson",    "53033": "King",          "53035": "Kitsap",
  "53037": "Kittitas",     "53039": "Klickitat",    "53041": "Lewis",
  "53043": "Lincoln",      "53045": "Mason",         "53047": "Okanogan",
  "53049": "Pacific",      "53051": "Pend Oreille", "53053": "Pierce",
  "53055": "San Juan",     "53057": "Skagit",        "53059": "Skamania",
  "53061": "Snohomish",    "53063": "Spokane",       "53065": "Stevens",
  "53067": "Thurston",     "53069": "Wahkiakum",    "53071": "Walla Walla",
  "53073": "Whatcom",      "53075": "Whitman",       "53077": "Yakima",
};

let waCountiesCache: GeoJSON.Feature[] | null = null;
const geoJsonCache = new Map<string, GeoJSON.FeatureCollection>();

interface DistrictTooltip {
  x: number;
  y: number;
  title: string;
  reps: string[];
}

interface DistrictPicker {
  x: number;
  y: number;
  title: string;
  reps: DistrictRep[];
}

interface Props {
  initialState?:      string;
  /** County to show highlighted when the map opens already zoomed into the initial state. */
  initialCounty?:     string;
  onStateClick?:      (fipsId: string) => void;
  onStateReset?:      () => void;
  onCountyClick?:     (countyName: string) => void;
  /** Called with true when the map zooms into a state and false when it zooms back out. */
  onStateViewChange?: (inState: boolean) => void;
  districtType?:      DistrictType | null;
  districtOfficials?: DistrictOfficialMap;
  recentlyRedrawn?:   RecentlyRedrawn;
}

interface SimpleTooltip { x: number; y: number; name: string; live: boolean }

const STATE_NAMES: Record<string, string> = {
  "01":"Alabama","02":"Alaska","04":"Arizona","05":"Arkansas","06":"California","08":"Colorado",
  "09":"Connecticut","10":"Delaware","11":"District of Columbia","12":"Florida","13":"Georgia",
  "15":"Hawaii","16":"Idaho","17":"Illinois","18":"Indiana","19":"Iowa","20":"Kansas","21":"Kentucky",
  "22":"Louisiana","23":"Maine","24":"Maryland","25":"Massachusetts","26":"Michigan","27":"Minnesota",
  "28":"Mississippi","29":"Missouri","30":"Montana","31":"Nebraska","32":"Nevada","33":"New Hampshire",
  "34":"New Jersey","35":"New Mexico","36":"New York","37":"North Carolina","38":"North Dakota",
  "39":"Ohio","40":"Oklahoma","41":"Oregon","42":"Pennsylvania","44":"Rhode Island",
  "45":"South Carolina","46":"South Dakota","47":"Tennessee","48":"Texas","49":"Utah","50":"Vermont",
  "51":"Virginia","53":"Washington","54":"West Virginia","55":"Wisconsin","56":"Wyoming",
};
interface CountyTooltip { x: number; y: number; name: string }

export function USMap({
  initialState,
  initialCounty,
  onStateClick,
  onStateReset,
  onCountyClick,
  onStateViewChange,
  districtType,
  districtOfficials,
  recentlyRedrawn,
}: Props) {
  const containerRef          = useRef<HTMLDivElement>(null);
  const svgRef                = useRef<SVGSVGElement>(null);
  const onClickRef            = useRef(onStateClick);
  const onStateResetRef       = useRef(onStateReset);
  const onCountyClickRef      = useRef(onCountyClick);
  const resetRef              = useRef<(() => void) | null>(null);
  const initialStateRef       = useRef(initialState);
  const inStateViewRef        = useRef(false);
  const waFeatureRef          = useRef<GeoJSON.Feature | null>(null);
  const highlightedCountyRef  = useRef<string | null>(null);
  const pendingHighlightRef   = useRef<string | null>(initialState ? initialCounty ?? null : null);
  const districtTypeRef       = useRef(districtType ?? null);
  const districtOfficialsRef  = useRef(districtOfficials ?? null);
  const recentlyRedrawnRef    = useRef<Record<DistrictType, Set<string>>>(EMPTY_REDRAWN);
  const updateDistrictRef     = useRef<((type: DistrictType | null) => Promise<void>) | null>(null);

  const [inStateView,     setInStateView]     = useState(false);
  const [simpleTooltip,   setSimpleTooltip]   = useState<SimpleTooltip | null>(null);
  const [countyTooltip,   setCountyTooltip]   = useState<CountyTooltip | null>(null);
  const [districtTooltip, setDistrictTooltip] = useState<DistrictTooltip | null>(null);
  // Shown when a clicked district has more than one representative (State House has two seats).
  const [districtPicker, setDistrictPicker] = useState<DistrictPicker | null>(null);
  const [mapLoading,      setMapLoading]      = useState(true);
  const [mapError,        setMapError]        = useState<string | null>(null);

  const onViewChangeRef = useRef(onStateViewChange);
  useEffect(() => { onViewChangeRef.current = onStateViewChange; });
  useEffect(() => { onViewChangeRef.current?.(inStateView); }, [inStateView]);
  useEffect(() => { onClickRef.current = onStateClick; });
  useEffect(() => { onStateResetRef.current = onStateReset; });
  useEffect(() => { onCountyClickRef.current = onCountyClick; });
  useEffect(() => { districtTypeRef.current = districtType ?? null; }, [districtType]);
  useEffect(() => {
    if (!districtPicker) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setDistrictPicker(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [districtPicker]);
  useEffect(() => {
    districtOfficialsRef.current = districtOfficials ?? null;
    // colors depend on who holds each seat, so redraw an open district layer when that data arrives
    if (districtTypeRef.current) updateDistrictRef.current?.(districtTypeRef.current);
  }, [districtOfficials]);
  useEffect(() => {
    recentlyRedrawnRef.current = recentlyRedrawn
      ? {
          congressional: new Set(recentlyRedrawn.congressional),
          house:         new Set(recentlyRedrawn.house),
          senate:        new Set(recentlyRedrawn.senate),
        }
      : EMPTY_REDRAWN;
  }, [recentlyRedrawn]);

  // React to districtType prop changes — delegate to the D3-managed update function
  useEffect(() => {
    updateDistrictRef.current?.(districtType ?? null);
    if (districtType) setDistrictTooltip(null);
  }, [districtType]);

  useEffect(() => {
    const svgEl       = svgRef.current;
    const containerEl = containerRef.current;
    if (!svgEl || !containerEl) return;

    let cancelled   = false;
    let countyDrawn = false;

    const svg        = d3.select(svgEl);
    // Scale/offset chosen so Alaska and Hawaii keep a margin inside the frame
    // (at 1300 the Aleutians were clipped at the left edge).
    const projection = d3.geoAlbersUsa().scale(1150).translate([WIDTH / 2 + 33, HEIGHT / 2 - 5]);
    const pathGen    = d3.geoPath().projection(projection);

    const defs = svg.append("defs");
    const split = defs.append("pattern").attr("id", "party-split").attr("patternUnits", "userSpaceOnUse")
      .attr("width", 8).attr("height", 8).attr("patternTransform", "rotate(45)");
    split.append("rect").attr("width", 4).attr("height", 8).attr("fill", PARTY_FILL.democratic);
    split.append("rect").attr("x", 4).attr("width", 4).attr("height", 8).attr("fill", PARTY_FILL.republican);

    const zoomGroup      = svg.append("g");
    const statesLayer    = zoomGroup.append("g");
    const countiesLayer  = zoomGroup.append("g");
    const districtsLayer = zoomGroup.append("g");

    // Let d3 enforce the pan limits itself (extent + translateExtent). Clamping the
    // transform by hand after d3 computed it made wheel zoom drift away from the
    // cursor, because d3's internal state and the drawn state disagreed.
    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 8])
      .extent([[0, 0], [WIDTH, HEIGHT]])
      .translateExtent([[0, 0], [WIDTH, HEIGHT]])
      .on("zoom", (ev) => {
        const { k, x, y } = ev.transform;
        zoomGroup.attr("transform", `translate(${x},${y}) scale(${k})`);
      });
    svg.call(zoom);

    function onWheel(e: WheelEvent) { e.preventDefault(); }
    svgEl.addEventListener("wheel", onWheel, { passive: false });

    function zoomToFeature(feature: GeoJSON.Feature) {
      const [[x0, y0], [x1, y1]] = pathGen.bounds(feature);
      const scale = Math.min(8, 0.85 / Math.max((x1 - x0) / WIDTH, (y1 - y0) / HEIGHT));
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const target = d3.zoomIdentity.translate(WIDTH / 2, HEIGHT / 2).scale(scale).translate(-cx, -cy);
      // Lock the view to this state: it cannot be zoomed out past the fitted view, and the
      // pan area is the fitted view itself, so the rest of the map stays out of reach until
      // the user leaves the state. Zooming in still pans freely inside the state.
      const halfW = WIDTH / (2 * scale);
      const halfH = HEIGHT / (2 * scale);
      const stateExtent: [[number, number], [number, number]] = [[cx - halfW, cy - halfH], [cx + halfW, cy + halfH]];
      zoom.scaleExtent([scale, scale * 4]).translateExtent(stateExtent);
      const bounded = zoom.constrain()(target, [[0, 0], [WIDTH, HEIGHT]], stateExtent);
      svg.transition("zoom").duration(ZOOM_DURATION).call(zoom.transform, bounded);
    }

    function highlightFill() {
      return document.documentElement.classList.contains("dark") ? FILL_HIGHLIGHT_DARK : FILL_HIGHLIGHT_LIGHT;
    }

    function applyCountyHighlight(countyName: string | null) {
      const hFill = highlightFill();
      highlightedCountyRef.current = countyName;
      countiesLayer
        .selectAll<SVGPathElement, GeoJSON.Feature>("path")
        .transition("highlight").duration(200)
        .attr("fill", (d) => WA_COUNTY_NAMES[String(d.id ?? "")] === countyName ? hFill : FILL);
    }

    // ── District helpers ──────────────────────────────────────────────────────

    function getDistrictNum(feature: GeoJSON.Feature, type: DistrictType): string {
      const raw = (feature.properties ?? {})[DISTRICT_NUM_KEY[type]] as string ?? "0";
      return String(parseInt(raw, 10)); // strip leading zeros
    }

    function getDistrictReps(feature: GeoJSON.Feature, type: DistrictType): DistrictRep[] {
      const officials = districtOfficialsRef.current;
      if (!officials) return [];
      const num = getDistrictNum(feature, type);
      if (type === "congressional") return officials.congressional[num] ? [officials.congressional[num]] : [];
      if (type === "senate")        return officials.senate[num]        ? [officials.senate[num]]        : [];
      return officials.house[num] ?? [];
    }

    function districtFill(feature: GeoJSON.Feature, type: DistrictType): string {
      const groups = new Set(getDistrictReps(feature, type).map((r) => partyGroup(r.party)));
      if (groups.has("democratic") && groups.has("republican")) return SPLIT_FILL;
      if (groups.has("democratic")) return PARTY_FILL.democratic;
      if (groups.has("republican")) return PARTY_FILL.republican;
      return PARTY_FILL.other;
    }

    function relPos(ev: MouseEvent) {
      const r = containerEl!.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    }

    // ── District layer ────────────────────────────────────────────────────────

    updateDistrictRef.current = async (type: DistrictType | null) => {
      if (!inStateViewRef.current) return;
      districtsLayer.selectAll("path").remove();
      setDistrictTooltip(null);
      setDistrictPicker(null);

      if (!type) {
        countiesLayer.selectAll<SVGPathElement, GeoJSON.Feature>("path")
          .attr("pointer-events", "all")
          .transition().duration(300).attr("opacity", 1);
        return;
      }

      // Hide counties while districts are shown
      countiesLayer.selectAll<SVGPathElement, GeoJSON.Feature>("path")
        .attr("pointer-events", "none")
        .transition().duration(200).attr("opacity", 0);

      const url = DISTRICT_URLS[type];
      let geoData = geoJsonCache.get(url);
      if (!geoData) {
        try {
          geoData = await d3.json(url) as GeoJSON.FeatureCollection;
          geoJsonCache.set(url, geoData);
        } catch { return; }
      }
      if (!inStateViewRef.current || cancelled) return;

      const redrawn = recentlyRedrawnRef.current[type];

      districtsLayer
        .selectAll<SVGPathElement, GeoJSON.Feature>("path")
        .data(geoData.features)
        .join("path")
        .attr("fill", (d) => districtFill(d, type))
        .attr("fill-opacity", DISTRICT_OPACITY)
        .attr("stroke", STROKE)
        .attr("stroke-width", 1.5)
        .attr("stroke-linejoin", "round")
        .attr("vector-effect", "non-scaling-stroke")
        .attr("stroke-dasharray", (d) => redrawn.has(getDistrictNum(d, type)) ? "6 3" : "none")
        .attr("cursor", "pointer")
        .attr("pointer-events", "all")
        .attr("opacity", 0)
        .attr("d", (d) => pathGen(d) ?? "")
        .on("mouseenter", function (ev, d) {
          d3.select(this).transition().duration(120).attr("fill-opacity", DISTRICT_OPACITY_HOVER);
          const props   = d.properties ?? {};
          const title   = (props.NAMELSAD as string) ?? getDistrictNum(d, type);
          const reps    = getDistrictReps(d, type);
          const repNames = reps.length ? reps.map((r) => `${r.name} · ${partyLabel(r.party)}`) : ["No representative on file"];
          setDistrictTooltip({ ...relPos(ev), title, reps: repNames });
        })
        .on("mousemove", (ev) => {
          setDistrictTooltip((prev) => prev ? { ...prev, ...relPos(ev) } : null);
        })
        .on("mouseleave", function () {
          d3.select(this).transition().duration(120).attr("fill-opacity", DISTRICT_OPACITY);
          setDistrictTooltip(null);
        })
        .on("click", (ev, d) => {
          const reps = getDistrictReps(d, type);
          if (reps.length === 0) return;
          if (reps.length === 1) { window.location.href = `/officials/${reps[0].id}`; return; }
          // Two or more seats: let the visitor choose which representative to open.
          const title = (d.properties?.NAMELSAD as string) ?? `District ${getDistrictNum(d, type)}`;
          setDistrictTooltip(null);
          setDistrictPicker({ ...relPos(ev), title, reps });
        })
        .transition("fade").duration(400).attr("opacity", 1);
    };

    // ── County layer ──────────────────────────────────────────────────────────

    async function loadCounties() {
      if (countyDrawn) return;

      if (!waCountiesCache) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let topo: any;
        try { topo = await d3.json(COUNTIES_URL); }
        catch { if (!cancelled) setMapError("Failed to load county data. Please refresh."); return; }
        if (cancelled || !inStateViewRef.current) return;
        const { features } = topojson.feature(topo, topo.objects.counties) as unknown as GeoJSON.FeatureCollection;
        waCountiesCache = features.filter((f) => String(f.id ?? "").startsWith(WA_FIPS));
      }

      if (!inStateViewRef.current) return;
      countyDrawn = true;

      const pending = pendingHighlightRef.current;
      if (pending) { highlightedCountyRef.current = pending; pendingHighlightRef.current = null; }
      const hFill = highlightFill();
      const inDistrictMode = !!districtTypeRef.current;

      countiesLayer
        .selectAll<SVGPathElement, GeoJSON.Feature>("path")
        .data(waCountiesCache!)
        .join("path")
        .attr("fill", (d) => WA_COUNTY_NAMES[String(d.id ?? "")] === highlightedCountyRef.current ? hFill : FILL)
        .attr("stroke", STROKE)
        .attr("stroke-width", 0.5)
        .attr("stroke-linejoin", "round")
        .attr("vector-effect", "non-scaling-stroke")
        .attr("cursor", "pointer")
        .attr("pointer-events", inDistrictMode ? "none" : "all")
        .attr("d", (d) => pathGen(d) ?? "")
        .attr("opacity", 0)
        .on("mouseenter", function (ev, d) {
          const name = WA_COUNTY_NAMES[String(d.id ?? "")];
          if (name) setCountyTooltip({ ...relPos(ev), name });
          if (name === highlightedCountyRef.current) return;
          d3.select(this).transition().duration(120).attr("fill", FILL_HOVER);
        })
        .on("mousemove", (ev) => {
          setCountyTooltip((prev) => prev ? { ...prev, ...relPos(ev) } : null);
        })
        .on("mouseleave", function (_, d) {
          const name = WA_COUNTY_NAMES[String(d.id ?? "")];
          setCountyTooltip(null);
          d3.select(this).transition().duration(120)
            .attr("fill", name === highlightedCountyRef.current ? highlightFill() : FILL);
        })
        .on("click", (_, d) => {
          setCountyTooltip(null);
          const fipsId     = String(d.id ?? "");
          const countyName = WA_COUNTY_NAMES[fipsId];
          // Keep the clicked county highlighted so it is clear which one is selected.
          applyCountyHighlight(countyName ?? null);
          // A county click is not a state click: reporting it as one overwrote the saved state with the
          // county's id, so coming back from a profile restored the full map.
          if (countyName) onCountyClickRef.current?.(countyName);
        })
        .transition("fade").duration(400).attr("opacity", inDistrictMode ? 0 : 1);

      // If district mode was already active when counties loaded, apply it now
      if (inDistrictMode) {
        updateDistrictRef.current?.(districtTypeRef.current);
      }
    }

    // ── Reset ─────────────────────────────────────────────────────────────────

    resetRef.current = () => {
      inStateViewRef.current = false;
      countyDrawn = false;
      highlightedCountyRef.current = null;
      pendingHighlightRef.current = null;
      setInStateView(false);
      setSimpleTooltip(null);
      setDistrictTooltip(null);

      // Leaving the state: free the full map again.
      zoom.scaleExtent([1, 8]).translateExtent([[0, 0], [WIDTH, HEIGHT]]);
      svg.transition("zoom").duration(400)
        .call(zoom.transform, d3.zoomIdentity)
        .on("end", () => {
          countiesLayer.selectAll("path").remove();
          districtsLayer.selectAll("path").remove();
          statesLayer
            .selectAll<SVGPathElement, GeoJSON.Feature>("path")
            .attr("fill", FILL).attr("pointer-events", "auto").attr("cursor", "pointer");
        });
    };

    // ── county-highlight event (address lookup) ───────────────────────────────

    function handleCountyHighlight(e: Event) {
      const county = (e as CustomEvent<{ county: string | null }>).detail?.county;
      if (county === undefined) return;

      if (!inStateViewRef.current) {
        const waFeature = waFeatureRef.current;
        if (!waFeature) return;
        pendingHighlightRef.current = county;
        inStateViewRef.current = true;
        setInStateView(true);
        setSimpleTooltip(null);
        statesLayer.selectAll<SVGPathElement, GeoJSON.Feature>("path")
          .filter((f) => String(f.id ?? "") !== WA_FIPS)
          .transition().duration(ZOOM_DURATION)
          .attr("fill", FILL_MUTED).attr("pointer-events", "none").attr("cursor", "default");
        zoomToFeature(waFeature);
        loadCounties();
      } else if (countyDrawn) {
        applyCountyHighlight(county);
      } else {
        pendingHighlightRef.current = county;
      }
    }

    window.addEventListener("communeusa:county-highlight", handleCountyHighlight);

    // ── state-select event (state dropdown on the Elections page) ─────────────
    // detail.fips = "53" zooms into Washington; null zooms back out.
    function handleStateSelect(e: Event) {
      const fips = (e as CustomEvent<{ fips: string | null }>).detail?.fips;
      if (fips === undefined) return;
      if (fips === null) {
        if (inStateViewRef.current) resetRef.current?.();
        return;
      }
      if (fips !== WA_FIPS || inStateViewRef.current) return;
      const waFeature = waFeatureRef.current;
      if (!waFeature) return;
      inStateViewRef.current = true;
      setInStateView(true);
      setSimpleTooltip(null);
      statesLayer.selectAll<SVGPathElement, GeoJSON.Feature>("path")
        .filter((f) => String(f.id ?? "") !== WA_FIPS)
        .transition().duration(ZOOM_DURATION)
        .attr("fill", FILL_MUTED).attr("pointer-events", "none").attr("cursor", "default");
      zoomToFeature(waFeature);
      loadCounties();
    }
    window.addEventListener("communeusa:state-select", handleStateSelect);

    // ── State layer ───────────────────────────────────────────────────────────

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    d3.json(STATES_URL).then((topo: any) => {
      if (cancelled || !topo) return;
      setMapLoading(false);

      const { features } = topojson.feature(topo, topo.objects.states) as unknown as GeoJSON.FeatureCollection;
      waFeatureRef.current = features.find((f) => String(f.id ?? "") === WA_FIPS) ?? null;

      statesLayer
        .selectAll<SVGPathElement, GeoJSON.Feature>("path")
        .data(features)
        .join("path")
        .attr("fill", FILL)
        .attr("stroke", STROKE)
        .attr("stroke-width", 0.5)
        .attr("stroke-linejoin", "round")
        .attr("vector-effect", "non-scaling-stroke")
        .attr("cursor", "pointer")
        .attr("d", (d) => pathGen(d) ?? "")
        .on("mouseenter", function (ev, d) {
          if (inStateViewRef.current) return;
          d3.select(this).transition().duration(120).attr("fill", FILL_HOVER);
          const id = String(d.id ?? "");
          setSimpleTooltip({ ...relPos(ev), name: STATE_NAMES[id] ?? "", live: id === WA_FIPS });
        })
        .on("mousemove", (ev) => {
          if (inStateViewRef.current) return;
          setSimpleTooltip((prev) => prev ? { ...prev, ...relPos(ev) } : null);
        })
        .on("mouseleave", function () {
          d3.select(this).transition().duration(120).attr("fill", FILL);
          setSimpleTooltip(null);
        })
        .on("click", (_, d) => {
          if (inStateViewRef.current) return;
          const fipsId = String(d.id ?? "");
          if (fipsId !== WA_FIPS) return;
          onClickRef.current?.(fipsId);
          inStateViewRef.current = true;
          setInStateView(true);
          setSimpleTooltip(null);
          statesLayer.selectAll<SVGPathElement, GeoJSON.Feature>("path")
            .filter((f) => String(f.id ?? "") !== WA_FIPS)
            .transition().duration(ZOOM_DURATION)
            .attr("fill", FILL_MUTED).attr("pointer-events", "none").attr("cursor", "default");
          zoomToFeature(d);
          loadCounties();
        });

      if (initialStateRef.current === WA_FIPS) {
        const waFeature = waFeatureRef.current;
        if (waFeature) {
          inStateViewRef.current = true;
          setInStateView(true);
          statesLayer.selectAll<SVGPathElement, GeoJSON.Feature>("path")
            .filter((f) => String(f.id ?? "") !== WA_FIPS)
            .attr("fill", FILL_MUTED).attr("pointer-events", "none").attr("cursor", "default");
          zoomToFeature(waFeature);
          loadCounties();
        }
      }
    }).catch(() => {
      if (!cancelled) { setMapLoading(false); setMapError("Failed to load map data. Please refresh."); }
    });

    return () => {
      cancelled = true;
      svgEl.removeEventListener("wheel", onWheel);
      window.removeEventListener("communeusa:county-highlight", handleCountyHighlight);
      window.removeEventListener("communeusa:state-select", handleStateSelect);
      svg.on(".zoom", null);
      svg.selectAll("*").remove();
      updateDistrictRef.current = null;
    };
  }, []);

  return (
    <div ref={containerRef} className="relative w-full pointer-events-none">
      {mapLoading && !mapError && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <p className="text-sm text-muted">Loading map…</p>
        </div>
      )}
      {mapError && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <p className="text-sm text-brand-red">{mapError}</p>
        </div>
      )}
      <svg
        ref={svgRef}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width="100%"
        style={{ display: "block", touchAction: "none", pointerEvents: "auto" }}
        role="img"
        aria-label="Interactive map of Washington State"
      />

      {inStateView && (
        <button
          onClick={() => { resetRef.current?.(); onStateResetRef.current?.(); }}
          style={{ pointerEvents: "auto" }}
          className="absolute top-3 left-3 flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 text-sm font-medium text-fg shadow-sm hover:bg-fg/5 hover:text-brand-primary dark:hover:text-brand-light-blue transition-colors"
        >
          ← All States
        </button>
      )}

      {/* "Coming soon" tooltip for non-WA states */}
      {simpleTooltip && !inStateView && (
        <div
          className="pointer-events-none absolute rounded-md bg-brand-navy px-2.5 py-1 text-xs font-medium text-white shadow-md whitespace-nowrap"
          style={{ left: simpleTooltip.x, top: simpleTooltip.y - 36, transform: "translateX(-50%)" }}
        >
          {simpleTooltip.name}
          {!simpleTooltip.live && <span className="ml-1.5 font-normal opacity-75">Coming soon</span>}
        </div>
      )}

      {/* County name on hover */}
      {countyTooltip && inStateView && !districtTooltip && (
        <div
          className="pointer-events-none absolute rounded-md bg-brand-navy px-2.5 py-1 text-xs font-medium text-white shadow-md whitespace-nowrap"
          style={{ left: countyTooltip.x, top: countyTooltip.y - 36, transform: "translateX(-50%)" }}
        >
          {countyTooltip.name} County
        </div>
      )}

      {/* District legend with seat counts */}
      {districtType && inStateView && districtOfficials && (() => {
        const seats: DistrictRep[] =
          districtType === "congressional" ? Object.values(districtOfficials.congressional)
          : districtType === "senate" ? Object.values(districtOfficials.senate)
          : Object.values(districtOfficials.house).flat();
        const count = (g: PartyGroup) => seats.filter((r) => partyGroup(r.party) === g).length;
        const label = districtType === "congressional" ? "U.S. House seats" : districtType === "senate" ? "State Senate seats" : "State House seats";
        const hasSplit = districtType === "house"
          && Object.values(districtOfficials.house).some((rs) => new Set(rs.map((r) => partyGroup(r.party))).size > 1);
        return (
          <div className="pointer-events-none absolute bottom-3 left-3 rounded-xl border border-line bg-surface/95 px-3 py-2 text-xs shadow-sm">
            <p className="font-semibold text-fg">{label}</p>
            <p className="mt-1 flex items-center gap-1.5 text-muted"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: PARTY_FILL.democratic }} />Democratic {count("democratic")}</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-muted"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: PARTY_FILL.republican }} />Republican {count("republican")}</p>
            {count("other") > 0 && (
              <p className="mt-0.5 flex items-center gap-1.5 text-muted"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: PARTY_FILL.other }} />Other or none listed {count("other")}</p>
            )}
            {hasSplit && (
              <p className="mt-0.5 flex items-center gap-1.5 text-muted"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: "repeating-linear-gradient(45deg, #185FA5 0 3px, #E24B4A 3px 6px)" }} />Striped: split between parties</p>
            )}
          </div>
        );
      })()}

      {/* District hover tooltip */}
      {districtTooltip && (
        <div
          className="pointer-events-none absolute rounded-xl border border-line bg-surface px-3 py-2 shadow-lg whitespace-nowrap"
          style={{ left: districtTooltip.x, top: districtTooltip.y - 64, transform: "translateX(-50%)" }}
        >
          <p className="text-xs font-semibold text-fg">
            {districtTooltip.title}
          </p>
          {districtTooltip.reps.map((name, i) => (
            <p key={i} className="text-xs text-muted mt-0.5">
              {name}
            </p>
          ))}
        </div>
      )}
      {/* Choose between the representatives of a district with more than one seat */}
      {districtPicker && (
        <>
          <div className="pointer-events-auto absolute inset-0 z-20" onClick={() => setDistrictPicker(null)} aria-hidden />
          <div
            role="dialog"
            aria-label={`Choose a representative for ${districtPicker.title}`}
            className="pointer-events-auto absolute z-30 w-64 rounded-xl border border-line bg-surface p-3 shadow-lg"
            style={{
              left: Math.max(136, Math.min(districtPicker.x, (containerRef.current?.clientWidth ?? 640) - 136)),
              top: Math.max(8, Math.min(districtPicker.y + 10, (containerRef.current?.clientHeight ?? 420) - 190)),
              transform: "translateX(-50%)",
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-semibold text-fg">{districtPicker.title}</p>
              <button
                type="button"
                onClick={() => setDistrictPicker(null)}
                aria-label="Close"
                className="-mt-0.5 rounded px-1 text-sm leading-none text-muted hover:text-fg"
              >
                ×
              </button>
            </div>
            <p className="mt-0.5 text-xs text-muted">Choose a representative</p>
            <ul className="mt-2 space-y-1.5">
              {districtPicker.reps.map((r) => (
                <li key={r.id}>
                  <a
                    href={`/officials/${r.id}`}
                    className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-2 text-xs hover:bg-line/40"
                  >
                    <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: PARTY_FILL[partyGroup(r.party)] }} />
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-fg">{r.name}</span>
                      <span className="block text-muted">{partyLabel(r.party)}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
