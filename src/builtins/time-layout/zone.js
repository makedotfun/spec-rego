// Time zones as OPA's tzTime reads them: "" and "UTC" are UTC; any other name is looked up in Go's tz database
// (time.LoadLocation), which this program does not carry, so every other name fails as an unknown zone (DESIGN.md
// "Out of scope": time zones other than UTC). A zone is {name, offset} with a fixed offset in seconds east of UTC,
// which keeps the instant/civil conversions below the one place every time builtin goes through.

import { NS_PER_SEC } from './calendar.js';

export const UTC = Object.freeze({ name: 'UTC', offset: 0 });

/** The zone named `name`, or null when it is not one this program knows. */
export function zoneOf(name) {
  return name === '' || name === 'UTC' ? UTC : null;
}

/** The zone's offset from UTC, in seconds, at any instant. */
export const offsetAt = (zone) => zone.offset;

/** The zone's abbreviation at any instant, as Go's Time.Zone() names it. */
export const abbreviationAt = (zone) => zone.name;

/**
 * The instant, in nanoseconds since the epoch, of a civil time given as `localNs` (its nanoseconds read as if UTC)
 * in `zone`.
 */
export function instantOf(zone, localNs) {
  return localNs - BigInt(zone.offset) * NS_PER_SEC;
}

/** `ns` moved into the zone's civil frame: the nanoseconds whose UTC civil time is the zone's civil time. */
export function localNanos(zone, ns) {
  return ns + BigInt(zone.offset) * NS_PER_SEC;
}
