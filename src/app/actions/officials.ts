"use server";

import { cache } from "react";
import { supabase } from "@/lib/supabase";
import { ACTIVE_STATE } from "@/lib/stateConfig";

// ── Bill description enrichment ────────────────────────────────────────────
//
// For bills where bill_description is null in the DB, we fetch a short
// description from Open States (WA state bills) or Congress.gov (federal).
// React's cache() deduplicates calls for the same bill within a single render.
// Next.js's fetch cache (revalidate: 86400) persists results across requests.

const WA_BILL_RE = /^[A-Z]+\s+\d+$/i;        // e.g. "HB 1234", "SB 567"
const FEDERAL_BILL_RE = [
  [/\bH\.?\s*R\.?\s*(\d+)/i,               "hr"],
  [/\bH\.?\s*J\.?\s*RES\.?\s*(\d+)/i,      "hjres"],
  [/\bH\.?\s*CON\.?\s*RES\.?\s*(\d+)/i,    "hconres"],
  [/\bH\.?\s*RES\.?\s*(\d+)/i,             "hres"],
  [/\bS\.?\s*J\.?\s*RES\.?\s*(\d+)/i,      "sjres"],
  [/\bS\.?\s*CON\.?\s*RES\.?\s*(\d+)/i,    "sconres"],
  [/\bS\.?\s*RES\.?\s*(\d+)/i,             "sres"],
  [/\bS\.?\s*(\d+)\b/i,                    "s"],
] as const;

function parseFederalBill(identifier: string): { type: string; num: string } | null {
  for (const [re, type] of FEDERAL_BILL_RE) {
    const m = identifier.match(re);
    if (m) return { type, num: m[1] };
  }
  return null;
}

const fetchWaStateBillDescription = cache(async (identifier: string): Promise<string | null> => {
  const apiKey = process.env.OPENSTATES_API_KEY;
  if (!apiKey) return null;
  try {
    const url =
      `https://v3.openstates.org/bills` +
      `?jurisdiction=ocd-jurisdiction%2Fcountry%3Aus%2Fstate%3A${ACTIVE_STATE.abbr.toLowerCase()}%2Fgovernment` +
      `&identifier=${encodeURIComponent(identifier)}` +
      `&apikey=${apiKey}`;
    const res = await fetch(url, { next: { revalidate: 86400 } });
    if (!res.ok) return null;
    const data = await res.json();
    const bill = (data.results as Array<Record<string, unknown>> | null)?.[0];
    if (!bill) return null;
    const abstracts = bill.abstracts as Array<{ abstract: string }> | null;
    return abstracts?.[0]?.abstract ?? (bill.title as string | null) ?? null;
  } catch {
    return null;
  }
});

const fetchFederalBillDescription = cache(async (identifier: string): Promise<string | null> => {
  const apiKey = process.env.CONGRESS_API_KEY;
  if (!apiKey) return null;
  const parsed = parseFederalBill(identifier);
  if (!parsed) return null;
  try {
    const url =
      `https://api.congress.gov/v3/bill/119/${parsed.type}/${parsed.num}` +
      `?format=json&api_key=${apiKey}`;
    const res = await fetch(url, { next: { revalidate: 86400 } });
    if (!res.ok) return null;
    const data = await res.json();
    return (data.bill?.title as string | null) ?? null;
  } catch {
    return null;
  }
});

async function enrichDescription(identifier: string): Promise<string | null> {
  if (WA_BILL_RE.test(identifier.trim())) {
    return fetchWaStateBillDescription(identifier.trim());
  }
  if (parseFederalBill(identifier)) {
    return fetchFederalBillDescription(identifier);
  }
  return null;
}

export interface Official {
  id: string;
  office_title: string | null;
  official_name: string;
  party: string | null;
  level: string;
  term_start: string | null;
  term_end: string | null;
  appointed_or_elected: string | null;
  /** Only set by queries that select it (county panel legislators and House members). */
  district?: string | null;
}

export interface VotingRecord {
  id: string;
  bill_name: string | null;
  bill_description: string | null;
  topic_category: string | null;
  vote_date: string | null;
  vote_cast: string | null;
  result: string | null;
  constituent_impact: string | null;
  source_url: string | null;
}

export interface ExecutiveAction {
  id: string;
  bill_name: string;
  bill_description: string | null;
  action: "Signed" | "Vetoed" | "Partially vetoed";
  action_date: string;
  source_url: string | null;
}

/** Bills a governor signed or vetoed. Empty (not an error) when the table is missing or has no rows. */
export async function getExecutiveActions(officialId: string): Promise<ExecutiveAction[]> {
  const { data, error } = await supabase
    .from("executive_actions")
    .select("id, bill_name, bill_description, action, action_date, source_url")
    .eq("official_id", officialId)
    .order("action_date", { ascending: false });
  if (error) {
    console.error("getExecutiveActions:", error.message);
    return [];
  }
  return (data ?? []) as ExecutiveAction[];
}

