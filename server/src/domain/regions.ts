/**
 * Horizontal fragmentation key.
 *
 * Every customer is assigned to one of the four US Census regions based on their State.
 * The region is stored as the leading primary-key column on customer, account and card
 * rows, and the database workstream partitions those tables by it (PARTITION BY LIST),
 * pinning each partition's leaseholder to the node started with the matching --attrs.
 */
export const REGIONS = ["west", "midwest", "south", "northeast"] as const;
export type Region = (typeof REGIONS)[number];

const STATES_BY_REGION: Record<Region, readonly string[]> = {
  northeast: ["CT", "ME", "MA", "NH", "RI", "VT", "NJ", "NY", "PA"],
  midwest: ["IL", "IN", "MI", "OH", "WI", "IA", "KS", "MN", "MO", "NE", "ND", "SD"],
  south: [
    "DE", "DC", "FL", "GA", "MD", "NC", "SC", "VA", "WV",
    "AL", "KY", "MS", "TN", "AR", "LA", "OK", "TX",
  ],
  west: ["AZ", "CO", "ID", "MT", "NV", "NM", "UT", "WY", "AK", "CA", "HI", "OR", "WA"],
};

const REGION_BY_STATE: ReadonlyMap<string, Region> = new Map(
  REGIONS.flatMap((region) => STATES_BY_REGION[region].map((state) => [state, region] as const)),
);

export const US_STATE_CODES: readonly string[] = [...REGION_BY_STATE.keys()].sort();

export function isUsState(state: string): boolean {
  return REGION_BY_STATE.has(state.toUpperCase());
}

/** Returns the region for a two-letter US state code; throws on unknown codes. */
export function regionForState(state: string): Region {
  const region = REGION_BY_STATE.get(state.toUpperCase());
  if (!region) throw new Error(`Unknown US state code: ${state}`);
  return region;
}
