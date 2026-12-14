// ---------------------------------------------------------------------------
// NEON SNAKE — persistence layer (localStorage) + shared types
// ---------------------------------------------------------------------------

export type GameMode = "classic" | "endless" | "rush";
export type Difficulty = "chill" | "classic" | "insane";

export interface LeaderboardEntry {
  id: string;
  name: string;
  score: number;
  mode: GameMode;
  difficulty: Difficulty;
  date: number;
}

export interface GameSettings {
  music: boolean;
  sfx: boolean;
  mode: GameMode;
  difficulty: Difficulty;
  callsign: string;
}

export const MODE_META: Record<GameMode, { label: string; tagline: string; desc: string }> = {
  classic: {
    label: "Classic",
    tagline: "ONE LIFE",
    desc: "Deadly walls, rising speed, firewalls materialize as you grow. The pure circuit trial.",
  },
  endless: {
    label: "Endless",
    tagline: "NO WALLS",
    desc: "Phase through the arena boundary. Flow-state fruit hunting without the hard stop.",
  },
  rush: {
    label: "Time Rush",
    tagline: "60 SECONDS",
    desc: "Score attack against the clock. Wrap-around grid, maximum fruit density, no mercy.",
  },
};

export const DIFF_META: Record<Difficulty, { label: string; tag: string; tone: Difficulty }> = {
  chill: { label: "Chill", tag: "Cruise control", tone: "chill" },
  classic: { label: "Classic", tag: "The real deal", tone: "classic" },
  insane: { label: "Insane", tag: "Full voltage", tone: "insane" },
};

const LB_KEY = "neonsnake.leaderboard.v1";
const SET_KEY = "neonsnake.settings.v1";
const BEST_KEY = (mode: GameMode, diff: Difficulty) => `neonsnake.best.${mode}.${diff}`;
const MODE_BEST_KEY = (mode: GameMode) => `neonsnake.bestmode.${mode}`;
const ALL_TIME_KEY = "neonsnake.best.alltime";
const GAMES_KEY = "neonsnake.games.played";

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeSet(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage unavailable — ignore */
  }
}

export function loadSettings(): GameSettings {
  const raw = safeGet(SET_KEY);
  const fallback: GameSettings = {
    music: true,
    sfx: true,
    mode: "classic",
    difficulty: "classic",
    callsign: "",
  };
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

export function saveSettings(settings: GameSettings) {
  safeSet(SET_KEY, JSON.stringify(settings));
}

export function loadLeaderboard(): LeaderboardEntry[] {
  const raw = safeGet(LB_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as LeaderboardEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const LB_MAX = 10;

export function qualifiesForLeaderboard(score: number): boolean {
  if (score <= 0) return false;
  const entries = loadLeaderboard();
  if (entries.length < LB_MAX) return true;
  return score > entries[entries.length - 1].score;
}

export function addToLeaderboard(entry: Omit<LeaderboardEntry, "id" | "date">): LeaderboardEntry[] {
  const entries = loadLeaderboard();
  const full: LeaderboardEntry = {
    ...entry,
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    date: Date.now(),
  };
  entries.push(full);
  entries.sort((a, b) => b.score - a.score);
  const trimmed = entries.slice(0, LB_MAX);
  safeSet(LB_KEY, JSON.stringify(trimmed));
  return trimmed;
}

export function getBest(mode: GameMode, difficulty: Difficulty): number {
  const v = Number(safeGet(BEST_KEY(mode, difficulty)) ?? "0");
  return Number.isFinite(v) ? v : 0;
}

/** Persists best if beaten. Returns true when a new best was recorded. */
export function recordBest(mode: GameMode, difficulty: Difficulty, score: number): boolean {
  const current = getBest(mode, difficulty);
  if (score > current) safeSet(BEST_KEY(mode, difficulty), String(score));
  const modeBest = getModeBest(mode);
  if (score > modeBest) safeSet(MODE_BEST_KEY(mode), String(score));
  const all = getAllTimeBest();
  if (score > all) safeSet(ALL_TIME_KEY, String(score));
  return score > current;
}

export function getModeBest(mode: GameMode): number {
  const v = Number(safeGet(MODE_BEST_KEY(mode)) ?? "0");
  return Number.isFinite(v) ? v : 0;
}

export function getAllTimeBest(): number {
  const v = Number(safeGet(ALL_TIME_KEY) ?? "0");
  return Number.isFinite(v) ? v : 0;
}

export function getGamesPlayed(): number {
  const v = Number(safeGet(GAMES_KEY) ?? "0");
  return Number.isFinite(v) ? v : 0;
}

export function incrementGamesPlayed() {
  safeSet(GAMES_KEY, String(getGamesPlayed() + 1));
}

export function resetProgress() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith("neonsnake.")) keys.push(k);
    }
    keys.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}