export interface CampaignFinanceRecord {
  id: string;
  donor_name: string | null;
  donor_type: string | null;
  amount: number | null;
  election_cycle: string | null;
  donation_date: string | null;
  industry_sector: string | null;
  source_url: string | null;
  filing_source: string | null;
}

export interface OfficialProfile {
  /** The city's own website, shown when the official has none of their own. */
  jurisdiction_website?: string | null;
  id: string;
  official_name: string;
  office_title: string | null;
  office_category: string | null;
  level: string;
  party: string | null;
  district: string | null;
  term_start: string | null;
  term_end: string | null;
  appointed_or_elected: string | null;
  phone: string | null;
  email: string | null;
  official_website: string | null;
  ballotpedia_url: string | null;
  key_committees: string | null;
  notes: string | null;
  source: string | null;
  source_url: string | null;
  last_verified_at: string | null;
  /** Date prior public offices were last reviewed against sources; null when not yet reviewed. */
  history_reviewed_at?: string | null;
  jurisdiction_name: string | null;
}

export async function getOfficialById(
  id: string,
): Promise<OfficialProfile | null> {
  const { data, error } = await supabase
    .from("officials")
    .select(
      "id, official_name, office_title, office_category, level, party, district, term_start, term_end, appointed_or_elected, phone, email, official_website, ballotpedia_url, key_committees, notes, source, source_url, last_verified_at, history_reviewed_at, is_active, municipalities(name, official_website), counties(name)",
    )
    .eq("id", id)
    .single();

  if (error || !data) return null;
  // Supabase returns a many-to-one FK join as a plain object, not an array.
  const raw = data as unknown as Omit<OfficialProfile, "jurisdiction_name" | "jurisdiction_website"> & {
    is_active: boolean;
    municipalities: { name: string; official_website: string | null } | null;
    counties: { name: string } | null;
  };
  // TEMP DEBUG — remove after verifying jurisdiction_name and official_website
  console.log("[getOfficialById] raw municipalities:", raw.municipalities);
  console.log("[getOfficialById] raw counties:", raw.counties);
  console.log("[getOfficialById] official_website:", raw.official_website);
  // Stale duplicate rows remain in the DB but are inactive — treat them as not found.
  if (!raw.is_active) return null;
  const jurisdiction_name = raw.municipalities?.name ?? raw.counties?.name ?? null;
  console.log("[getOfficialById] jurisdiction_name:", jurisdiction_name);
  const jurisdiction_website = raw.municipalities?.official_website ?? null;
  return { ...raw, jurisdiction_name, jurisdiction_website } as OfficialProfile;
}

export interface OfficialBio {
  bio_summary: string;
  bio_source: string | null;
  bio_source_url: string | null;
  bio_license: string | null;
}

/** Short background paragraph with its credit. Null when none is stored (or the columns do not exist yet). */
export async function getOfficialBio(officialId: string): Promise<OfficialBio | null> {
  const { data, error } = await supabase
    .from("officials")
    .select("bio_summary, bio_source, bio_source_url, bio_license")
    .eq("id", officialId)
    .single();
  if (error || !data || !data.bio_summary) return null;
  return data as OfficialBio;
}

export interface OfficialTerm {
  id: string;
  office: string;
  start_year: number;
  end_year: number | null;
  how_assumed: "elected" | "appointed" | null;
  note: string | null;
  source: string | null;
  source_url: string | null;
}

/** Years of service in each office, newest first. Empty when none are recorded yet. */
export async function getOfficialTerms(officialId: string): Promise<OfficialTerm[]> {
  const { data, error } = await supabase
    .from("official_terms")
    .select("id, office, start_year, end_year, how_assumed, note, source, source_url")
    .eq("official_id", officialId)
    .order("start_year", { ascending: false });
  if (error || !data) return [];
  return data as OfficialTerm[];
}

export async function getVotingRecords(
  officialId: string,
): Promise<VotingRecord[]> {
  const { data, error } = await supabase
    .from("voting_records")
    .select(
      "id, bill_name, bill_description, topic_category, vote_date, vote_cast, result, constituent_impact, source_url",
    )
    .eq("official_id", officialId)
    .order("vote_date", { ascending: false });

  if (error) {
    console.error("getVotingRecords:", error.message);
    return [];
  }

  const records = (data ?? []) as VotingRecord[];

  // Enrich any records missing a description from external APIs.
  // Fetches are deduplicated per bill (cache()) and cached 24 h (revalidate).
  const enriched = await Promise.all(
    records.map(async (r) => {
      if (r.bill_description || !r.bill_name) return r;
      const description = await enrichDescription(r.bill_name);
      return description ? { ...r, bill_description: description } : r;
    }),
  );

  return enriched;
}

