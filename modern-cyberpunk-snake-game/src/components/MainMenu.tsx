import { useEffect, useState } from "react";
import {
  BrickWall,
  Infinity as InfinityIcon,
  Timer,
  Feather,
  Gauge,
  Flame,
  Play,
  Trophy,
  Music,
  Volume2,
  VolumeX,
  Cpu,
  Ghost,
  Zap,
  Keyboard,
  Smartphone,
  Sparkles,
  Medal,
  Trash2,
  Gamepad2,
  CircleDot,
} from "lucide-react";
import {
  loadLeaderboard,
  loadSettings,
  saveSettings,
  getAllTimeBest,
  getGamesPlayed,
  getModeBest,
  resetProgress,
  MODE_META,
  DIFF_META,
  type Difficulty,
  type GameMode,
  type LeaderboardEntry,
} from "../game/store";
import { audio } from "../game/audio";

interface MainMenuProps {
  onLaunch: (mode: GameMode, difficulty: Difficulty) => void;
}

const MODE_ICONS: Record<GameMode, typeof BrickWall> = {
  classic: BrickWall,
  endless: InfinityIcon,
  rush: Timer,
};

const DIFF_ICONS: Record<Difficulty, typeof Feather> = {
  chill: Feather,
  classic: Gauge,
  insane: Flame,
};

function rankTone(rank: number) {
  if (rank === 1) return "text-amber-300 border-amber-400/50 bg-amber-400/10";
  if (rank === 2) return "text-slate-200 border-slate-400/40 bg-slate-400/10";
  if (rank === 3) return "text-orange-400 border-orange-500/40 bg-orange-500/10";
  return "text-cyan-200/60 border-cyan-400/15 bg-cyan-400/5";
}

