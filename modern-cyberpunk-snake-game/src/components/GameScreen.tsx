import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock3,
  Crown,
  Ghost,
  Home,
  Music,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Star,
  Timer,
  Volume2,
  VolumeX,
  Zap,
  CircleCheck,
  Skull,
  Hourglass,
} from "lucide-react";
import { SnakeEngine, type GameOverStats, type HudSnapshot } from "../game/engine";
import {
  addToLeaderboard,
  getBest,
  incrementGamesPlayed,
  loadSettings,
  qualifiesForLeaderboard,
  recordBest,
  saveSettings,
  MODE_META,
  DIFF_META,
  type Difficulty,
  type GameMode,
} from "../game/store";
import { audio } from "../game/audio";

interface GameScreenProps {
  mode: GameMode;
  difficulty: Difficulty;
  onExit: () => void;
}

const REASON_COPY: Record<GameOverStats["reason"], { title: string; flavor: string }> = {
  wall: { title: "SIGNAL LOST", flavor: "FLATLINED AGAINST THE DEADLY PERIMETER" },
  self: { title: "SIGNAL LOST", flavor: "SELF-INTERSECTION PROTOCOL FAULT" },
  obstacle: { title: "SIGNAL LOST", flavor: "FIREWALL IMPACT — PAYLOAD SCATTERED" },
  time: { title: "TIME EXPIRED", flavor: "60 SECONDS DEPLETED — RUN COMPLETE" },
};

