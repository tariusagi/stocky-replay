/**
 * The ICB industry tree of the Vietnamese market, browser-safe (no database client): types, and the pure functions that build and read it.
 * The reads that fill it are `IndustryRepository` (`repositories/industries.ts`).
 *
 * A node is `(code, level)`: level 1 industry, 2 supersector, 3 sector, 4 subsector. The pair is the key (the table's primary key is the
 * pair, so never assume a code is unique across levels). A stock is a MEMBER of a node when its code at the node's level equals the node's
 * code, so a level 1 node holds every stock under it. Only active Vietnamese stocks (HOSE, HNX, UPCOM; no index, no coin) with a company
 * profile are members, and only nodes with at least one member exist in the tree.
 */

export type IndustryLevel = 1 | 2 | 3 | 4;

export const INDUSTRY_LEVELS: readonly IndustryLevel[] = [1, 2, 3, 4];

/** Names a node: the input of the sector-membership reads (`sectorMembers`, `members`, `isInSectors`). */
export interface SectorNodeRef {
  code: string;
  level: IndustryLevel;
}

/**
 * How the members of a node did on the newest session the market has figures for (from `market_snapshots`: the same
 * session for every stock, and a stock never scanned counts in none of these).
 */
export interface IndustryDay {
  /** Members that have a day change figure. */
  priced: number;
  advancing: number;
  declining: number;
  unchanged: number;
  /** Mean of the members' day change in percent; null when none is priced. */
  avgChangePercent: number | null;
}

export interface IndustryNode extends SectorNodeRef {
  nameEn: string;
  nameVi: string;
  /** The parent's code (it is at the nearest higher level the members have a code for, usually `level - 1`); null for a root. */
  parentCode: string | null;
  /** The parent's level, null for a root. */
  parentLevel: IndustryLevel | null;
  /** Members under this node, counting every stock under it (recursive). Always at least 1. */
  memberCount: number;
  day: IndustryDay;
  children: IndustryNode[];
}

/** One group of stocks that share the same four codes, with what the tree needs of them. The repository's single query returns these. */
export interface IndustryGroup {
  codes: Partial<Record<IndustryLevel, string>>;
  members: number;
  priced: number;
  advancing: number;
  declining: number;
  unchanged: number;
  /** Sum of the members' day change in percent, over `priced` of them. */
  changeSum: number;
}

export interface IndustryName {
  code: string;
  level: IndustryLevel;
  nameEn: string;
  nameVi: string;
}

/** The key of a node in a map: `level:code`. */
export function industryKey(node: SectorNodeRef): string {
  return `${node.level}:${node.code}`;
}

/** The parse of `industryKey`'s result, or null if it is not one. */
export function parseIndustryKey(key: string): SectorNodeRef | null {
  const at = key.indexOf(':');
  if (at < 1) return null;
  const level = Number(key.slice(0, at));
  const code = key.slice(at + 1);
  return isIndustryLevel(level) && code.length > 0 ? { code, level } : null;
}

