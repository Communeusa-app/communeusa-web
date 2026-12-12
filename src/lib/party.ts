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