export async function getCampaignFinance(
  officialId: string,
): Promise<CampaignFinanceRecord[]> {
  const { data, error } = await supabase
    .from("campaign_finance")
    .select(
      "id, donor_name, donor_type, amount, election_cycle, donation_date, industry_sector, source_url, filing_source",
    )
    .eq("official_id", officialId)
    .order("amount", { ascending: false, nullsFirst: false })
    .limit(50);

  if (error) {
    console.error("getCampaignFinance:", error.message);
    return [];
  }
  return (data ?? []) as CampaignFinanceRecord[];
}

export async function getFederalOfficials(stateAbbr: string): Promise<Official[]> {
  const { data: state, error: stateError } = await supabase
    .from("states")
    .select("id")
    .eq("abbreviation", stateAbbr.toUpperCase())
    .single();

  if (stateError) console.error("getFederalOfficials (state lookup):", stateError.message);
  if (!state) return [];

  const { data, error } = await supabase
    .from("officials")
    .select("id, office_title, official_name, party, level, term_start, term_end, appointed_or_elected")
    .eq("level", "federal")
    .eq("state_id", state.id)
    .eq("is_active", true)
    .not("official_name", "is", null)
    .order("office_title");

  if (error) {
    console.error("getFederalOfficials:", error.message);
    return [];
  }

  return (data ?? []) as Official[];
}

export interface OfficialSearchResult {
  id: string;
  official_name: string;
  office_title: string | null;
  level: string;
  party: string | null;
  jurisdiction_name: string | null;
}

export async function searchOfficialsByName(
  query: string,
): Promise<OfficialSearchResult[]> {
  if (query.trim().length < 2) return [];

  const { data, error } = await supabase
    .from("officials")
    .select("id, official_name, office_title, level, party, municipalities(name), counties(name)")
    .eq("is_active", true)
    .ilike("official_name", `%${query.trim()}%`)
    .order("official_name")
    .limit(30);

  if (error || !data) return [];

  return (
    data as unknown as Array<{
      id: string;
      official_name: string;
      office_title: string | null;
      level: string;
      party: string | null;
      municipalities: { name: string } | null;
      counties: { name: string } | null;
    }>
  ).map((row) => ({
    id: row.id,
    official_name: row.official_name,
    office_title: row.office_title,
    level: row.level,
    party: row.party,
    jurisdiction_name: row.municipalities?.name ?? row.counties?.name ?? null,
  }));
}

export async function getUpcomingElectionForOfficial(
  officialId: string,
): Promise<string | null> {
  const today = new Date().toISOString().split("T")[0];

  const { data: candidateRows, error: candError } = await supabase
    .from("candidates")
    .select("election_id")
    .eq("official_id", officialId);

  if (candError || !candidateRows?.length) return null;

  const electionIds = (candidateRows as { election_id: string }[])
    .map((c) => c.election_id)
    .filter(Boolean);
  if (!electionIds.length) return null;

  const { data, error } = await supabase
    .from("elections")
    .select("election_date")
    .in("id", electionIds)
    .gte("election_date", today)
    .order("election_date", { ascending: true })
    .limit(1)
    .single();

  if (error || !data) return null;
  return (data as { election_date: string }).election_date;
}

export interface OutsideMoneyGroup {
  pac_id: string;
  pac_name: string;
  committee_type: string;
  support_oppose: "support" | "oppose";
  total_amount: number;
  expenditure_count: number;
}

export interface OutsideMoneySummary {
  total_supporting: number;
  total_opposing: number;
  by_pac: OutsideMoneyGroup[];
}

export async function getOutsideMoneyForOfficial(
  officialId: string,
): Promise<OutsideMoneySummary> {
  const { data, error } = await supabase
    .from("pac_independent_expenditures")
    .select("pac_id, amount, support_oppose, pacs(name, committee_type)")
    .eq("official_id", officialId)
    .order("amount", { ascending: false });

  if (error) {
    console.error("getOutsideMoneyForOfficial:", error.message);
    return { total_supporting: 0, total_opposing: 0, by_pac: [] };
  }

  type RawRow = {
    pac_id: string;
    amount: number | null;
    support_oppose: "support" | "oppose";
    pacs: { name: string; committee_type: string } | null;
  };

  const rows = (data ?? []) as unknown as RawRow[];
  const groups = new Map<string, OutsideMoneyGroup>();
  let total_supporting = 0;
  let total_opposing = 0;

  for (const row of rows) {
    const amount = row.amount ?? 0;
    const key = `${row.pac_id}::${row.support_oppose}`;

    if (row.support_oppose === "support") total_supporting += amount;
    else total_opposing += amount;

    const existing = groups.get(key);
    if (existing) {
      existing.total_amount += amount;
      existing.expenditure_count += 1;
    } else {
      groups.set(key, {
        pac_id: row.pac_id,
        pac_name: row.pacs?.name ?? "Unknown PAC",
        committee_type: row.pacs?.committee_type ?? "other",
        support_oppose: row.support_oppose,
        total_amount: amount,
        expenditure_count: 1,
      });
    }
  }

  const by_pac = Array.from(groups.values()).sort(
    (a, b) => b.total_amount - a.total_amount,
  );
  return { total_supporting, total_opposing, by_pac };
}

