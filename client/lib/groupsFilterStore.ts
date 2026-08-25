const KEY = "aether.groups-filters.v1";

export type GroupsFilters = {
  sortWindow: string;
  minStocks: number;
  minMcap: number;
  minAvgVolume: number;
  minRvol: number;
  sector: string;
};

export const DEFAULT_GROUPS_FILTERS: GroupsFilters = {
  sortWindow: "6m",
  minStocks: 5,
  minMcap: 0,
  minAvgVolume: 0,
  minRvol: 0,
  sector: "",
};
const DEFAULTS = DEFAULT_GROUPS_FILTERS;

export function loadGroupsFilters(): GroupsFilters {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<GroupsFilters>;
    return { ...DEFAULTS, ...parsed };
  } catch {
    return DEFAULTS;
  }
}

export function saveGroupsFilters(filters: GroupsFilters): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(filters));
  } catch {
    // storage full/disabled -- filters just won't persist, not fatal
  }
}
