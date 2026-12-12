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
/** Charter counties whose charter makes every elected county office nonpartisan. Add a county only after
 *  checking its charter. King: all elected offices since the 2008 charter amendment, the prosecutor since 2018. */
const NONPARTISAN_CHARTER_COUNTIES = new Set(["king"]);

export function isNonpartisanOffice(
  level: string | null | undefined,
  officeTitle: string | null | undefined,
  county?: string | null,
): boolean {
  if (level?.trim().toLowerCase() === "city") return true;
  if (level?.trim().toLowerCase() === "county" && county && NONPARTISAN_CHARTER_COUNTIES.has(county.trim().toLowerCase())) return true;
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
