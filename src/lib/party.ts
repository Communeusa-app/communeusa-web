/** What to show when an official has no party on record. Many local offices are nonpartisan or appointed,
 *  and for the rest we simply do not have one, so the wording stays neutral. */
export const NO_PARTY_LABEL = "No party listed";

export function partyLabel(party: string | null | undefined): string {
  const trimmed = party?.trim();
  return trimmed ? trimmed : NO_PARTY_LABEL;
}

export type PartyGroup = "democratic" | "republican" | "other";

/** Groups a party name for coloring. The data spells it "Democratic" in most places and "Democrat" in a few,
 *  so both are accepted. Every other party, and no party, is "other" and stays neutral. */
export function partyGroup(party: string | null | undefined): PartyGroup {
  const p = party?.trim().toLowerCase();
  if (p === "democratic" || p === "democrat") return "democratic";
  if (p === "republican") return "republican";
  return "other";
}

/** Text color for a party name. */
export function partyClass(party: string | null | undefined): string {
  const g = partyGroup(party);
  if (g === "democratic") return "text-brand-primary dark:text-brand-light-blue";
  if (g === "republican") return "text-brand-red";
  return "text-muted";
}

/** Offices Washington law makes nonpartisan: every city and town office, the Superintendent of Public
 *  Instruction, and judicial offices (RCW 29A.52.231). County offices are partisan unless a county charter says
 *  otherwise, and we do not record which, so a county office is never labelled nonpartisan here. */
type CountyOffice = "assessor" | "auditor" | "clerk" | "prosecutor" | "sheriff" | "treasurer" | "board" | "executive";

function countyOfficeKinds(title: string | null | undefined): CountyOffice[] {
  const t = title?.toLowerCase() ?? "";
  const kinds: CountyOffice[] = [];
  if (/assessor/.test(t)) kinds.push("assessor");
  if (/auditor/.test(t)) kinds.push("auditor");
  if (/\bclerk\b/.test(t)) kinds.push("clerk");
  if (/prosecut/.test(t)) kinds.push("prosecutor");
  if (/sheriff/.test(t)) kinds.push("sheriff");
  if (/treasur/.test(t)) kinds.push("treasurer");
  if (/commissioner|council/.test(t)) kinds.push("board");
  if (/\bexecutive\b/.test(t)) kinds.push("executive");
  return kinds;
}

/** County offices that are nonpartisan. In the 32 non-charter counties every county office is partisan
 *  (RCW 29A.04.110), so they never appear here. Each of the seven charter counties sets its own rules, and an
 *  entry is added only for an office whose nonpartisan status has been checked against a source:
 *  - King: all elected offices (2008 charter amendment; prosecutor by amendment for 2018).
 *  - Clark: all elected offices (charter amendment, November 2021).
 *  - Snohomish: treasurer, auditor, assessor, sheriff, clerk.
 *  - San Juan: council, assessor-treasurer, auditor, sheriff.
 *  - Pierce and Clallam: prosecuting attorney (charter amendments, 2020 and 2021).
 *  - Whatcom: council and executive (charter section 4.10), assessor, auditor, treasurer and sheriff
 *    (charter Article 4). The prosecutor and clerk are not listed there, so they stay unlabelled.
 *  The other offices in Pierce, Clallam, Snohomish and San Juan are not confirmed yet and stay unlabelled
 *  rather than guessed. */
const NONPARTISAN_COUNTY_OFFICES: Record<string, "all" | CountyOffice[]> = {
  king: "all",
  clark: "all",
  snohomish: ["treasurer", "auditor", "assessor", "sheriff", "clerk"],
  "san juan": ["board", "assessor", "treasurer", "auditor", "sheriff"],
  pierce: ["prosecutor"],
  clallam: ["prosecutor"],
  whatcom: ["board", "executive", "assessor", "auditor", "treasurer", "sheriff"],
};

function isNonpartisanCountyOffice(county: string | null | undefined, title: string | null | undefined): boolean {
  const rule = county ? NONPARTISAN_COUNTY_OFFICES[county.trim().toLowerCase()] : undefined;
  if (!rule) return false;
  if (rule === "all") return true;
  return countyOfficeKinds(title).some((k) => rule.includes(k));
}

export function isNonpartisanOffice(
  level: string | null | undefined,
  officeTitle: string | null | undefined,
  county?: string | null,
): boolean {
  if (level?.trim().toLowerCase() === "city") return true;
  if (level?.trim().toLowerCase() === "county" && isNonpartisanCountyOffice(county, officeTitle)) return true;
  const t = officeTitle?.toLowerCase() ?? "";
  return t.includes("superintendent of public instruction") || /\b(judge|justice)\b/.test(t);
}

/** The text for an official's party line. A party the official has is always shown (with a small note when the
 *  office itself is nonpartisan, since that party is their own stated affiliation and not a ballot label).
 *  With no party: "Nonpartisan office" where the law makes the office nonpartisan, otherwise "No party listed".
 *  "No party preference" (what a candidate files in a partisan race) is shown as recorded. */
export function partyLine(
  party: string | null | undefined,
  office: { level?: string | null; office_title?: string | null; county?: string | null } = {},
): string {
  const raw = party?.trim() ?? "";
  const labelledNonpartisan = /^nonpartisan$/i.test(raw);
  const stated = labelledNonpartisan ? "" : raw;
  const nonpartisan = labelledNonpartisan || isNonpartisanOffice(office.level, office.office_title, office.county);
  if (stated) return nonpartisan ? `${stated} · nonpartisan office` : stated;
  return nonpartisan ? "Nonpartisan office" : NO_PARTY_LABEL;
}
