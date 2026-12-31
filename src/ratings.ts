import type { Road } from "./roads";

/** Average stars and how many drivers gave them. */
export type Summary = [average: number, count: number];

interface Everyone {
  enabled: boolean;
  roads: Record<string, Summary>;
}

/** Ratings can move a score by this much at most, and get halfway there at this many ratings. */
const MOST = 20;
const HALFWAY = 10;

/** 3 stars changes nothing; more raise the score and fewer lower it, gradually as ratings build up. */
export function blend(mapScore: number, summary: Summary | undefined): number {
  if (!summary) return mapScore;
  const [average, count] = summary;
  const change = MOST * ((average - 3) / 2) * (count / (count + HALFWAY));
  return Math.min(100, Math.max(0, Math.round(mapScore + change)));
}

export const drivers = (count: number) => `${count} ${count === 1 ? "driver" : "drivers"}`;

const SAVED = "ratings";
const PENDING = "pending-rating";

function readSaved<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
function save(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing can refuse storage. Ratings still work for this visit.
  }
}

export class SignedOutError extends Error {}

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 401) throw new SignedOutError();
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return response.json();
}

export class Ratings {
  enabled = false;
  email: string | null = null;
  mine: Record<string, number> = {};
  private everyone: Record<string, Summary> = {};
  private mapScores: Map<string, number>;

  constructor(private roads: Road[]) {
    this.mapScores = new Map(roads.map((r) => [r.id, r.score]));
    // Start from the last known ratings, so the order holds without signal.
    const saved = readSaved<Everyone>(SAVED);
    if (saved?.enabled) this.apply(saved);
  }

  private apply({ enabled, roads }: Everyone) {
    this.enabled = enabled;
    this.everyone = roads;
    this.rank();
  }

  private rank() {
    for (const road of this.roads) road.score = blend(this.mapScore(road), this.everyone[road.id]);
    this.roads.sort((a, b) => b.score - a.score || this.mapScore(b) - this.mapScore(a) || a.id.localeCompare(b.id));
  }

  mapScore(road: Road): number {
    return this.mapScores.get(road.id) ?? road.score;
  }

  summary(road: Road): Summary | undefined {
    return this.everyone[road.id];
  }

  /** Everyone's ratings, and this driver's if signed in. Keeps the last known ones when offline. */
  async load() {
    const [everyone, me] = await Promise.allSettled([
      call<Everyone>("/api/ratings"),
      call<{ email: string | null; ratings: Record<string, number>; roads: Record<string, Summary> }>("/api/me"),
    ]);
    if (me.status === "fulfilled") {
      this.email = me.value.email;
      this.mine = me.value.ratings;
    }
    if (everyone.status === "fulfilled") {
      const roads = { ...everyone.value.roads, ...(me.status === "fulfilled" ? me.value.roads : {}) };
      this.apply({ enabled: everyone.value.enabled, roads });
      this.remember();
    }
  }

  private remember() {
    save(SAVED, { enabled: this.enabled, roads: this.everyone });
  }

  /** Save, change or (with null) remove this driver's rating. */
  async rate(road: Road, stars: number | null) {
    try {
      const { summary } = await call<{ summary: Summary | null }>("/api/me/rating", "PUT", { road: road.id, stars });
      if (stars === null) delete this.mine[road.id];
      else this.mine[road.id] = stars;
      if (summary) this.everyone[road.id] = summary;
      else delete this.everyone[road.id];
      this.remember();
      this.rank();
    } catch (error) {
      if (error instanceof SignedOutError) this.forget();
      throw error;
    }
  }

  private forget() {
    this.email = null;
    this.mine = {};
  }

  /** Leaves for Google. The rating waits here and is saved on return. */
  async signIn(then: { hash: string; road?: string; stars?: number }) {
    const { url } = await call<{ url: string }>("/api/auth/sign-in/social", "POST", { provider: "google", callbackURL: "/", errorCallbackURL: "/" });
    save(PENDING, { ...then, at: Date.now() });
    location.assign(url);
  }

  static hasPending(): boolean {
    return readSaved(PENDING) !== null;
  }

  /** What the driver was doing before signing in, once, if it was recent. */
  static takePending(): { hash: string; road?: string; stars?: number } | null {
    const pending = readSaved<{ hash: string; road?: string; stars?: number; at: number }>(PENDING);
    save(PENDING, null);
    return pending && Date.now() - pending.at < 15 * 60_000 ? pending : null;
  }

  async signOut() {
    await call("/api/auth/sign-out", "POST", {});
    this.forget();
  }

  async deleteAccount() {
    await call("/api/auth/delete-user", "POST", {});
    // Take this driver's stars out of the averages here, as the shared ones take a moment to catch up.
    for (const [id, stars] of Object.entries(this.mine)) {
      const summary = this.everyone[id];
      if (!summary) continue;
      const [average, count] = summary;
      if (count > 1) this.everyone[id] = [(average * count - stars) / (count - 1), count - 1];
      else delete this.everyone[id];
    }
    this.forget();
    this.rank();
    this.remember();
  }
}