export function isIndustryLevel(value: unknown): value is IndustryLevel {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

/** The name in the reader's language (`vi` for Vietnamese, English for anything else); the other if the wanted one is empty. */
export function industryName(node: { nameEn: string; nameVi: string }, locale: string): string {
  const wanted = locale === 'vi' ? node.nameVi : node.nameEn;
  return wanted.trim() || node.nameEn.trim() || node.nameVi.trim();
}

/**
 * Builds the tree from the groups and the industries' names. Pure; the parent links come from the stocks' codes: a node's parent is the code
 * of the nearest higher level its stocks have, and when its stocks disagree (data in transition) the parent most of them have. Roots are
 * normally level 1; a bank-like stock with no level 1 code puts its level 2 node at the root. A code with no name row is named by its code.
 * Children are ordered by code, roots by level then code, so the order is stable.
 */
export function buildIndustryTree(groups: readonly IndustryGroup[], names: readonly IndustryName[]): IndustryNode[] {
  const nameOf = new Map(names.map((n) => [industryKey(n), n]));
  interface Acc {
    node: IndustryNode;
    changeSum: number;
    parentVotes: Map<string, number>;
  }
  const nodes = new Map<string, Acc>();

  for (const group of groups) {
    if (group.members <= 0) continue;
    let above: SectorNodeRef | null = null;
    for (const level of INDUSTRY_LEVELS) {
      const code = group.codes[level];
      if (!code) continue;
      const ref: SectorNodeRef = { code, level };
      const key = industryKey(ref);
      let acc = nodes.get(key);
      if (!acc) {
        const name = nameOf.get(key);
        acc = {
          node: {
            code,
            level,
            nameEn: name?.nameEn ?? code,
            nameVi: name?.nameVi ?? code,
            parentCode: null,
            parentLevel: null,
            memberCount: 0,
            day: { priced: 0, advancing: 0, declining: 0, unchanged: 0, avgChangePercent: null },
            children: [],
          },
          changeSum: 0,
          parentVotes: new Map(),
        };
        nodes.set(key, acc);
      }
      acc.node.memberCount += group.members;
      acc.node.day.priced += group.priced;
      acc.node.day.advancing += group.advancing;
      acc.node.day.declining += group.declining;
      acc.node.day.unchanged += group.unchanged;
      acc.changeSum += group.changeSum;
      const parentKey = above ? industryKey(above) : '';
      acc.parentVotes.set(parentKey, (acc.parentVotes.get(parentKey) ?? 0) + group.members);
      above = ref;
    }
  }

  const roots: IndustryNode[] = [];
  const ordered = [...nodes.values()].sort((a, b) => a.node.level - b.node.level || (a.node.code < b.node.code ? -1 : a.node.code > b.node.code ? 1 : 0));
  for (const acc of ordered) {
    const { node } = acc;
    node.day.avgChangePercent = node.day.priced > 0 ? acc.changeSum / node.day.priced : null;
    // The parent most of its stocks have; ties by the lower key so it is stable.
    const [winner] = [...acc.parentVotes.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    const parent = winner && winner[0] !== '' ? nodes.get(winner[0]) : undefined;
    if (parent) {
      node.parentCode = parent.node.code;
      node.parentLevel = parent.node.level;
      parent.node.children.push(node);
    } else roots.push(node);
  }
  return roots;
}

/** The node `(code, level)` in the tree, or null. */
export function findIndustryNode(tree: readonly IndustryNode[], ref: SectorNodeRef): IndustryNode | null {
  for (const node of tree) {
    if (node.code === ref.code && node.level === ref.level) return node;
    const inside = findIndustryNode(node.children, ref);
    if (inside) return inside;
  }
  return null;
}

/** The nodes from a root down to `(code, level)` inclusive (its ancestors, then itself); empty if it is not in the tree. */
export function industryPath(tree: readonly IndustryNode[], ref: SectorNodeRef): IndustryNode[] {
  for (const node of tree) {
    if (node.code === ref.code && node.level === ref.level) return [node];
    const below = industryPath(node.children, ref);
    if (below.length > 0) return [node, ...below];
  }
  return [];
}

/** Every node of the tree, parents before their children. */
export function flattenIndustries(tree: readonly IndustryNode[]): IndustryNode[] {
  const out: IndustryNode[] = [];
  const walk = (nodes: readonly IndustryNode[]) => {
    for (const node of nodes) {
      out.push(node);
      walk(node.children);
    }
  };
  walk(tree);
  return out;
}

/**
 * Whether a stock with these ICB codes (level to code, as `CompanyProfile.icb` holds them mapped to codes) is a member of any of the nodes.
 * The in-memory counterpart of `IndustryRepository.sectorMembers`, for a filter that tests one stock at a time. No nodes: never.
 */
export function isInSectors(codes: Partial<Record<IndustryLevel, string | null | undefined>>, nodes: readonly SectorNodeRef[]): boolean {
  return nodes.some((node) => {
    const own = codes[node.level];
    return own !== undefined && own !== null && own === node.code;
  });
}

/** Most sectors a filter or a strategy may name. */
export const MAX_SECTORS = 30;

const SECTOR_CODE = /^[A-Za-z0-9._-]{1,20}$/;

/**
 * The sectors from anywhere untrusted, strictly: each must be `{ code, level }` with a level 1..4 and a plain code. `sectors` holds
 * the valid ones, in order, without repeats and up to `MAX_SECTORS`; `clean` is false when anything else was in the input (not a list,
 * an invalid node, a repeat, past the limit), so a caller can drop the extras (a filter, like its groups) or reject the lot (a strategy
 * rule, like its markets). Whether a node exists in the tree is not checked here: an unknown node simply has no members.
 */
export function cleanSectorRefs(value: unknown): { sectors: SectorNodeRef[]; clean: boolean } {
  if (value === undefined || value === null) return { sectors: [], clean: true };
  if (!Array.isArray(value)) return { sectors: [], clean: false };
  const seen = new Set<string>();
  const sectors: SectorNodeRef[] = [];
  let clean = true;
  for (const item of value) {
    const raw = typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : null;
    const level = raw ? Number(raw.level) : NaN;
    const code = raw && typeof raw.code === 'string' ? raw.code.trim() : '';
    if (!raw || !isIndustryLevel(level) || !SECTOR_CODE.test(code)) {
      clean = false;
      continue;
    }
    const ref: SectorNodeRef = { code, level };
    const key = industryKey(ref);
    if (seen.has(key) || sectors.length >= MAX_SECTORS) {
      clean = false;
      continue;
    }
    seen.add(key);
    sectors.push(ref);
  }
  return { sectors, clean };
}