export async function findOfficialIdsByNames(
  names: string[],
): Promise<Record<string, string>> {
  if (names.length === 0) return {};

  const { data, error } = await supabase
    .from("officials")
    .select("id, official_name")
    .in("official_name", names)
    .eq("is_active", true);

  if (error) console.error("findOfficialIdsByNames:", error.message);
  const map: Record<string, string> = {};
  for (const row of data ?? []) {
    map[row.official_name] = row.id;
  }
  return map;
}

export async function getCityOfficials(cityName: string): Promise<Official[]> {
  // ilike handles the Census geocoder returning city names in uppercase
  const { data: munis, error: muniError } = await supabase
    .from("municipalities")
    .select("id")
    .ilike("name", cityName)
    .limit(1);

  if (muniError) console.error("getCityOfficials (municipality lookup):", muniError.message);
  const municipality = munis?.[0];
  if (!municipality) return [];

  const { data, error } = await supabase
    .from("officials")
    .select("id, office_title, official_name, party, level, term_start, term_end, appointed_or_elected")
    .eq("municipality_id", municipality.id)
    .eq("level", "city")
    .eq("is_active", true)
    .not("official_name", "is", null)
    .order("office_title");

  if (error) {
    console.error("getCityOfficials:", error.message);
    return [];
  }
  return (data ?? []) as Official[];
}

export async function getOfficialsByCounty(
  countyName: string,
): Promise<Official[]> {
  const { data: state, error: stateError } = await supabase
    .from("states")
    .select("id")
    .eq("abbreviation", ACTIVE_STATE.abbr)
    .single();

  if (stateError) console.error("getOfficialsByCounty (state lookup):", stateError.message);
  if (!state) return [];

  const { data: county, error: countyError } = await supabase
    .from("counties")
    .select("id")
    .eq("name", countyName)
    .eq("state_id", state.id)
    .single();

  if (countyError) console.error("getOfficialsByCounty (county lookup):", countyError.message);
  if (!county) return [];

  const { data, error } = await supabase
    .from("officials")
    .select("id, office_title, official_name, party, level, term_start, term_end, appointed_or_elected")
    .eq("level", "county")
    .eq("county_id", county.id)
    .eq("is_active", true)
    .not("official_name", "is", null)
    .order("office_title");

  if (error) {
    console.error("getOfficialsByCounty:", error.message);
    return [];
  }

  return (data ?? []) as Official[];
}

const STATEWIDE_EXEC = /governor|secretary of state|treasurer|auditor|attorney general|superintendent|public lands|insurance commissioner/i;
const LEGISLATOR_TITLE = /senator|representative|delegate/i;

export interface CountyPanelData {
  /** Both senators, plus the House members whose districts include part of the county (all of them when no mapping is loaded). */
  federal: Official[];
  /** Statewide executives (governor, secretary of state, and so on). */
  state: Official[];
  /** State legislators whose districts include part of the county. Empty when no mapping is loaded. */
  legislators: { senate: Official[]; house: Official[] };
  /** True when county_districts has rows for this county, so federal and legislators are filtered by district. */
  mapped: boolean;
  county: Official[];
  /** City officials grouped by city, for every city in the county. */
  cities: { city: string; officials: Official[] }[];
}

/**
 * Everyone shown when a county is clicked on the map: the state's federal
 * delegation (senators and House members), the county's own officials, and
 * the officials of each city inside the county (city councils, mayors).
 */
