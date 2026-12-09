"use server";

import { supabase } from "@/lib/supabase";
import { ACTIVE_STATE } from "@/lib/stateConfig";

export interface ElectionCandidate {
  id: string;
  name: string;
  party: string | null;
  is_incumbent: boolean;
  official_id: string | null;
  website: string | null;
  ballotpedia_url: string | null;
  votes: number | null;
  vote_pct: number | null;
  outcome: "advanced" | "won" | null;
}

export interface ElectionCycle {
  date: string;
  type: "primary" | "general" | "special";
}

export interface Election {
  id: string;
  office_name: string;
  level: string;
  election_date: string | null;
  primary_date: string | null;
  filing_deadline: string | null;
  description: string | null;
  source_url: string | null;
  seats: number | null;
  results_status: "unofficial" | "certified" | null;
  results_updated_at: string | null;
  election_type: "primary" | "general" | "special" | null;
  candidates: ElectionCandidate[];
}

export interface CandidateDetail {
  id: string;
  name: string;
  party: string | null;
  is_incumbent: boolean;
  official_id: string | null;
  website: string | null;
  ballotpedia_url: string | null;
  election: {
    id: string;
    office_name: string;
    level: string;
    election_date: string | null;
  };
}

export interface CandidatePosition {
  id: string;
  issue_area: string | null;
  position_statement: string | null;
  source_url: string | null;
}

export interface CandidateEndorsement {
  id: string;
  endorser_name: string | null;
  endorser_type: string | null;
  endorsement_date: string | null;
  source_url: string | null;
}

// ── Internal types ─────────────────────────────────────────────────────────

type ElectionRow = Omit<Election, "candidates">;

const ELECTION_SELECT =
  "id, office_name, level, election_date, primary_date, filing_deadline, description, source_url, seats, results_status, results_updated_at, election_type";

// ── Helpers ────────────────────────────────────────────────────────────────

// Strip trailing district numbers and status parentheticals scraped from Ballotpedia.
function sanitizeCandidateName(name: string): string {
  return name
    .replace(/\s+\d+\s*$/, "")                  // "Jeff Holy 6" → "Jeff Holy"
    .replace(/\s*\(Unofficially [^)]+\)/gi, "")  // "(Unofficially withdrew)"
    .replace(/\s*\(withdrew\)/gi, "")
    .trim();
}

// Known text strings scraped from Ballotpedia table UI rather than actual candidates.
const CANDIDATE_NOISE = new Set([
  "submit photo",
  "other/write-in votes",
  "write-in",
  "popular votes",
  "popular vote",
]);

function isValidCandidateName(name: string): boolean {
  if (name.length < 2) return false;
  // Vote counts, percentages, district numbers, citation markers
  if (/^[\d\s\[\].,\-()/%]+$/.test(name)) return false;
  // Known Ballotpedia UI noise
  if (CANDIDATE_NOISE.has(name.toLowerCase())) return false;
  return true;
}

// Filter elections that are not meaningful WA races:
//   - other-state elections stored under WA's state_id by the scraper
//   - Ballotpedia category/overview pages (not specific races)
function isWARelevantElection(election: ElectionRow): boolean {
  const name = election.office_name ?? "";
  // Other states' named elections: "election(s) in [not Washington]"
  if (/\belections? in (?!washington\b)/i.test(name)) return false;
  // National category pages with no specific seat
  if (/^united states (senate|house|congress) (elections?|primaries?)$/i.test(name)) return false;
  if (/^united states house of representatives elections$/i.test(name)) return false;
  if (/party (battleground )?primaries$/i.test(name)) return false;
  if (/^special elections to the \d+/i.test(name)) return false;
  if (/^list of (congressional|u\.s\.)/i.test(name)) return false;
  if (/^washington elections$/i.test(name)) return false;
  if (/^west virginia\b/i.test(name)) return false;
  // WA bundle/category pages (list many seats, no specific candidates)
  if (/^wa state legislature\b/i.test(name)) return false;
  if (/^multiple wa\b/i.test(name)) return false;
  if (/^u\.s\. house.+\ball wa\b/i.test(name)) return false;
  if (/\bstate (senate|house) elections$/i.test(name)) return false;
  if (/^united states (senate|house).+elections in washington$/i.test(name)) return false;
  // National multi-state category pages that leaked into the WA dataset
  if (/^state (executive|judicial|supreme court|appellate|legislative)/i.test(name)) return false;
  if (/^local (trial court|ballot measure) (judicial )?elections/i.test(name)) return false;
  if (/^(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|west virginia|wisconsin|wyoming)\b/i.test(name)) return false;
  return true;
}