export default function MainMenu({ onLaunch }: MainMenuProps) {
  const [mode, setMode] = useState<GameMode>(() => loadSettings().mode);
  const [difficulty, setDifficulty] = useState<Difficulty>(() => loadSettings().difficulty);
  const [musicOn, setMusicOn] = useState(audio.musicOn);
  const [sfxOn, setSfxOn] = useState(audio.sfxOn);
  const [entries] = useState<LeaderboardEntry[]>(() => loadLeaderboard());
  const [confirmReset, setConfirmReset] = useState(false);
  const allTimeBest = getAllTimeBest();
  const gamesPlayed = getGamesPlayed();

  // persist selections
  useEffect(() => {
    saveSettings({ ...loadSettings(), mode, difficulty, music: musicOn, sfx: sfxOn });
  }, [mode, difficulty, musicOn, sfxOn]);

  // music needs one user gesture — arm it on first interaction
  useEffect(() => {
    const kick = () => {
      audio.ensure();
      if (audio.musicOn) audio.startMusic();
      window.removeEventListener("pointerdown", kick);
      window.removeEventListener("keydown", kick);
    };
    window.addEventListener("pointerdown", kick);
    window.addEventListener("keydown", kick);
    return () => {
      window.removeEventListener("pointerdown", kick);
      window.removeEventListener("keydown", kick);
    };
  }, []);

  // ENTER launches the run
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        launch();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, difficulty]);

  const launch = () => {
    audio.playUISelect();
    onLaunch(mode, difficulty);
  };

  const toggleMusic = () => {
    const next = !musicOn;
    setMusicOn(next);
    audio.setMusicOn(next);
  };
  const toggleSfx = () => {
    const next = !sfxOn;
    setSfxOn(next);
    audio.setSfxOn(next);
    if (next) audio.playUIMove();
  };
  const handleReset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      audio.playUIMove();
      return;
    }
    resetProgress();
    audio.playUISelect();
    window.location.reload();
  };

  return (
    <div className="relative min-h-[100dvh] overflow-hidden bg-abyss font-body text-white">
      {/* --------------------------------------------------- hero backdrop */}
      <img
        src="./images/menu-bg.jpg"
        alt="Colossal neon serpent coiled around a rain-soaked cyberpunk skyline"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[68%_center] opacity-95"
        draggable={false}
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#05070f] via-[#05070f]/78 to-transparent" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#05070f] via-transparent to-[#05070f]/70" />
      <div className="pointer-events-none absolute -left-32 top-1/4 h-80 w-80 rounded-full bg-cyan-500/12 blur-[120px]" />
      <div className="pointer-events-none absolute bottom-10 left-1/4 h-72 w-72 rounded-full bg-fuchsia-500/12 blur-[120px]" />
      <div className="scanlines absolute inset-0" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_55%,rgba(2,4,10,0.6)_100%)]" />

      <div className="relative z-10 flex min-h-[100dvh] flex-col">
        {/* ---------------------------------------------------------- top bar */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-cyan-400/10 bg-black/35 px-4 backdrop-blur-md sm:h-16 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-lime-400/45 bg-lime-400/10 shadow-[0_0_16px_rgba(57,255,20,0.3)]">
              <Cpu size={16} className="text-lime-400" strokeWidth={2.2} />
            </div>
            <div className="leading-none">
              <div className="font-display text-[10px] font-bold tracking-[0.32em] text-lime-300">NEON SNAKE</div>
              <div className="mt-1 font-tmono text-[7px] tracking-[0.3em] text-cyan-500/70">OVERDRIVE PROTOCOL</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="mr-1 hidden items-center gap-2 rounded-md border border-amber-400/30 bg-amber-400/8 px-2.5 py-1.5 sm:flex" title="All-time best score">
              <Trophy size={13} className="text-amber-400" strokeWidth={2.2} />
              <span className="font-display text-xs font-bold tabular-nums text-amber-200">{allTimeBest.toLocaleString()}</span>
            </div>
            <button onClick={toggleMusic} aria-label="Toggle music" className="icon-btn flex h-9 w-9 items-center justify-center rounded-md" title="Toggle music">
              <Music size={16} strokeWidth={2} className={musicOn ? "text-cyan-300" : "text-cyan-200/30"} />
            </button>
            <button onClick={toggleSfx} aria-label="Toggle sound effects" className="icon-btn flex h-9 w-9 items-center justify-center rounded-md" title="Toggle SFX">
              {sfxOn ? <Volume2 size={16} strokeWidth={2} /> : <VolumeX size={16} strokeWidth={2} className="text-cyan-200/30" />}
            </button>
          </div>
        </header>

        {/* ------------------------------------------------------------ hero */}
        <main className="grid flex-1 items-center gap-6 overflow-y-auto px-4 py-5 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(330px,400px)] lg:gap-10 lg:overflow-visible xl:px-14">
          {/* left — title + config */}
          <div className="flex max-w-2xl flex-col gap-4 sm:gap-5">
            <div className="anim-rise flex items-center gap-2">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-400 opacity-70" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-400" />
              </span>
              <span className="font-tmono text-[9px] tracking-[0.4em] text-cyan-400/85 sm:text-[10px]">
                GRID PROTOCOL v2.7 // SYNTH ENGINE ONLINE
              </span>
            </div>

            <h1 className="anim-rise-1 select-none leading-[0.92]">
              <span className="anim-flicker block font-display text-[19vw] font-black tracking-[0.08em] text-[#f2feff] text-glow-cyan sm:text-8xl xl:text-[7.5rem]">
                NEON
              </span>
              <span className="title-sheen block font-display text-[19vw] font-black tracking-[0.08em] sm:text-8xl xl:text-[7.5rem]">
                SNAKE
              </span>
            </h1>

            <p className="anim-rise-2 max-w-md text-base font-medium leading-snug text-cyan-100/75 sm:text-lg">
              The classic Nokia serpent, rewired for the chrome city —{" "}
              <span className="text-cyan-300">firewalls</span>,{" "}
              <span className="text-fuchsia-300">phase power-ups</span> and{" "}
              <span className="text-amber-300">combo voltage</span>.
            </p>

            {/* 01 // mode protocol */}
            <div className="anim-rise-2">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-tmono text-[9px] tracking-[0.4em] text-cyan-500/80">01 // SELECT PROTOCOL</span>
                <span className="font-tmono text-[8px] tracking-[0.3em] text-cyan-700/80">BEST SHOWN PER MODE</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5">
                {(Object.keys(MODE_META) as GameMode[]).map((m) => {
                  const Icon = MODE_ICONS[m];
                  const active = mode === m;
                  return (
                    <button
                      key={m}
                      onClick={() => {
                        setMode(m);
                        audio.playUIMove();
                      }}
                      aria-pressed={active}
                      className={`mode-card chamfer-sm group flex flex-col items-start gap-1 p-2 text-left sm:gap-1.5 sm:p-3 ${active ? "active" : ""}`}
                    >
                      <div className="flex w-full items-center justify-between">
                        <Icon size={20} strokeWidth={1.9} className={active ? "text-cyan-300" : "text-cyan-100/55 transition-colors group-hover:text-cyan-200"} />
                        <span className={`h-1.5 w-1.5 rounded-full transition-all ${active ? "bg-cyan-400 shadow-[0_0_8px_rgba(0,240,255,0.9)]" : "bg-cyan-100/15"}`} />
                      </div>
                      <span className="font-display text-[11px] font-bold tracking-[0.14em] text-white sm:text-xs">
                        {MODE_META[m].label.toUpperCase()}
                      </span>
                      <span className="font-tmono text-[6.5px] tracking-[0.28em] text-fuchsia-400/80">{MODE_META[m].tagline}</span>
                      <span className="hidden text-[9.5px] leading-snug text-slate-300/60 sm:line-clamp-2">{MODE_META[m].desc}</span>
                      <span className="mt-auto flex items-center gap-1 pt-1 font-tmono text-[7.5px] tracking-[0.2em] text-amber-300/85">
                        <Trophy size={9} strokeWidth={2.4} /> BEST {getModeBest(m).toLocaleString()}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 02 // voltage */}
            <div className="anim-rise-3">
              <div className="mb-1.5 font-tmono text-[9px] tracking-[0.4em] text-cyan-500/80">02 // VOLTAGE</div>
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5">
                {(Object.keys(DIFF_META) as Difficulty[]).map((d) => {
                  const Icon = DIFF_ICONS[d];
                  const active = difficulty === d;
                  return (
                    <button
                      key={d}
                      data-tone={DIFF_META[d].tone}
                      aria-pressed={active}
                      onClick={() => {
                        setDifficulty(d);
                        audio.playUIMove();
                      }}
                      className={`diff-pill chamfer-sm flex items-center gap-2 px-2.5 py-2 sm:gap-2.5 sm:px-3.5 ${active ? "active" : "text-cyan-100/60"}`}
                    >
                      <Icon size={17} strokeWidth={2} className="shrink-0" />
                      <span className="flex min-w-0 flex-col items-start leading-tight">
                        <span className="font-display text-[10px] font-bold tracking-[0.18em] sm:text-[11px]">{DIFF_META[d].label.toUpperCase()}</span>
                        <span className="hidden truncate font-tmono text-[7px] tracking-[0.18em] opacity-65 sm:block">{DIFF_META[d].tag.toUpperCase()}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* launch */}
            <div className="anim-rise-3 mt-1 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                <button
                  onClick={launch}
                  className="btn-primary chamfer pulse-ring group flex h-14 flex-1 items-center justify-center gap-3 px-6 font-display text-sm font-black tracking-[0.3em] sm:h-16 sm:flex-none sm:px-12 sm:text-base"
                >
                  <Play size={20} strokeWidth={2.8} fill="currentColor" className="transition-transform duration-150 group-hover:scale-125" />
                  INITIALIZE RUN
                  <kbd className="hidden rounded border border-black/25 bg-black/15 px-1.5 py-0.5 font-tmono text-[9px] font-normal tracking-widest sm:inline">ENTER</kbd>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-tmono text-[8px] tracking-[0.28em] text-cyan-200/40 sm:text-[9px]">
                <span className="flex items-center gap-1.5"><Keyboard size={11} /> WASD / ARROWS</span>
                <span className="flex items-center gap-1.5"><Smartphone size={11} /> SWIPE + D-PAD</span>
                <span className="hidden items-center gap-1.5 sm:flex"><Sparkles size={11} /> COMBOS MULTIPLY SCORE</span>
              </div>
            </div>
          </div>

          {/* right — hall of fame */}
          <aside className="w-full max-w-md justify-self-start lg:justify-self-end">
            <div className="cyber-panel chamfer anim-rise-2 flex flex-col p-4 sm:p-5">
              <div className="flex items-center justify-between border-b border-cyan-400/12 pb-3">
                <div className="flex items-center gap-2.5">
                  <Trophy size={19} className="text-amber-400" strokeWidth={2} />
                  <h2 className="font-display text-sm font-extrabold tracking-[0.3em] text-amber-200">HALL OF FAME</h2>
                </div>
                <span className="font-tmono text-[8px] tracking-[0.3em] text-cyan-600">LOCAL // TOP 10</span>
              </div>

              <div className="slim-scroll mt-2 max-h-[218px] overflow-y-auto pr-1 lg:max-h-[300px]">
                {entries.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-8 text-center">
                    <Ghost size={36} strokeWidth={1.4} className="text-cyan-700" />
                    <p className="font-display text-[11px] font-bold tracking-[0.3em] text-cyan-500/80">NO RUNS LOGGED</p>
                    <p className="max-w-[220px] font-tmono text-[8.5px] leading-relaxed tracking-[0.18em] text-cyan-800">
                      BE THE FIRST SIGNATURE BURNED INTO THE GRID
                    </p>
                  </div>
                ) : (
                  <ol className="flex flex-col gap-1">
                    {entries.map((entry, i) => {
                      const rank = i + 1;
                      return (
                        <li
                          key={entry.id}
                          className={`flex items-center gap-2.5 rounded-md border px-2 py-1.5 ${rankTone(rank)}`}
                        >
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center">
                            {rank <= 3 ? (
                              <Medal size={17} strokeWidth={2.2} />
                            ) : (
                              <span className="font-display text-[10px] font-bold">{String(rank).padStart(2, "0")}</span>
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-display text-[10.5px] font-bold tracking-[0.18em] text-white/90">
                              {entry.name}
                            </span>
                            <span className="mt-0.5 block font-tmono text-[7px] tracking-[0.22em] text-cyan-100/35">
                              {MODE_META[entry.mode].label.toUpperCase()} · {DIFF_META[entry.difficulty].label.toUpperCase()}
                            </span>
                          </span>
                          <span className="font-display text-xs font-extrabold tabular-nums text-cyan-100/90">
                            {entry.score.toLocaleString()}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>

              <div className="mt-3 grid grid-cols-3 gap-1.5 border-t border-cyan-400/12 pt-3 text-center">
                <div className="flex flex-col">
                  <span className="font-tmono text-[7px] tracking-[0.3em] text-cyan-600">ALL-TIME</span>
                  <span className="mt-0.5 font-display text-sm font-extrabold tabular-nums text-amber-200">{allTimeBest.toLocaleString()}</span>
                </div>
                <div className="flex flex-col border-x border-cyan-400/10">
                  <span className="flex items-center justify-center gap-1 font-tmono text-[7px] tracking-[0.3em] text-cyan-600">
                    <Gamepad2 size={9} /> RUNS
                  </span>
                  <span className="mt-0.5 font-display text-sm font-extrabold tabular-nums text-cyan-100">{gamesPlayed.toLocaleString()}</span>
                </div>
                <div className="flex flex-col">
                  <span className="font-tmono text-[7px] tracking-[0.3em] text-cyan-600">PROTOCOLS</span>
                  <span className="mt-0.5 font-display text-sm font-extrabold text-fuchsia-300">03</span>
                </div>
              </div>

              <button
                onClick={handleReset}
                className={`mt-2.5 flex items-center justify-center gap-1.5 self-center font-tmono text-[7.5px] tracking-[0.3em] transition-colors ${
                  confirmReset ? "text-red-400" : "text-cyan-800 hover:text-cyan-600"
                }`}
              >
                <Trash2 size={9} strokeWidth={2.2} />
                {confirmReset ? "CONFIRM FULL WIPE?" : "RESET GRID DATA"}
              </button>
            </div>

            {/* field manual strip */}
            <div className="mt-3 hidden items-center justify-center gap-4 border border-cyan-400/10 bg-black/40 px-4 py-2 font-tmono text-[8px] tracking-[0.22em] text-cyan-200/40 backdrop-blur-md md:flex">
              <span>SPACE — PAUSE</span>
              <CircleDot size={7} className="text-fuchsia-500/70" />
              <span>R — QUICK RESTART</span>
              <CircleDot size={7} className="text-fuchsia-500/70" />
              <span>SHIELD ABSORBS ONE HIT</span>
            </div>
          </aside>
        </main>

        {/* -------------------------------------------------------- footer */}
        <footer className="flex h-9 shrink-0 items-center justify-between border-t border-cyan-400/8 bg-black/45 px-4 font-tmono text-[7.5px] tracking-[0.35em] text-cyan-700/80 backdrop-blur-md sm:px-6">
          <span>NEON SNAKE © GRIDWORKS</span>
          <span className="hidden sm:inline">60 FPS · CANVAS CORE · PURE SYNTH AUDIO</span>
          <span className="flex items-center gap-2">
            <Zap size={9} className="text-lime-500" /> CLAIM THE GRID
          </span>
        </footer>
      </div>
    </div>
  );
}
