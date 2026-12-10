/** The longest name a replay session may have. */
const MAX_NAME = 60;
const SUFFIX = /\s*\(#(\d+)\)$/;

/**
 * The name for a copy of a session: its name with "(#N)" after it, N one past the highest copy number already used for
 * that name (the original counting as #1). A copy of a copy numbers from the same original: "A (#2)" gives "A (#3)".
 */
export function cloneName(name: string, existing: readonly string[]): string {
  const base = name.trim().replace(SUFFIX, '');
  let highest = 1;
  for (const other of existing) {
    const match = SUFFIX.exec(other.trim());
    if (match && other.trim().slice(0, match.index) === base) highest = Math.max(highest, Number(match[1]));
  }
  const suffix = ` (#${highest + 1})`;
  return `${base.slice(0, MAX_NAME - suffix.length).trimEnd()}${suffix}`;
}