export async function getCountyPanelData(countyName: string): Promise<CountyPanelData> {
  const empty: CountyPanelData = { federal: [], state: [], legislators: { senate: [], house: [] }, mapped: false, county: [], cities: [] };

  const { data: state, error: stateError } = await supabase
    .from("states")
    .select("id")
    .eq("abbreviation", ACTIVE_STATE.abbr)
    .single();
  if (stateError) console.error("getCountyPanelData (state lookup):", stateError.message);
  if (!state) return empty;

  const { data: county, error: countyError } = await supabase
    .from("counties")
    .select("id")
    .eq("name", countyName)
    .eq("state_id", state.id)
    .single();
  if (countyError) console.error("getCountyPanelData (county lookup):", countyError.message);
  if (!county) return empty;

  const cols = "id, office_title, official_name, party, level, term_start, term_end, appointed_or_elected";

  const [federalRows, districtRows, stateRows, countyOfficials, munis] = await Promise.all([
    supabase
      .from("officials")
      .select(cols + ", district")
      .eq("level", "federal")
      .eq("state_id", state.id)
      .eq("is_active", true)
      .not("official_name", "is", null)
      .order("office_title"),
    supabase.from("county_districts").select("chamber, district").eq("county_id", county.id),
    supabase
      .from("officials")
      .select(cols + ", district")
      .eq("level", "state")
      .eq("state_id", state.id)
      .eq("is_active", true)
      .not("official_name", "is", null)
      .limit(1000),
    supabase
      .from("officials")
      .select(cols)
      .eq("level", "county")
      .eq("county_id", county.id)
      .eq("is_active", true)
      .not("official_name", "is", null)
      .order("office_title"),
    supabase.from("municipalities").select("id, name").eq("county_id", county.id).order("name"),
  ]);

  if (countyOfficials.error) console.error("getCountyPanelData (county):", countyOfficials.error.message);

  const cities: CountyPanelData["cities"] = [];
  const muniRows = (munis.data ?? []) as { id: string; name: string }[];
  if (muniRows.length) {
    const { data: cityRows, error: cityError } = await supabase
      .from("officials")
      .select(cols + ", municipality_id")
      .eq("level", "city")
      .in("municipality_id", muniRows.map((m) => m.id))
      .eq("is_active", true)
      .not("official_name", "is", null)
      .order("office_title")
      .limit(1000);
    if (cityError) console.error("getCountyPanelData (cities):", cityError.message);

    const byMuni = new Map<string, Official[]>();
    for (const row of (cityRows ?? []) as unknown as (Official & { municipality_id: string })[]) {
      const list = byMuni.get(row.municipality_id) ?? [];
      list.push(row);
      byMuni.set(row.municipality_id, list);
    }
    for (const m of muniRows) {
      const officials = byMuni.get(m.id);
      if (officials?.length) cities.push({ city: m.name, officials });
    }
  }

  if (stateRows.error) console.error("getCountyPanelData (state):", stateRows.error.message);
  const statewide = ((stateRows.data ?? []) as unknown as Official[])
    .filter((o) => STATEWIDE_EXEC.test(o.office_title ?? "") && !LEGISLATOR_TITLE.test(o.office_title ?? ""))
    .sort((a, b) => Number(/^governor$/i.test((b.office_title ?? "").trim())) - Number(/^governor$/i.test((a.office_title ?? "").trim()))
      || (a.office_title ?? "").localeCompare(b.office_title ?? ""));

  // District mapping (Census relationship files). Without it, fall back to listing every House member.
  if (districtRows.error) console.error("getCountyPanelData (districts):", districtRows.error.message);
  const sets: Record<string, Set<number>> = { congress: new Set(), state_senate: new Set(), state_house: new Set() };
  for (const r of (districtRows.data ?? []) as { chamber: string; district: number }[]) sets[r.chamber]?.add(r.district);
  const mapped = sets.congress.size > 0;

  if (federalRows.error) console.error("getCountyPanelData (federal):", federalRows.error.message);
  const districtOf = (o: Official) => parseInt((o.district ?? "").trim(), 10);
  const byDistrict = (a: Official, b: Official) =>
    (districtOf(a) || 0) - (districtOf(b) || 0) || a.official_name.localeCompare(b.official_name);
  const federal = ((federalRows.data ?? []) as unknown as Official[])
    .filter((o) => !mapped || /senator/i.test(o.office_title ?? "") || sets.congress.has(districtOf(o)))
    .sort((a, b) => Number(/senator/i.test(b.office_title ?? "")) - Number(/senator/i.test(a.office_title ?? "")) || byDistrict(a, b));

  const legislators: CountyPanelData["legislators"] = { senate: [], house: [] };
  if (mapped) {
    for (const o of (stateRows.data ?? []) as unknown as Official[]) {
      const title = o.office_title ?? "";
      if (/senat/i.test(title) && sets.state_senate.has(districtOf(o))) legislators.senate.push(o);
      else if (/house|representative/i.test(title) && sets.state_house.has(districtOf(o))) legislators.house.push(o);
    }
    legislators.senate.sort(byDistrict);
    legislators.house.sort(byDistrict);
  }

  return { federal, state: statewide, legislators, mapped, county: (countyOfficials.data ?? []) as Official[], cities };
}