function formatTime(total: number) {
  const m = Math.floor(total / 60);
  const s = Math.floor(total % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export default function GameScreen({ mode, difficulty, onExit }: GameScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<SnakeEngine | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  const [runId, setRunId] = useState(0);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [phase, setPhase] = useState<"playing" | "paused" | "over">("playing");
  const [stats, setStats] = useState<GameOverStats | null>(null);
  const [newBest, setNewBest] = useState(false);
  const [callsign, setCallsign] = useState(() => loadSettings().callsign || "ACE");
  const [savedEntry, setSavedEntry] = useState(false);
  const [musicOn, setMusicOn] = useState(audio.musicOn);
  const [sfxOn, setSfxOn] = useState(audio.sfxOn);

  const restart = useCallback(() => {
    audio.playUISelect();
    setStats(null);
    setSavedEntry(false);
    setNewBest(false);
    setPhase("playing");
    setRunId((id) => id + 1);
  }, []);

  // ------------------------------------------------------------ engine lifecycle
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new SnakeEngine({
      canvas,
      mode,
      difficulty,
      best: getBest(mode, difficulty),
      onHud: (h) => setHud(h),
      onPauseChange: (paused) => setPhase(paused ? "paused" : "playing"),
      onGameOver: (s) => {
        const isNewBest = recordBest(mode, difficulty, s.score);
        setNewBest(isNewBest);
        setStats(s);
        setPhase("over");
      },
    });
    engineRef.current = engine;
    incrementGamesPlayed();
    engine.start();

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [runId, mode, difficulty]);

  // --------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      const dirs: Record<string, [number, number]> = {
        ArrowUp: [0, -1],
        w: [0, -1],
        W: [0, -1],
        ArrowDown: [0, 1],
        s: [0, 1],
        S: [0, 1],
        ArrowLeft: [-1, 0],
        a: [-1, 0],
        A: [-1, 0],
        ArrowRight: [1, 0],
        d: [1, 0],
        D: [1, 0],
      };
      if (dirs[k]) {
        e.preventDefault();
        engineRef.current?.steer(dirs[k][0], dirs[k][1]);
        return;
      }
      if (k === " " || k === "Escape" || k === "p" || k === "P") {
        e.preventDefault();
        if (phase === "over") {
          if (k === "Escape") onExit();
          return;
        }
        engineRef.current?.togglePause();
        return;
      }
      if (k === "r" || k === "R") {
        e.preventDefault();
        restart();
        return;
      }
      if (k === "Enter" && phase === "over") {
        e.preventDefault();
        restart();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, restart, onExit]);

  // ---------------------------------------------------- auto-pause on blur
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) engineRef.current?.forcePause();
    };
    const onBlur = () => engineRef.current?.forcePause();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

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

  const handleSaveScore = () => {
    if (!stats) return;
    const name = (callsign.trim() || "ACE").toUpperCase().slice(0, 10);
    setCallsign(name);
    saveSettings({ ...loadSettings(), callsign: name });
    addToLeaderboard({ name, score: stats.score, mode, difficulty });
    setSavedEntry(true);
    audio.playPowerUp();
  };

  // ------------------------------------------------------------ touch input
  const onTouchStart = (e: React.TouchEvent) => {
    const touch = e.changedTouches[0];
    touchStart.current = { x: touch.clientX, y: touch.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (!touchStart.current) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - touchStart.current.x;
    const dy = touch.clientY - touchStart.current.y;
    touchStart.current = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
    if (Math.abs(dx) > Math.abs(dy)) engineRef.current?.steer(Math.sign(dx), 0);
    else engineRef.current?.steer(0, Math.sign(dy));
  };

  const hudScore = hud?.score ?? 0;
  const hudBest = hud?.best ?? getBest(mode, difficulty);
  const hudLevel = hud?.level ?? 1;
  const timeLow = hud?.timeLeft !== null && hud?.timeLeft !== undefined && hud.timeLeft <= 10;
  const canSave = stats !== null && !savedEntry && qualifiesForLeaderboard(stats.score);
  const isTimeRun = stats?.reason === "time";

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-abyss font-body text-white select-none">
      {/* ambient backdrop */}
      <div className="pointer-events-none absolute -top-40 -left-40 h-96 w-96 rounded-full bg-cyan-500/10 blur-[130px]" />
      <div className="pointer-events-none absolute -bottom-40 -right-40 h-96 w-96 rounded-full bg-fuchsia-500/10 blur-[130px]" />

      <div className="relative z-10 flex h-full flex-col">
        {/* ------------------------------------------------------------- HUD */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-cyan-400/10 bg-[#070b18]/80 px-3 backdrop-blur-md sm:h-16 sm:px-5">
          <div className="flex min-w-0 items-center gap-4 sm:gap-7">
            <div className="hidden items-center gap-2 md:flex">
              <div className="flex h-8 w-8 items-center justify-center rounded-md border border-lime-400/40 bg-lime-400/10 shadow-[0_0_14px_rgba(57,255,20,0.25)]">
                <Zap size={16} className="text-lime-400" strokeWidth={2.4} />
              </div>
              <span className="font-display text-[11px] font-bold tracking-[0.28em] text-lime-300/90">NEON&nbsp;SNAKE</span>
            </div>

            <div className="flex flex-col leading-none">
              <span className="font-tmono text-[9px] tracking-[0.3em] text-cyan-400/60">SCORE</span>
              <span className="font-display text-lg font-extrabold tabular-nums text-cyan-100 text-glow-cyan sm:text-2xl">
                {hudScore.toLocaleString()}
              </span>
            </div>

            <div className="flex flex-col leading-none">
              <span className="flex items-center gap-1 font-tmono text-[9px] tracking-[0.3em] text-amber-400/70">
                <Crown size={10} strokeWidth={2.5} /> BEST
              </span>
              <span className="font-display text-sm font-bold tabular-nums text-amber-200/90 sm:text-lg">
                {hudBest.toLocaleString()}
              </span>
            </div>

            <div className="hidden flex-col leading-none sm:flex">
              <span className="font-tmono text-[9px] tracking-[0.3em] text-fuchsia-400/60">LEVEL</span>
              <span className="font-display text-sm font-bold tabular-nums text-fuchsia-200/90 sm:text-lg">
                {String(hudLevel).padStart(2, "0")}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {hud?.timeLeft !== null && hud?.timeLeft !== undefined && (
              <div
                className={`mr-1 flex items-center gap-1.5 rounded-md border px-2 py-1.5 sm:px-3 ${
                  timeLow
                    ? "border-red-500/60 bg-red-500/15 text-red-300 shadow-[0_0_16px_rgba(255,59,91,0.35)]"
                    : "border-cyan-400/25 bg-cyan-400/5 text-cyan-100"
                }`}
              >
                <Timer size={15} strokeWidth={2.2} />
                <span className="font-display text-sm font-bold tabular-nums sm:text-base">
                  {Math.ceil(hud.timeLeft)}
                </span>
              </div>
            )}

            <button onClick={toggleMusic} aria-label="Toggle music" className="icon-btn flex h-9 w-9 items-center justify-center rounded-md sm:h-10 sm:w-10">
              <Music size={17} strokeWidth={2} className={musicOn ? "text-cyan-300" : "text-cyan-200/30"} />
            </button>
            <button onClick={toggleSfx} aria-label="Toggle sound effects" className="icon-btn flex h-9 w-9 items-center justify-center rounded-md sm:h-10 sm:w-10">
              {sfxOn ? <Volume2 size={17} strokeWidth={2} /> : <VolumeX size={17} strokeWidth={2} className="text-cyan-200/30" />}
            </button>
            <button
              onClick={() => (phase === "over" ? undefined : engineRef.current?.togglePause())}
              aria-label="Pause or resume"
              className="icon-btn flex h-9 w-9 items-center justify-center rounded-md border-cyan-400/40 text-cyan-200 sm:h-10 sm:w-10"
            >
              {phase === "paused" ? <Play size={17} strokeWidth={2.2} /> : <Pause size={17} strokeWidth={2.2} />}
            </button>
          </div>
        </header>

        {/* --------------------------------------------------------- canvas */}
        <main className="relative flex min-h-0 flex-1 items-center justify-center p-2 sm:p-3">
          <div
            className="relative aspect-square max-h-full max-w-full"
            style={{ height: "min(100%, 100vw - 1rem)" }}
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
          >
            {/* neon frame */}
            <div className="pointer-events-none absolute -inset-[3px] rounded-xl border border-cyan-400/30 shadow-[0_0_45px_rgba(0,240,255,0.16),inset_0_0_45px_rgba(0,240,255,0.06)]" />
            <div className="absolute inset-0 overflow-hidden rounded-lg bg-[#04060d]">
              <canvas ref={canvasRef} className="game-canvas absolute inset-0 m-auto" />
              <div className="scanlines pointer-events-none absolute inset-0 z-10" />
              <div className="pointer-events-none absolute inset-0 z-10 bg-[radial-gradient(ellipse_at_center,transparent_58%,rgba(2,4,10,0.5)_100%)]" />

              {/* combo meter */}
              {hud && hud.combo >= 2 && (
                <div className="absolute left-1/2 top-2 z-20 flex -translate-x-1/2 flex-col items-center">
                  <div className="font-display text-[11px] font-extrabold tracking-[0.2em] text-fuchsia-300 text-glow-magenta sm:text-xs">
                    COMBO ×{hud.combo}
                  </div>
                  <div className="mt-1 h-[3px] w-32 overflow-hidden rounded-full bg-fuchsia-950/80 sm:w-40">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 via-pink-400 to-amber-300 shadow-[0_0_8px_rgba(255,43,214,0.8)]"
                      style={{ width: `${hud.comboFrac * 100}%`, transition: "width 120ms linear" }}
                    />
                  </div>
                </div>
              )}

              {/* active power-up chips */}
              {hud && (hud.shield || hud.slowmo > 0 || hud.doubleScore > 0 || hud.ghost > 0) && (
                <div className="absolute right-2 top-2 z-20 flex flex-col items-end gap-1.5">
                  {hud.shield && (
                    <span className="flex items-center gap-1.5 rounded border border-cyan-400/50 bg-cyan-950/70 px-2 py-1 font-tmono text-[10px] tracking-widest text-cyan-300 shadow-[0_0_12px_rgba(0,240,255,0.35)]">
                      <Shield size={11} strokeWidth={2.5} /> SHIELD
                    </span>
                  )}
                  {hud.slowmo > 0 && (
                    <span className="flex items-center gap-1.5 rounded border border-violet-400/50 bg-violet-950/70 px-2 py-1 font-tmono text-[10px] tabular-nums tracking-widest text-violet-300 shadow-[0_0_12px_rgba(160,107,255,0.35)]">
                      <Clock3 size={11} strokeWidth={2.5} /> {hud.slowmo.toFixed(1)}s
                    </span>
                  )}
                  {hud.doubleScore > 0 && (
                    <span className="flex items-center gap-1.5 rounded border border-amber-400/50 bg-amber-950/70 px-2 py-1 font-tmono text-[10px] tabular-nums tracking-widest text-amber-300 shadow-[0_0_12px_rgba(255,196,0,0.35)]">
                      <Star size={11} strokeWidth={2.5} /> 2× {hud.doubleScore.toFixed(1)}s
                    </span>
                  )}
                  {hud.ghost > 0 && (
                    <span className="flex items-center gap-1.5 rounded border border-emerald-400/50 bg-emerald-950/70 px-2 py-1 font-tmono text-[10px] tabular-nums tracking-widest text-emerald-300 shadow-[0_0_12px_rgba(92,255,192,0.35)]">
                      <Ghost size={11} strokeWidth={2.5} /> {hud.ghost.toFixed(1)}s
                    </span>
                  )}
                </div>
              )}

              {/* ============================================== PAUSE OVERLAY */}
              {phase === "paused" && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-[#03060e]/78 backdrop-blur-[6px] sm:gap-5">
                  {/* equalizer */}
                  <div className="flex h-8 items-end gap-1.5" aria-hidden>
                    {[0.5, 0.9, 1.25, 0.7, 1.1, 0.62, 0.95].map((delay, i) => (
                      <span
                        key={i}
                        className="eq-bar w-1.5 rounded-sm bg-cyan-400 shadow-[0_0_10px_rgba(0,240,255,0.7)]"
                        style={{ height: "100%", animationDelay: `${delay * -0.4}s`, animationDuration: `${0.65 + delay * 0.35}s` }}
                      />
                    ))}
                  </div>

                  <div className="flex flex-col items-center">
                    <h2 className="font-display text-3xl font-black tracking-[0.3em] text-cyan-100 text-glow-cyan sm:text-4xl">STANDBY</h2>
                    <span className="mt-1 font-tmono text-[10px] tracking-[0.35em] text-cyan-500/80">// RUN PAUSED</span>
                  </div>

                  <div className="flex flex-col items-stretch gap-2 w-60">
                    <button onClick={() => engineRef.current?.resume()} className="btn-primary chamfer-sm flex h-12 items-center justify-center gap-2 font-display text-xs font-extrabold tracking-[0.25em]">
                      <Play size={16} strokeWidth={2.6} fill="currentColor" /> RESUME
                    </button>
                    <button onClick={restart} className="btn-ghost chamfer-sm flex h-10 items-center justify-center gap-2 font-display text-[10px] font-bold tracking-[0.25em]">
                      <RotateCcw size={14} strokeWidth={2.4} /> RESTART RUN
                    </button>
                    <button onClick={onExit} className="btn-ghost chamfer-sm flex h-10 items-center justify-center gap-2 border-red-400/25 font-display text-[10px] font-bold tracking-[0.25em] !text-red-300/80 hover:!text-red-200">
                      <Home size={14} strokeWidth={2.4} /> ABANDON RUN
                    </button>
                  </div>

                  <div className="flex items-center gap-3 font-tmono text-[9px] tracking-[0.25em] text-cyan-200/40">
                    <span>SPACE — RESUME</span>
                    <span className="text-cyan-500/50">◆</span>
                    <span>ESC — RESUME</span>
                  </div>
                </div>
              )}

              {/* ========================================== GAME OVER OVERLAY */}
              {phase === "over" && stats && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 overflow-y-auto bg-[#0a030c]/80 p-3 backdrop-blur-[6px] sm:gap-4">
                  {isTimeRun ? (
                    <Hourglass size={34} className="text-amber-300 text-glow-amber" strokeWidth={1.6} />
                  ) : (
                    <Skull size={34} className="text-red-400 text-glow-red" strokeWidth={1.6} />
                  )}

                  <div className="flex flex-col items-center">
                    <span className={`font-tmono text-[9px] tracking-[0.4em] ${isTimeRun ? "text-amber-500/90" : "text-red-500/90"}`}>
                      {MODE_META[mode].label.toUpperCase()} // {DIFF_META[difficulty].label.toUpperCase()}
                    </span>
                    <h2 className={`mt-1 text-center font-display text-2xl font-black tracking-[0.18em] sm:text-4xl ${isTimeRun ? "text-amber-200 text-glow-amber" : "text-red-400 text-glow-red"}`}>
                      {REASON_COPY[stats.reason].title}
                    </h2>
                    <span className="mt-1 font-tmono text-[8px] tracking-[0.22em] text-rose-200/45 sm:text-[9px]">
                      {REASON_COPY[stats.reason].flavor}
                    </span>
                  </div>

                  {newBest && (
                    <div className="anim-best-pop flex items-center gap-2 rounded-full border border-amber-400/60 bg-amber-400/15 px-4 py-1.5 shadow-[0_0_28px_rgba(255,196,0,0.4)]">
                      <Zap size={14} className="text-amber-300" strokeWidth={2.6} fill="currentColor" />
                      <span className="font-display text-[11px] font-extrabold tracking-[0.3em] text-amber-300">NEW PERSONAL BEST</span>
                    </div>
                  )}

                  <div className="font-display text-5xl font-black tabular-nums leading-none text-white text-glow-cyan sm:text-6xl">
                    {stats.score.toLocaleString()}
                  </div>

                  <div className="grid w-full max-w-sm grid-cols-3 gap-1.5">
                    {[
                      { label: "BEST", value: Math.max(getBest(mode, difficulty), stats.score).toLocaleString() },
                      { label: "LEVEL", value: String(stats.level) },
                      { label: "MAX COMBO", value: `×${stats.maxCombo}` },
                      { label: "LENGTH", value: String(stats.length) },
                      { label: "SURVIVED", value: formatTime(stats.timeSurvived) },
                      { label: "FRUIT", value: String(stats.foodsEaten) },
                    ].map((item) => (
                      <div key={item.label} className="flex flex-col items-center rounded-md border border-cyan-400/12 bg-cyan-400/[0.04] px-2 py-1.5">
                        <span className="font-tmono text-[8px] tracking-[0.28em] text-cyan-500/70">{item.label}</span>
                        <span className="mt-0.5 font-display text-sm font-bold tabular-nums text-cyan-100">{item.value}</span>
                      </div>
                    ))}
                  </div>

                  {/* leaderboard logging */}
                  {canSave && (
                    <div className="flex w-full max-w-sm items-center gap-2">
                      <input
                        className="neon-input h-10 flex-1 rounded-md px-3 font-display text-xs font-bold uppercase tracking-[0.25em]"
                        value={callsign}
                        maxLength={10}
                        autoFocus
                        onChange={(e) => setCallsign(e.target.value.toUpperCase())}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveScore();
                          e.stopPropagation();
                        }}
                        aria-label="Callsign for leaderboard"
                      />
                      <button onClick={handleSaveScore} className="btn-ghost chamfer-sm flex h-10 items-center gap-1.5 px-3 font-display text-[10px] font-bold tracking-[0.2em]">
                        LOG SCORE
                      </button>
                    </div>
                  )}
                  {savedEntry && (
                    <div className="flex items-center gap-2 font-tmono text-[10px] tracking-[0.3em] text-emerald-400">
                      <CircleCheck size={13} strokeWidth={2.4} /> LOGGED IN HALL OF FAME
                    </div>
                  )}

                  <div className="flex w-full max-w-sm items-stretch gap-2">
                    <button onClick={restart} className="btn-primary chamfer-sm flex h-12 flex-1 items-center justify-center gap-2 font-display text-[11px] font-extrabold tracking-[0.22em]">
                      <Zap size={16} strokeWidth={2.6} fill="currentColor" /> INSTANT RESTART
                    </button>
                    <button onClick={onExit} aria-label="Back to menu" className="btn-ghost chamfer-sm flex h-12 w-12 items-center justify-center">
                      <Home size={17} strokeWidth={2.2} />
                    </button>
                  </div>
                  <span className="font-tmono text-[8px] tracking-[0.3em] text-cyan-200/35">R — INSTANT RESTART · ESC — MAIN MENU</span>
                </div>
              )}
            </div>
          </div>
        </main>

        {/* --------------------------------------------- touch d-pad (mobile) */}
        <div className="shrink-0 pb-2 md:hidden [@media(max-height:500px)]:hidden">
          <div className="mx-auto grid w-36 grid-cols-3 gap-1.5">
            <span />
            <button className="dpad-btn flex h-12 items-center justify-center rounded-lg" aria-label="Steer up" onPointerDown={(e) => { e.preventDefault(); engineRef.current?.steer(0, -1); }}>
              <ChevronUp size={22} strokeWidth={2.4} />
            </button>
            <span />
            <button className="dpad-btn flex h-12 items-center justify-center rounded-lg" aria-label="Steer left" onPointerDown={(e) => { e.preventDefault(); engineRef.current?.steer(-1, 0); }}>
              <ChevronLeft size={22} strokeWidth={2.4} />
            </button>
            <button className="dpad-btn flex h-12 items-center justify-center rounded-lg opacity-70" aria-label="Pause" onPointerDown={(e) => { e.preventDefault(); engineRef.current?.togglePause(); }}>
              {phase === "paused" ? <Play size={18} strokeWidth={2.4} /> : <Pause size={18} strokeWidth={2.4} />}
            </button>
            <button className="dpad-btn flex h-12 items-center justify-center rounded-lg" aria-label="Steer right" onPointerDown={(e) => { e.preventDefault(); engineRef.current?.steer(1, 0); }}>
              <ChevronRight size={22} strokeWidth={2.4} />
            </button>
            <span />
            <button className="dpad-btn flex h-12 items-center justify-center rounded-lg" aria-label="Steer down" onPointerDown={(e) => { e.preventDefault(); engineRef.current?.steer(0, 1); }}>
              <ChevronDown size={22} strokeWidth={2.4} />
            </button>
            <span />
          </div>
        </div>

        {/* ------------------------------------------------ desktop hint bar */}
        <footer className="hidden h-9 shrink-0 items-center justify-between border-t border-cyan-400/8 bg-[#070b18]/60 px-5 font-tmono text-[9px] tracking-[0.3em] text-cyan-200/30 md:flex">
          <span>ARROWS / WASD — STEER</span>
          <span className="text-cyan-400/40">{MODE_META[mode].label.toUpperCase()} PROTOCOL · {DIFF_META[difficulty].label.toUpperCase()} VOLTAGE</span>
          <span>SPACE — PAUSE ◆ R — QUICK RESTART</span>
        </footer>
      </div>
    </div>
  );
}
