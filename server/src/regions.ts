/**
 * Horizontal fragmentation key.
 *
 * Every customer belongs to one of the four US Census regions, based on their State.
 * The region is the first primary-key column of the customer, account and card tables,
 * so the database can partition those tables by region (PARTITION BY LIST) and keep each
 * region's data on the node started with the matching --attrs.
 */
export const STATES_BY_REGION = {
  northeast: ["CT", "ME", "MA", "NH", "RI", "VT", "NJ", "NY", "PA"],
  midwest: ["IL", "IN", "MI", "OH", "WI", "IA", "KS", "MN", "MO", "NE", "ND", "SD"],
  south: ["DE", "DC", "FL", "GA", "MD", "NC", "SC", "VA", "WV", "AL", "KY", "MS", "TN", "AR", "LA", "OK", "TX"],
  west: ["AZ", "CO", "ID", "MT", "NV", "NM", "UT", "WY", "AK", "CA", "HI", "OR", "WA"],
};

export type Region = keyof typeof STATES_BY_REGION;

/** Returns the region for a two-letter state code (any case), or undefined if it isn't a US state. */
export function regionForState(state: string): Region | undefined {
  const code = state.toUpperCase();
  return (Object.keys(STATES_BY_REGION) as Region[]).find((region) => STATES_BY_REGION[region].includes(code));
}

export const isUsState = (state: string) => regionForState(state) !== undefined;