// ── State bills a legislator sponsored (Open States) ───────────────────────

export interface BillSponsorship {
  id: string;
  bill_name: string;
  bill_title: string | null;
  session: string;
  sponsorship: "primary" | "cosponsor";
  introduced_date: string | null;
  latest_action: string | null;
  latest_action_date: string | null;
  source_url: string | null;
}

/** Bills this legislator sponsored or co-sponsored, most recently active first. */
export async function getBillSponsorships(officialId: string): Promise<BillSponsorship[]> {
  const { data, error } = await supabase
    .from("bill_sponsorships")
    .select("id, bill_name, bill_title, session, sponsorship, introduced_date, latest_action, latest_action_date, source_url")
    .eq("official_id", officialId)
    .order("latest_action_date", { ascending: false })
    .limit(1000);
  if (error) {
    console.error("getBillSponsorships:", error.message);
    return [];
  }
  return (data ?? []) as BillSponsorship[];
}

// ── City council legislation (Seattle via Legistar) ────────────────────────

export interface CityLegislationItem {
  id: string;
  file_number: string;
  matter_type: string | null;
  title: string;
  status: string | null;
  body_name: string | null;
  intro_date: string | null;
  passed_date: string | null;
  source_url: string | null;
}

export interface CityVote {
  id: string;
  vote: string;
  motion: string | null;
  body_name: string | null;
  action_date: string | null;
  result: string | null;
  legislation: CityLegislationItem;
}

const LEGISLATION_COLS = "id, file_number, matter_type, title, status, body_name, intro_date, passed_date, source_url";

/** Bills, ordinances and resolutions this official sponsors, newest first. Empty for offices without a city feed. */
export async function getSponsoredLegislation(officialId: string): Promise<CityLegislationItem[]> {
  const { data, error } = await supabase
    .from("city_legislation_sponsors")
    .select(`legislation:city_legislation(${LEGISLATION_COLS})`)
    .eq("official_id", officialId)
    .limit(1000);
  if (error) {
    console.error("getSponsoredLegislation:", error.message);
    return [];
  }
  const rows = ((data ?? []) as unknown as { legislation: CityLegislationItem | null }[])
    .map((r) => r.legislation)
    .filter((l): l is CityLegislationItem => !!l);
  return rows.sort((a, b) => (b.intro_date ?? "").localeCompare(a.intro_date ?? ""));
}

/** How this official voted on city legislation, newest first. Each vote is on a motion, not always final passage. */
export async function getCityVotes(officialId: string): Promise<CityVote[]> {
  const { data, error } = await supabase
    .from("city_votes")
    .select(`id, vote, motion, body_name, action_date, result, legislation:city_legislation(${LEGISLATION_COLS})`)
    .eq("official_id", officialId)
    .order("action_date", { ascending: false })
    .limit(1000);
  if (error) {
    console.error("getCityVotes:", error.message);
    return [];
  }
  return ((data ?? []) as unknown as CityVote[]).filter((v) => !!v.legislation);
}

// ── Smart search: "Seattle mayor", "King County sheriff", "Representatives for King County" ──

export interface SmartSearchResponse {
  results: OfficialSearchResult[];
  /** What we understood from the query, shown back to the user. */
  place: { name: string; kind: "city" | "county" } | null;
  role: string | null;
  /** True when the query named a county, so state/federal officials are not included. */
  countyOnly: boolean;
  /** Plain-language explanation when we widened or changed the search, e.g. a statewide office. */
  note: string | null;
  /** Set when the query had typos and we searched a corrected version instead. */
  correctedQuery?: string | null;
}

interface PlaceRow { id: string; name: string }

let placeCache: { at: number; counties: PlaceRow[]; cities: PlaceRow[] } | null = null;

async function loadPlaces() {
  if (placeCache && Date.now() - placeCache.at < 60 * 60 * 1000) return placeCache;
  const [{ data: counties }, { data: cities }] = await Promise.all([
    supabase.from("counties").select("id, name"),
    supabase.from("municipalities").select("id, name"),
  ]);
  placeCache = {
    at: Date.now(),
    counties: (counties ?? []) as PlaceRow[],
    cities: (cities ?? []) as PlaceRow[],
  };
  return placeCache;
}