async function attachCandidates(elections: ElectionRow[]): Promise<Election[]> {
  if (!elections.length) return [];
  const ids = elections.map((e) => e.id);
  const rows: (ElectionCandidate & { election_id: string })[] = [];
  // Chunked so the request address stays short and each answer stays under the 1000 row cap.
  for (let i = 0; i < ids.length; i += 60) {
    const { data, error } = await supabase
      .from("candidates")
      .select(
        "id, election_id, name, party, is_incumbent, official_id, website, ballotpedia_url, votes, vote_pct, outcome",
      )
      .eq("status", "verified")
      .in("election_id", ids.slice(i, i + 60))
      .order("votes", { ascending: false, nullsFirst: false });
    if (error) console.error("attachCandidates:", error.message);
    rows.push(...((data ?? []) as (ElectionCandidate & { election_id: string })[]));
  }
  const byElection = new Map<string, ElectionCandidate[]>();
  for (const c of rows) {
    const cleanName = sanitizeCandidateName(c.name);
    if (!isValidCandidateName(cleanName)) continue;
    const list = byElection.get(c.election_id) ?? [];
    list.push({ ...c, name: cleanName });
    byElection.set(c.election_id, list);
  }
  return elections.map((e) => ({ ...e, candidates: byElection.get(e.id) ?? [] }));
}

async function dedupeAndAttach(rows: ElectionRow[]): Promise<Election[]> {
  const seen = new Set<string>();
  const unique: ElectionRow[] = [];
  for (const r of rows) {
    if (!seen.has(r.id) && isWARelevantElection(r)) {
      seen.add(r.id);
      unique.push(r);
    }
  }
  return attachCandidates(unique);
}

// ── Location helpers ───────────────────────────────────────────────────────

