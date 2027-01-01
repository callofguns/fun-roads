/** Small things remembered on this device only. */
export function recall<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

/** Remember a value, or forget it with null. */
export function keep(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing can refuse storage. Everything still works for this visit.
  }
}

const RECENT_MOST = 6;

/** Road ids, newest first. */
class RoadIds {
  private ids: string[];

  constructor(
    private key: string,
    private most = Infinity,
  ) {
    const stored = recall<unknown>(key);
    this.ids = Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : [];
  }

  get all(): readonly string[] {
    return this.ids;
  }

  has(id: string) {
    return this.ids.includes(id);
  }

  add(id: string) {
    this.set([id, ...this.ids.filter((i) => i !== id)].slice(0, this.most));
  }

  remove(id: string) {
    this.set(this.ids.filter((i) => i !== id));
  }

  clear() {
    this.set([]);
  }

  private set(ids: string[]) {
    this.ids = ids;
    keep(this.key, ids.length ? ids : null);
  }
}

export const saved = new RoadIds("saved-roads");
export const recent = new RoadIds("recent-roads", RECENT_MOST);