// Words in a query that name an office. `titles` are matched against office_title.
const ROLES: { label: string; re: RegExp; titles: string[] }[] = [
  // More specific offices first, so "insurance commissioner" is not read as plain "commissioner".
  { label: "Secretary of State", re: /\bsecretary of state\b/,                       titles: ["secretary of state"] },
  { label: "Lieutenant Governor", re: /\b(?:lieutenant|lt\.?) governors?\b/,            titles: ["lieutenant governor"] },
  { label: "Commissioner of Public Lands", re: /\b(?:public lands|lands commissioner)\b/, titles: ["public lands"] },
  { label: "Insurance Commissioner", re: /\binsurance commissioners?\b/,              titles: ["insurance commissioner"] },
  { label: "Superintendent",   re: /\bsuperintendents?\b/,                          titles: ["superintendent"] },
  { label: "Mayor",            re: /\bmayors?\b/,                                     titles: ["mayor"] },
  { label: "Council",          re: /\bcouncil(?:\s?member|man|woman|lor)?s?\b/,       titles: ["council"] },
  { label: "Sheriff",          re: /\bsheriffs?\b/,                                   titles: ["sheriff"] },
  { label: "Assessor",         re: /\bassessors?\b/,                                  titles: ["assessor"] },
  { label: "Auditor",          re: /\bauditors?\b/,                                   titles: ["auditor"] },
  { label: "Treasurer",        re: /\btreasurers?\b/,                                 titles: ["treasurer"] },
  { label: "Prosecutor",       re: /\bprosecut(?:or|ors|ing attorneys?)\b/,           titles: ["prosecut"] },
  { label: "Clerk",            re: /\bclerks?\b/,                                     titles: ["clerk"] },
  { label: "Coroner",          re: /\b(?:coroners?|medical examiners?)\b/,            titles: ["coroner", "medical examiner"] },
  { label: "Commissioner",     re: /\bcommissioners?\b/,                              titles: ["commissioner"] },
  { label: "Executive",        re: /\b(?:county )?executives?\b/,                     titles: ["executive"] },
  { label: "Judge",            re: /\b(?:judges?|justices?)\b/,                       titles: ["judge", "justice"] },
  { label: "Governor",         re: /\bgovernors?\b/,                                  titles: ["governor"] },
  { label: "Attorney General", re: /\battorney generals?\b/,                          titles: ["attorney general"] },
  { label: "Senator",          re: /\bsenators?\b/,                                   titles: ["senator"] },
  { label: "School board",     re: /\bschool (?:board|directors?)\b|\bschool\b/,      titles: ["school", "director"] },
];

const STOP_WORDS = new Set([
  "who", "is", "are", "the", "my", "of", "in", "for", "at", "a", "an", "and", "me", "show",
  "find", "list", "all", "current", "county", "city", "wa", "washington", "state", "us", "u.s.",
  "officials", "official", "representative", "representatives", "reps", "rep", "elected",
]);

function escapeLike(s: string) {
  // Strip characters that have meaning inside a PostgREST filter string.
  return s.replace(/[%,()*\\]/g, " ").replace(/\s+/g, " ").trim();
}