/** Every election date we hold results for, newest first (for the year and election picker). */
export async function getElectionCycles(): Promise<ElectionCycle[]> {
  const seen = new Map<string, ElectionCycle>();
  for (let from = 0; from < 10000; from += 1000) {
    const { data, error } = await supabase
      .from("elections")
      .select("election_date, election_type")
      .not("election_date", "is", null)
      .not("election_type", "is", null)
      .range(from, from + 999);
    if (error) { console.error("getElectionCycles:", error.message); break; }
    for (const r of data ?? []) {
      const date = r.election_date as string;
      if (!seen.has(date)) seen.set(date, { date, type: r.election_type as ElectionCycle["type"] });
    }
    if (!data || data.length < 1000) break;
  }
  return [...seen.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

export async function getWACounties(): Promise<{ id: string; name: string }[]> {
  const { data: state } = await supabase
    .from("states")
    .select("id")
    .eq("abbreviation", ACTIVE_STATE.abbr)
    .single();
  if (!state) return [];
  const { data } = await supabase
    .from("counties")
    .select("id, name")
    .eq("state_id", state.id)
    .order("name");
  return (data ?? []) as { id: string; name: string }[];
}

export async function getWACities(): Promise<{ id: string; name: string }[]> {
  const { data: state } = await supabase
    .from("states")
    .select("id")
    .eq("abbreviation", ACTIVE_STATE.abbr)
    .single();
  if (!state) return [];
  const { data } = await supabase
    .from("municipalities")
    .select("id, name")
    .eq("state_id", state.id)
    .order("name");
  return (data ?? []) as { id: string; name: string }[];
}

// ── Elections ──────────────────────────────────────────────────────────────

export async function getElectionsByLocation(
  stateAbbr: string,
  rawCounty?: string | null,
  rawCity?: string | null,
  electionDate?: string | null,
): Promise<Election[]> {
  const { data: stateRow } = await supabase
    .from("states")
    .select("id")
    .eq("abbreviation", stateAbbr.toUpperCase())
    .single();
  if (!stateRow) return [];
  const stateId = stateRow.id as string;

  let countyId: string | null = null;
  if (rawCounty) {
    const bare = rawCounty.replace(/\s+county$/i, "").trim();
    const { data } = await supabase
      .from("counties")
      .select("id")
      .eq("state_id", stateId)
      .ilike("name", bare)
      .maybeSingle();
    countyId = (data?.id as string) ?? null;
  }

  let municipalityId: string | null = null;
  if (rawCity) {
    console.log("[elections] resolving city:", rawCity);
    const { data } = await supabase
      .from("municipalities")
      .select("id")
      .eq("state_id", stateId)
      .ilike("name", rawCity)
      .maybeSingle();
    municipalityId = (data?.id as string) ?? null;
    console.log("[elections] municipality_id:", municipalityId ?? "NOT FOUND");
  }

  const queries: PromiseLike<ElectionRow[]>[] = [
    supabase
      .from("elections")
      .select(ELECTION_SELECT)
      .eq("state_id", stateId)
      .in("level", ["federal", "state"])
      .is("county_id", null)
      .is("municipality_id", null)
      .match(electionDate ? { election_date: electionDate } : {})
      .order("election_date")
      .then(({ data }) => (data ?? []) as ElectionRow[]),
  ];

  if (countyId) {
    queries.push(
      supabase
        .from("elections")
        .select(ELECTION_SELECT)
        .eq("county_id", countyId)
        .match(electionDate ? { election_date: electionDate } : {})
        .order("election_date")
        .then(({ data }) => (data ?? []) as ElectionRow[]),
    );
  }

  if (municipalityId) {
    queries.push(
      supabase
        .from("elections")
        .select(ELECTION_SELECT)
        .eq("municipality_id", municipalityId)
        .match(electionDate ? { election_date: electionDate } : {})
        .order("election_date")
        .then(({ data }) => (data ?? []) as ElectionRow[]),
    );
  }

  const results = await Promise.all(queries);
  return dedupeAndAttach(results.flat());
}

export async function getElectionsForBrowse(
  countyId?: string,
  municipalityId?: string,
  electionDate?: string | null,
): Promise<Election[]> {
  if (!countyId && !municipalityId) return [];

  let stateId: string | null = null;
  if (countyId) {
    const { data } = await supabase
      .from("counties")
      .select("state_id")
      .eq("id", countyId)
      .single();
    stateId = (data?.state_id as string) ?? null;
  } else if (municipalityId) {
    const { data } = await supabase
      .from("municipalities")
      .select("state_id")
      .eq("id", municipalityId)
      .single();
    stateId = (data?.state_id as string) ?? null;
  }

  const queries: PromiseLike<ElectionRow[]>[] = [];

  if (stateId) {
    queries.push(
      supabase
        .from("elections")
        .select(ELECTION_SELECT)
        .eq("state_id", stateId)
        .in("level", ["federal", "state"])
        .is("county_id", null)
        .is("municipality_id", null)
        .match(electionDate ? { election_date: electionDate } : {})
        .order("election_date")
        .then(({ data }) => (data ?? []) as ElectionRow[]),
    );
  }

  if (countyId && stateId) {
    queries.push(
      supabase
        .from("elections")
        .select(ELECTION_SELECT)
        .eq("state_id", stateId)
        .eq("county_id", countyId)
        .match(electionDate ? { election_date: electionDate } : {})
        .order("election_date")
        .then(({ data }) => (data ?? []) as ElectionRow[]),
    );
  }

  if (municipalityId && stateId) {
    queries.push(
      supabase
        .from("elections")
        .select(ELECTION_SELECT)
        .eq("state_id", stateId)
        .eq("municipality_id", municipalityId)
        .match(electionDate ? { election_date: electionDate } : {})
        .order("election_date")
        .then(({ data }) => (data ?? []) as ElectionRow[]),
    );
  }

  const results = await Promise.all(queries);
  return dedupeAndAttach(results.flat());
}

export async function getElectionById(id: string): Promise<Election | null> {
  const { data, error } = await supabase
    .from("elections")
    .select(ELECTION_SELECT)
    .eq("id", id)
    .single();
  if (error || !data) return null;
  const elections = await attachCandidates([data as ElectionRow]);
  return elections[0] ?? null;
}

export async function getCandidateById(
  id: string,
): Promise<CandidateDetail | null> {
  const { data: candidate, error } = await supabase
    .from("candidates")
    .select(
      "id, election_id, name, party, is_incumbent, official_id, website, ballotpedia_url",
    )
    .eq("id", id)
    .single();
  if (error || !candidate) return null;

  const { data: election } = await supabase
    .from("elections")
    .select("id, office_name, level, election_date")
    .eq("id", candidate.election_id as string)
    .single();
  if (!election) return null;

  return {
    id: candidate.id as string,
    name: candidate.name as string,
    party: candidate.party as string | null,
    is_incumbent: candidate.is_incumbent as boolean,
    official_id: candidate.official_id as string | null,
    website: candidate.website as string | null,
    ballotpedia_url: candidate.ballotpedia_url as string | null,
    election: {
      id: election.id as string,
      office_name: election.office_name as string,
      level: election.level as string,
      election_date: election.election_date as string | null,
    },
  };
}

export async function getCandidatePositions(
  candidateId: string,
): Promise<CandidatePosition[]> {
  const { data, error } = await supabase
    .from("candidate_positions")
    .select("id, issue_area, position_statement, source_url")
    .eq("candidate_id", candidateId)
    .order("issue_area");
  if (error) console.error("getCandidatePositions:", error.message);
  return (data ?? []) as CandidatePosition[];
}

export async function getCandidateEndorsements(
  candidateId: string,
): Promise<CandidateEndorsement[]> {
  const { data, error } = await supabase
    .from("candidate_endorsements")
    .select("id, endorser_name, endorser_type, endorsement_date, source_url")
    .eq("candidate_id", candidateId)
    .order("endorsement_date", { ascending: false });
  if (error) console.error("getCandidateEndorsements:", error.message);
  return (data ?? []) as CandidateEndorsement[];
}
