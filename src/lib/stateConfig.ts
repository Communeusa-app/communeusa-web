/**
 * The one state the site currently covers. Everything that used to hard-code "WA", "53" or "Washington"
 * in server actions and shared UI reads from here, so adding a state starts with one file instead of a hunt.
 *
 * This does not make the site multi-state by itself: county names repeat across states, and some pages
 * (Rights, Take Action, Finance) carry Washington-specific content. See the state expansion audit in the
 * CommuneUSA project for the full list.
 */
export const ACTIVE_STATE = {
  abbr: "WA",
  name: "Washington",
  /** State FIPS code, as used by the Census and the map. */
  fips: "53",
} as const;