async function runSmartSearch(rawQuery: string): Promise<SmartSearchResponse> {
  const empty: SmartSearchResponse = { results: [], place: null, role: null, countyOnly: false, note: null };
  const q = rawQuery.toLowerCase().replace(/[“”"']/g, "").replace(/\s+/g, " ").trim();
  if (q.length < 2) return empty;

  const { counties, cities } = await loadPlaces();
  const hasWord = (w: string) => new RegExp(`\\b${w}\\b`).test(q);
  const countyHint = hasWord("county");
  const cityHint = hasWord("city");

  // 1. Find a place named in the query (longest name wins).
  const nameIn = (name: string) => {
    const n = name.toLowerCase();
    return new RegExp(`(^|[^a-z])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(q);
  };
  const cityMatches = cities.filter((c) => nameIn(c.name)).sort((a, b) => b.name.length - a.name.length);
  const countyMatches = counties.filter((c) => nameIn(c.name)).sort((a, b) => b.name.length - a.name.length);

  let place: { name: string; kind: "city" | "county"; id: string } | null = null;
  const city = cityMatches[0];
  const county = countyMatches[0];
  if (county && (countyHint || !city)) place = { name: county.name, kind: "county", id: county.id };
  else if (city && !(cityHint === false && countyHint && county)) place = { name: city.name, kind: "city", id: city.id };
  else if (county) place = { name: county.name, kind: "county", id: county.id };

  // 2. Find an office named in the query.
  const role = ROLES.find((r) => r.re.test(q)) ?? null;

  // Some offices cover the whole state, so a place in the query ("Seattle governor") should not
  // filter them out. Search statewide and say so.
  const STATEWIDE = new Set(["Governor", "Lieutenant Governor", "Attorney General", "Secretary of State", "Commissioner of Public Lands", "Insurance Commissioner"]);
  let note: string | null = null;
  if (place && role && STATEWIDE.has(role.label)) {
    note = `${role.label} is a statewide office, so ${place.name}${place.kind === "county" ? " County" : ""} is not used to narrow the results.`;
    place = null;
  }

  // 3. Text left over once place and office words are removed.
  let rest = q;
  if (place) rest = rest.replace(new RegExp(place.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), " ");
  if (role) rest = rest.replace(role.re, " ");
  const leftover = rest
    .split(/[^a-z0-9.'-]+/)
    .filter((w) => w && !STOP_WORDS.has(w))
    .join(" ");

  // 4. Build the query.
  let builder = supabase
    .from("officials")
    .select("id, official_name, office_title, level, party, municipalities(name), counties(name)")
    .eq("is_active", true)
    .not("official_name", "is", null);

  if (place?.kind === "city") builder = builder.eq("municipality_id", place.id);
  if (place?.kind === "county") builder = builder.eq("county_id", place.id);

  const conds: string[] = [];
  if (role) {
    // "representative(s)" never appears here: it is a stop word, so "Representatives for
    // King County" lists everyone for that place.
    for (const t of role.titles) conds.push(`office_title.ilike.%${t}%`);
  }
  const text = escapeLike(leftover);
  if (!place && !role) {
    // Nothing recognised: treat the whole query as a name or office.
    const whole = escapeLike(q);
    if (whole.length < 2) return empty;
    conds.push(`official_name.ilike.%${whole}%`, `office_title.ilike.%${whole}%`);
  } else if (text.length >= 2 && !role) {
    conds.push(`official_name.ilike.%${text}%`, `office_title.ilike.%${text}%`);
  }
  if (conds.length) builder = builder.or(conds.join(","));

  // "senator" / "governor" with no place: keep state and federal results.
  const { data, error } = await builder.order("official_name").limit(80);
  if (error || !data) return { ...empty, place: place && { name: place.name, kind: place.kind }, role: role?.label ?? null, note };

  const results = (data as unknown as Array<{
    id: string;
    official_name: string;
    office_title: string | null;
    level: string;
    party: string | null;
    municipalities: { name: string } | null;
    counties: { name: string } | null;
  }>).map((row) => ({
    id: row.id,
    official_name: row.official_name,
    office_title: row.office_title,
    level: row.level,
    party: row.party,
    jurisdiction_name: row.municipalities?.name ?? row.counties?.name ?? null,
  }));

  return {
    results,
    place: place ? { name: place.name, kind: place.kind } : null,
    role: role?.label ?? null,
    countyOnly: place?.kind === "county",
    note,
  };
}


// ── Typo tolerance ─────────────────────────────────────────────────────────────

// Edit distance that counts a swapped pair of letters ("washingotn") as one edit.
function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

const KNOWN_WORDS = [
  "mayor", "council", "councilmember", "councilman", "councilwoman", "sheriff", "assessor", "auditor",
  "treasurer", "prosecutor", "prosecuting", "attorney", "general", "clerk", "coroner", "commissioner",
  "executive", "judge", "justice", "governor", "senator", "school", "board", "directors", "representatives",
  "washington", "county", "officials",
];

/** Fix likely typos by snapping unknown words to the nearest place or office word. */
async function correctTypos(rawQuery: string): Promise<string> {
  const { counties, cities } = await loadPlaces();
  const vocab = new Set<string>(KNOWN_WORDS);
  for (const p of [...counties, ...cities]) {
    for (const w of p.name.toLowerCase().split(/[^a-z]+/)) if (w.length >= 4) vocab.add(w);
  }
  const words = Array.from(vocab);
  return rawQuery
    .toLowerCase()
    .split(/(\s+)/)
    .map((tok) => {
      const t = tok.replace(/[^a-z]/g, "");
      if (t.length < 5 || vocab.has(t)) return tok;
      const limit = t.length >= 8 ? 2 : 1;
      let best: string | null = null;
      let bestDist = limit + 1;
      for (const w of words) {
        if (Math.abs(w.length - t.length) > limit) continue;
        const dist = editDistance(t, w);
        if (dist < bestDist) { best = w; bestDist = dist; }
      }
      return best ?? tok;
    })
    .join("");
}

function titleCase(s: string) {
  const small = new Set(["of", "for", "the", "in", "and"]);
  return s
    .split(" ")
    .map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

export async function smartSearchOfficials(rawQuery: string): Promise<SmartSearchResponse> {
  const first = await runSmartSearch(rawQuery);
  if (first.results.length > 0) return first;

  // Nothing found: try again with obvious typos fixed ("washingotn governor").
  const fixed = (await correctTypos(rawQuery)).replace(/\s+/g, " ").trim();
  const original = rawQuery.toLowerCase().replace(/\s+/g, " ").trim();
  if (!fixed || fixed === original) return first;
  const second = await runSmartSearch(fixed);
  return second.results.length > 0 ? { ...second, correctedQuery: titleCase(fixed) } : first;
}
