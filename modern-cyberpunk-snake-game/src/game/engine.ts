// ---------------------------------------------------------------------------
// NEON SNAKE — core engine
// Fixed-timestep simulation + interpolated 60fps rendering on canvas 2D.
// ---------------------------------------------------------------------------

import { audio } from "./audio";
import type { Difficulty, GameMode } from "./store";

export type DeathReason = "wall" | "self" | "obstacle" | "time";
export type EngineStatus = "countdown" | "playing" | "paused" | "dying" | "over";
export type PowerKind = "shield" | "slowmo" | "double" | "ghost";

export interface HudSnapshot {
  score: number;
  best: number;
  level: number;
  combo: number;
  comboFrac: number;
  shield: boolean;
  slowmo: number;
  doubleScore: number;
  ghost: number;
  timeLeft: number | null;
  speed: number;
}

export interface GameOverStats {
  score: number;
  level: number;
  length: number;
  timeSurvived: number;
  maxCombo: number;
  foodsEaten: number;
  reason: DeathReason;
}

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  mode: GameMode;
  difficulty: Difficulty;
  best: number;
  onHud: (hud: HudSnapshot) => void;
  onPauseChange: (paused: boolean) => void;
  onGameOver: (stats: GameOverStats) => void;
}

const GRID = 22;
const COMBO_WINDOW = 2.4;
const RUSH_SECONDS = 60;

const DIFFS: Record<Difficulty, { start: number; max: number; step: number }> = {
  chill: { start: 6.5, max: 13, step: 0.75 },
  classic: { start: 8.0, max: 17, step: 1.0 },
  insane: { start: 10.5, max: 21, step: 1.2 },
};

interface Cell {
  x: number;
  y: number;
}

interface Food {
  x: number;
  y: number;
  kind: "normal" | "golden";
  ttl: number;
  t: number;
}

interface PowerUp {
  x: number;
  y: number;
  kind: PowerKind;
  ttl: number;
  t: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  drag: number;
}

interface FloatText {
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  text: string;
  color: string;
  size: number;
}

interface Ring {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  maxLife: number;
  color: string;
  width: number;
}

interface Dust {
  nx: number;
  ny: number;
  size: number;
  phase: number;
  speed: number;
}

const POWER_CYCLE: PowerKind[] = ["shield", "double", "slowmo", "ghost"];
const POWER_COLORS: Record<PowerKind, string> = {
  shield: "#00f0ff",
  slowmo: "#a06bff",
  double: "#ffc400",
  ghost: "#5cffc0",
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

export class SnakeEngine {
  private opts: EngineOptions;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private lastTime = 0;
  private acc = 0;
  private elapsed = 0;

  private view = 600;
  private dpr = 1;
  private cell = 600 / GRID;

  private status: EngineStatus = "countdown";
  private countdownT = 1.7;
  private lastCount = 4;
  private deathT = 0;
  private deathReason: DeathReason = "wall";
  private diedByTime = false;
  private overFired = false;

  private snake: Cell[] = [];
  private prevSnake: Cell[] = [];
  private dir: Cell = { x: 1, y: 0 };
  private dirQueue: Cell[] = [];
  private headAngle = 0;

  private foods: Food[] = [];
  private power: PowerUp | null = null;
  private obstacles: Cell[] = [];
  private particles: Particle[] = [];
  private texts: FloatText[] = [];
  private rings: Ring[] = [];
  private dust: Dust[] = [];

  private score = 0;
  private combo = 0;
  private comboT = 0;
  private maxCombo = 0;
  private foodsEaten = 0;
  private level = 1;
  private best: number;
  private timeSurvived = 0;
  private rushLeft = RUSH_SECONDS;

  private shield = false;
  private slowmoT = 0;
  private doubleT = 0;
  private ghostT = 0;
  private invulnT = 0;

  private shakeMag = 0;
  private shakeT = 0;
  private pulse = 0;
  private flash = 0;
  private flashColor = "#ffffff";
  private tongueT = 0;
  private foodsSinceGolden = 0;
  private foodsSincePower = 0;
  private powerCycle = 0;
  private obstacleTimer = 0;
  private hudTimer = 0;

  private resizeObserver: ResizeObserver | null = null;

  constructor(options: EngineOptions) {
    this.opts = options;
    this.canvas = options.canvas;
    this.best = options.best;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D not supported");
    this.ctx = ctx;

    for (let i = 0; i < 34; i++) {
      this.dust.push({ nx: Math.random(), ny: Math.random(), size: rand(0.6, 2.1), phase: rand(0, Math.PI * 2), speed: rand(0.12, 0.4) });
    }
    this.resetRun();
  }

  // ------------------------------------------------------------ public API
  start() {
    this.resize();
    if (typeof ResizeObserver !== "undefined" && this.canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.canvas.parentElement);
    }
    window.addEventListener("resize", this.resize);
    audio.ensure();
    audio.setMusicDucked(false);
    audio.setIntensity(1);
    audio.startMusic();
    this.lastTime = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  steer(dx: number, dy: number) {
    if (this.status !== "playing" && this.status !== "countdown") return;
    const queue = this.dirQueue;
    const last = queue.length > 0 ? queue[queue.length - 1] : this.dir;
    // forbid reversing, duplicating, or diagonal input
    if (dx !== 0 && dy !== 0) return;
    if (dx === 0 && dy === 0) return;
    if (last.x === dx && last.y === dy) return;
    if (last.x === -dx && last.y === -dy) return;
    if (queue.length >= 2) queue.shift();
    queue.push({ x: dx, y: dy });
  }

  togglePause() {
    if (this.status === "playing") this.pause();
    else if (this.status === "paused") this.resume();
  }

  pause() {
    if (this.status !== "playing") return;
    this.status = "paused";
    audio.playPause();
    audio.setMusicDucked(true);
    this.opts.onPauseChange(true);
  }

  resume() {
    if (this.status !== "paused") return;
    this.status = "playing";
    audio.playResume();
    audio.setMusicDucked(false);
    this.opts.onPauseChange(false);
  }

  forcePause() {
    this.pause();
  }

  getStatus() {
    return this.status;
  }

  // ------------------------------------------------------------ run setup
  private resetRun() {
    const mid = Math.floor(GRID / 2);
    this.snake = [];
    for (let i = 0; i < 4; i++) this.snake.push({ x: mid - 2 - i, y: mid });
    this.prevSnake = this.snake.map((c) => ({ ...c }));
    this.dir = { x: 1, y: 0 };
    this.dirQueue = [];
    this.headAngle = 0;
    this.foods = [];
    this.power = null;
    this.obstacles = [];
    this.particles = [];
    this.texts = [];
    this.rings = [];
    this.score = 0;
    this.combo = 0;
    this.comboT = 0;
    this.maxCombo = 0;
    this.foodsEaten = 0;
    this.level = 1;
    this.timeSurvived = 0;
    this.rushLeft = RUSH_SECONDS;
    this.shield = false;
    this.slowmoT = 0;
    this.doubleT = 0;
    this.ghostT = 0;
    this.invulnT = 0;
    this.shakeMag = 0;
    this.shakeT = 0;
    this.pulse = 0;
    this.flash = 0;
    this.tongueT = 0;
    this.foodsSinceGolden = 0;
    this.foodsSincePower = 0;
    this.powerCycle = 0;
    this.obstacleTimer = 0;
    this.hudTimer = 0;
    this.status = "countdown";
    this.countdownT = 1.7;
    this.lastCount = 4;
    this.deathT = 0;
    this.overFired = false;
    this.diedByTime = false;
    this.acc = 0;
    this.spawnFood("normal");
  }

  private resize = () => {
    const parent = this.canvas.parentElement;
    const size = Math.max(220, Math.floor(Math.min(parent?.clientWidth ?? 600, parent?.clientHeight ?? 600)));
    this.dpr = clamp(window.devicePixelRatio || 1, 1, 2.5);
    this.view = size;
    this.canvas.width = Math.floor(size * this.dpr);
    this.canvas.height = Math.floor(size * this.dpr);
    this.canvas.style.width = `${size}px`;
    this.canvas.style.height = `${size}px`;
    this.cell = size / GRID;
  };

  // ------------------------------------------------------------- spawning
  private isFree(x: number, y: number, minHeadDist = 0): boolean {
    if (x < 0 || y < 0 || x >= GRID || y >= GRID) return false;
    for (const c of this.snake) if (c.x === x && c.y === y) return false;
    for (const o of this.obstacles) if (o.x === x && o.y === y) return false;
    for (const f of this.foods) if (f.x === x && f.y === y) return false;
    if (this.power && this.power.x === x && this.power.y === y) return false;
    if (minHeadDist > 0) {
      const head = this.snake[0];
      if (Math.abs(head.x - x) + Math.abs(head.y - y) < minHeadDist) return false;
    }
    return true;
  }

  private randomFreeCell(minHeadDist = 3): Cell | null {
    for (let i = 0; i < 220; i++) {
      const x = Math.floor(Math.random() * GRID);
      const y = Math.floor(Math.random() * GRID);
      if (this.isFree(x, y, minHeadDist)) return { x, y };
    }
    return null;
  }

  private spawnFood(kind: "normal" | "golden") {
    const cell = this.randomFreeCell(2);
    if (!cell) return;
    this.foods.push({ x: cell.x, y: cell.y, kind, ttl: kind === "golden" ? 8 : Infinity, t: 0 });
  }

  private spawnPowerUp() {
    const cell = this.randomFreeCell(4);
    if (!cell) return;
    const kind = POWER_CYCLE[this.powerCycle % POWER_CYCLE.length];
    this.powerCycle += 1;
    this.power = { x: cell.x, y: cell.y, kind, ttl: 9, t: 0 };
  }

  private spawnObstacleCluster() {
    const desired = this.obstacleTarget();
    if (this.obstacles.length >= desired) return;
    const horizontal = Math.random() < 0.5;
    const length = Math.floor(rand(2, 4.6));
    for (let attempt = 0; attempt < 60; attempt++) {
      const sx = Math.floor(Math.random() * GRID);
      const sy = Math.floor(Math.random() * GRID);
      const cells: Cell[] = [];
      let ok = true;
      const head = this.snake[0];
      for (let i = 0; i < length; i++) {
        const x = horizontal ? sx + i : sx;
        const y = horizontal ? sy : sy + i;
        if (x >= GRID || y >= GRID) { ok = false; break; }
        const nearHead = Math.abs(head.x - x) + Math.abs(head.y - y) < 5;
        if (nearHead || !this.isFree(x, y)) { ok = false; break; }
        cells.push({ x, y });
      }
      if (!ok) continue;
      // never trap the player completely: keep total coverage sane
      this.obstacles.push(...cells);
      for (const c of cells) this.burst(c.x, c.y, 5, ["#ff2bd6", "#ff7ae4"], 60);
      return;
    }
  }

  private obstacleTarget(): number {
    if (this.level < 2) return 0;
    const base = (this.level - 1) * 2 + (this.opts.mode === "classic" ? 2 : 1);
    return Math.min(base, this.opts.mode === "rush" ? 8 : 12);
  }

  // --------------------------------------------------------------- update
  private currentInterval(): number {
    const d = DIFFS[this.opts.difficulty];
    const tps = Math.min(d.max, d.start + (this.level - 1) * d.step);
    const effective = this.slowmoT > 0 ? tps * 0.58 : tps;
    return 1 / effective;
  }

  private loop = (time: number) => {
    this.raf = requestAnimationFrame(this.loop);
    let dt = (time - this.lastTime) / 1000;
    this.lastTime = time;
    if (dt > 0.05) dt = 0.05;
    this.elapsed += dt;

    if (this.status === "countdown") {
      this.updateCountdown(dt);
      this.updateFx(dt);
    } else if (this.status === "playing") {
      this.timeSurvived += dt;
      if (this.opts.mode === "rush") {
        this.rushLeft -= dt;
        if (this.rushLeft <= 0) {
          this.rushLeft = 0;
          this.beginDeath("time");
        }
      }
      this.updateTimers(dt);
      this.acc += dt;
      const interval = this.currentInterval();
      let steps = 0;
      while (this.acc >= interval && steps < 4 && this.status === "playing") {
        this.acc -= interval;
        this.tick();
        steps += 1;
      }
      if (this.acc > interval) this.acc = interval;
      this.updateFx(dt);
    } else if (this.status === "dying") {
      this.deathT -= dt;
      this.updateFx(dt);
      if (this.deathT <= 0 && !this.overFired) {
        this.overFired = true;
        this.status = "over";
        this.opts.onGameOver({
          score: this.score,
          level: this.level,
          length: this.snake.length,
          timeSurvived: this.timeSurvived,
          maxCombo: this.maxCombo,
          foodsEaten: this.foodsEaten,
          reason: this.deathReason,
        });
      }
    } else {
      // paused / over — keep dust & rings alive for ambience
      this.updateFx(dt, true);
    }

    this.render(this.elapsed);

    this.hudTimer += dt;
    if (this.hudTimer >= 0.1) {
      this.hudTimer = 0;
      this.emitHud();
    }
  };

  private updateCountdown(dt: number) {
    this.countdownT -= dt;
    const idx = Math.ceil((this.countdownT / 1.7) * 4);
    const current = clamp(4 - idx, 0, 3);
    if (current !== this.lastCount) {
      this.lastCount = current;
      audio.playCountdown(current === 3);
    }
    if (this.countdownT <= 0) {
      this.status = "playing";
      this.acc = 0;
    }
  }

  private updateTimers(dt: number) {
    if (this.comboT > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) this.combo = 0;
    }
    if (this.slowmoT > 0) this.slowmoT -= dt;
    if (this.doubleT > 0) this.doubleT -= dt;
    if (this.ghostT > 0) this.ghostT -= dt;
    if (this.invulnT > 0) this.invulnT -= dt;
    if (this.tongueT > 0) this.tongueT -= dt;

    // food lifetimes / sparkle
    for (const f of this.foods) {
      f.t += dt;
      if (f.kind === "golden") f.ttl -= dt;
    }
    const expiredGolden = this.foods.filter((f) => f.kind === "golden" && f.ttl <= 0);
    for (const f of expiredGolden) this.burst(f.x, f.y, 8, ["#ffc400", "#fff3b0"], 70);
    this.foods = this.foods.filter((f) => !(f.kind === "golden" && f.ttl <= 0));

    if (this.power) {
      this.power.t += dt;
      this.power.ttl -= dt;
      if (this.power.ttl <= 0) {
        this.burst(this.power.x, this.power.y, 8, [POWER_COLORS[this.power.kind], "#ffffff"], 70);
        this.power = null;
      }
    }

    // obstacle pressure over time
    this.obstacleTimer += dt;
    if (this.obstacleTimer >= 7) {
      this.obstacleTimer = 0;
      this.spawnObstacleCluster();
    }
  }

  private updateFx(dt: number, ambientOnly = false) {
    // particles
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.pow(p.drag, dt * 60);
      p.vy *= Math.pow(p.drag, dt * 60);
    }
    this.particles = this.particles.filter((p) => p.life > 0);

    for (const t of this.texts) {
      t.life -= dt;
      t.y += t.vy * dt;
      t.vy *= Math.pow(0.92, dt * 60);
    }
    this.texts = this.texts.filter((t) => t.life > 0);

    for (const r of this.rings) {
      r.life -= dt;
      r.r = lerp(r.maxR, 6, Math.pow(r.life / r.maxLife, 1.6));
    }
    this.rings = this.rings.filter((r) => r.life > 0);

    // dust drifts upward, wraps around
    for (const d of this.dust) {
      d.ny -= d.speed * dt * 0.06;
      if (d.ny < -0.02) {
        d.ny = 1.02;
        d.nx = Math.random();
      }
    }

    if (!ambientOnly) {
      if (this.shakeT > 0) this.shakeT -= dt;
      this.shakeMag *= Math.pow(0.02, dt); // fast decay
      if (this.shakeMag < 0.2) this.shakeMag = 0;
      this.pulse *= Math.pow(0.09, dt);
      this.flash *= Math.pow(0.02, dt);
    }
  }

  // ---------------------------------------------------------------- sim
  private tick() {
    // consume next queued direction
    const next = this.dirQueue.shift();
    if (next) this.dir = next;

    this.prevSnake = this.snake.map((c) => ({ ...c }));

    const head = this.snake[0];
    let nx = head.x + this.dir.x;
    let ny = head.y + this.dir.y;

    const wraps = this.opts.mode !== "classic";
    const out = nx < 0 || ny < 0 || nx >= GRID || ny >= GRID;
    if (out && !wraps) {
      if (this.tryAbsorbFatal("wall", head)) {
        nx = (nx + GRID) % GRID;
        ny = (ny + GRID) % GRID;
        this.addRing(head.x, head.y, "#00f0ff", this.cell * 2.2);
      } else {
        this.beginDeath("wall");
        return;
      }
    }
    if (wraps) {
      nx = (nx + GRID) % GRID;
      ny = (ny + GRID) % GRID;
    }

    // figure out growth before collision test against body
    const foodHit = this.foods.find((f) => f.x === nx && f.y === ny) ?? null;
    const powerHit = this.power && this.power.x === nx && this.power.y === ny ? this.power : null;
    const growing = foodHit !== null;
    const body = growing ? this.snake : this.snake.slice(0, -1);

    if (this.ghostT <= 0 && this.invulnT <= 0) {
      const hitSelf = body.some((c) => c.x === nx && c.y === ny);
      if (hitSelf) {
        if (!this.tryAbsorbFatal("self", head)) {
          this.beginDeath("self");
          return;
        }
      }
    }

    const obstacleIdx = this.obstacles.findIndex((o) => o.x === nx && o.y === ny);
    if (obstacleIdx >= 0) {
      if (this.ghostT <= 0 && this.invulnT <= 0) {
        if (!this.tryAbsorbFatal("obstacle", head, obstacleIdx)) {
          this.beginDeath("obstacle");
          return;
        }
      } else if (this.ghostT > 0) {
        // ghost phases straight through firewalls
        this.obstacles.splice(obstacleIdx, 1);
        this.burst(nx, ny, 10, ["#ff2bd6", "#ffffff"], 120);
      }
    }

    // move
    this.snake.unshift({ x: nx, y: ny });
    if (!growing) this.snake.pop();

    // resolve food
    if (foodHit) this.eatFood(foodHit);
    if (powerHit) this.collectPowerUp(powerHit);

    // keep exactly one normal food in play
    if (!this.foods.some((f) => f.kind === "normal")) this.spawnFood("normal");

    // level-ups
    const newLevel = 1 + Math.floor(this.foodsEaten / 5);
    if (newLevel !== this.level) {
      this.level = newLevel;
      audio.playLevelUp();
      audio.setIntensity(this.level);
      this.pulse = 1.4;
      this.flashColor = "#39ff14";
      this.flash = Math.max(this.flash, 0.35);
      this.addText(GRID / 2, GRID / 2 - 2, `LEVEL ${this.level}`, "#39ff14", 0.9);
      this.addRing(nx, ny, "#39ff14", this.cell * 3.4);
      this.spawnObstacleCluster();
    }
  }

  /** Returns true if the shield absorbed the hit. */
  private tryAbsorbFatal(reason: DeathReason, head: Cell, obstacleIdx?: number): boolean {
    if (!this.shield) return false;
    this.shield = false;
    this.invulnT = 2.5;
    this.ghostT = Math.max(this.ghostT, 2.5);
    this.flashColor = "#00f0ff";
    this.flash = Math.max(this.flash, 0.55);
    this.shake(13);
    audio.playShieldBreak();
    this.addText(head.x + 0.5, head.y + 0.5, "SHIELD DOWN", "#00f0ff", 0.62);
    this.addRing(head.x, head.y, "#00f0ff", this.cell * 3);
    if (reason === "obstacle" && obstacleIdx !== undefined) {
      const [removed] = this.obstacles.splice(obstacleIdx, 1);
      this.burst(removed.x, removed.y, 14, ["#ff2bd6", "#00f0ff", "#ffffff"], 150);
    }
    return true;
  }

  private eatFood(food: Food) {
    this.foods = this.foods.filter((f) => f !== food);
    const isGolden = food.kind === "golden";

    this.combo += 1;
    this.comboT = COMBO_WINDOW;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.foodsEaten += 1;
    this.foodsSinceGolden += 1;
    this.foodsSincePower += 1;

    const base = isGolden ? 50 : 10;
    const comboBonus = Math.min((this.combo - 1) * 2, 20);
    const multiplier = this.doubleT > 0 ? 2 : 1;
    const gained = (base + comboBonus) * multiplier;
    this.score += gained;

    const color = isGolden ? "#ffc400" : "#ff2bd6";
    this.burst(food.x, food.y, isGolden ? 22 : 12, [color, "#ffffff", isGolden ? "#ffe97a" : "#ff8df0"], 170);
    this.addRing(food.x, food.y, color, this.cell * (isGolden ? 2.6 : 1.7));
    this.addText(food.x + 0.5, food.y + 0.35, `+${gained}`, isGolden ? "#ffe97a" : "#ffb3ec", isGolden ? 0.66 : 0.5);
    this.pulse = Math.max(this.pulse, 0.7);
    this.flashColor = isGolden ? "#ffc400" : "#ff2bd6";
    this.flash = Math.max(this.flash, 0.16);
    this.shake(isGolden ? 5 : 2.6);
    this.tongueT = 0.38;

    if (isGolden) audio.playGolden();
    else audio.playEat(this.combo);

    if (this.combo > 0 && this.combo % 5 === 0) {
      this.addText(this.snake[0].x + 0.5, this.snake[0].y - 0.4, `COMBO x${this.combo}`, "#ff2bd6", 0.66);
      this.pulse = Math.max(this.pulse, 1.1);
    }

    // spawn golden side-dish occasionally
    if (!this.foods.some((f) => f.kind === "golden") && this.foodsSinceGolden >= 4 && Math.random() < 0.55) {
      this.foodsSinceGolden = 0;
      this.spawnFood("golden");
    }
    // spawn power-up regularly
    if (!this.power && this.foodsSincePower >= 6) {
      this.foodsSincePower = 0;
      this.spawnPowerUp();
    }
  }

  private collectPowerUp(power: PowerUp) {
    this.power = null;
    this.score += 25 * (this.doubleT > 0 ? 2 : 1);
    const color = POWER_COLORS[power.kind];
    audio.playPowerUp();
    this.burst(power.x, power.y, 18, [color, "#ffffff"], 150);
    this.addRing(power.x, power.y, color, this.cell * 2.2);

    switch (power.kind) {
      case "shield":
        this.shield = true;
        this.addText(power.x + 0.5, power.y + 0.4, "SHIELD ONLINE", "#00f0ff", 0.55);
        break;
      case "slowmo":
        this.slowmoT = 5;
        this.addText(power.x + 0.5, power.y + 0.4, "SLOW-MO ENGAGED", "#a06bff", 0.55);
        break;
      case "double":
        this.doubleT = 8;
        this.addText(power.x + 0.5, power.y + 0.4, "2X SCORE", "#ffc400", 0.6);
        break;
      case "ghost":
        this.ghostT = Math.max(this.ghostT, 6);
        this.addText(power.x + 0.5, power.y + 0.4, "PHASE GHOST", "#5cffc0", 0.55);
        break;
    }
  }

  private beginDeath(reason: DeathReason) {
    this.status = "dying";
    this.deathReason = reason;
    this.deathT = reason === "time" ? 1.4 : 1.6;
    this.diedByTime = reason === "time";

    if (reason === "time") {
      audio.playTimeExpired();
      this.flashColor = "#ffc400";
      this.flash = 0.5;
      const m = this.snake[0];
      this.addText(GRID / 2, GRID / 2 - 2, "TIME UP", "#ffc400", 1.0);
      this.addRing(m.x, m.y, "#ffc400", this.cell * 4);
      for (let i = 0; i < this.snake.length; i += 2) {
        const c = this.snake[i];
        this.burst(c.x, c.y, 2, ["#ffc400", "#fff3b0", "#ffffff"], 130);
      }
    } else {
      audio.playDeath();
      this.flashColor = "#ff3b5b";
      this.flash = 0.75;
      this.shake(17);
      for (const c of this.snake) {
        this.burst(c.x, c.y, 3, ["#39ff14", "#a8ff6e", "#00f0ff", "#ffffff"], 210);
      }
      const head = this.snake[0];
      this.addRing(head.x, head.y, "#ff3b5b", this.cell * 4.5);
      this.addRing(head.x, head.y, "#ffffff", this.cell * 2.6);
    }
  }

  // ------------------------------------------------------------ effects
  private shake(mag: number) {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeT = 0.55;
  }

  private burst(cellX: number, cellY: number, count: number, colors: string[], speed: number) {
    const px = (cellX + 0.5) * this.cell;
    const py = (cellY + 0.5) * this.cell;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const v = rand(speed * 0.35, speed);
      this.particles.push({
        x: px,
        y: py,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v,
        life: rand(0.45, 1.05),
        maxLife: 1.05,
        size: rand(1.4, 3.6) * (this.cell / 34),
        color: colors[Math.floor(Math.random() * colors.length)],
        drag: 0.9,
      });
    }
  }

  private addText(cellX: number, cellY: number, text: string, color: string, sizeScale: number) {
    this.texts.push({
      x: cellX * this.cell,
      y: cellY * this.cell,
      vy: -this.cell * 1.35,
      life: 1.05,
      maxLife: 1.05,
      text,
      color,
      size: this.cell * sizeScale,
    });
  }

  private addRing(cellX: number, cellY: number, color: string, maxR: number) {
    this.rings.push({
      x: (cellX + 0.5) * this.cell,
      y: (cellY + 0.5) * this.cell,
      r: 6,
      maxR,
      life: 0.55,
      maxLife: 0.55,
      color,
      width: 3,
    });
  }

  private emitHud() {
    this.opts.onHud({
      score: this.score,
      best: Math.max(this.best, this.score),
      level: this.level,
      combo: this.combo,
      comboFrac: this.combo > 0 ? clamp(this.comboT / COMBO_WINDOW, 0, 1) : 0,
      shield: this.shield,
      slowmo: Math.max(0, this.slowmoT),
      doubleScore: Math.max(0, this.doubleT),
      ghost: Math.max(0, this.ghostT),
      timeLeft: this.opts.mode === "rush" ? Math.max(0, this.rushLeft) : null,
      speed: DIFFS[this.opts.difficulty].start + (this.level - 1) * DIFFS[this.opts.difficulty].step,
    });
  }

  // ------------------------------------------------------------- render
  private render(t: number) {
    const ctx = this.ctx;
    const dpr = this.dpr;
    const view = this.view;
    const cell = this.cell;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, view, view);

    // camera shake
    const shakePower = this.shakeMag * clamp(this.shakeT / 0.55, 0, 1);
    const sx = shakePower > 0 ? rand(-1, 1) * shakePower : 0;
    const sy = shakePower > 0 ? rand(-1, 1) * shakePower : 0;

    ctx.save();
    ctx.translate(sx, sy);

    this.renderBackground(ctx, t, view, cell);
    this.renderObstacles(ctx, t, cell);
    this.renderFoods(ctx, t, cell);
    this.renderPowerUp(ctx, t, cell);
    if (this.status !== "dying" || this.deathT > 1.35) {
      this.renderSnake(ctx, t, cell);
    } else if (this.diedByTime) {
      this.renderSnake(ctx, t, cell);
    }
    this.renderRings(ctx);
    this.renderParticles(ctx);
    this.renderTexts(ctx);

    ctx.restore();

    // screen-wide flash
    if (this.flash > 0.02) {
      ctx.save();
      ctx.globalAlpha = clamp(this.flash, 0, 1) * 0.55;
      ctx.globalCompositeOperation = "screen";
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, view, view);
      ctx.restore();
    }

    if (this.status === "countdown") this.renderCountdown(ctx, view, cell);
  }

  private renderBackground(ctx: CanvasRenderingContext2D, t: number, view: number, cell: number) {
    // base gradient
    const base = ctx.createRadialGradient(view / 2, view / 2, view * 0.08, view / 2, view / 2, view * 0.78);
    base.addColorStop(0, "#0b1226");
    base.addColorStop(0.55, "#070b1a");
    base.addColorStop(1, "#04060d");
    ctx.fillStyle = base;
    ctx.fillRect(-30, -30, view + 60, view + 60);

    // roaming light sweep — the arena feels alive
    const sweepPhase = (t % 6.5) / 6.5;
    const sweepX = -view * 0.4 + sweepPhase * view * 1.8;
    const sweep = ctx.createLinearGradient(sweepX - view * 0.18, 0, sweepX + view * 0.18, 0);
    sweep.addColorStop(0, "rgba(0,240,255,0)");
    sweep.addColorStop(0.5, "rgba(0,240,255,0.055)");
    sweep.addColorStop(1, "rgba(0,240,255,0)");
    ctx.fillStyle = sweep;
    ctx.fillRect(-30, -30, view + 60, view + 60);

    // grid lattice
    const pulse = this.pulse;
    const minor = 0.038 + pulse * 0.16;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < GRID; i++) {
      const p = Math.round(i * cell) + 0.5;
      ctx.moveTo(p, 0);
      ctx.lineTo(p, view);
      ctx.moveTo(0, p);
      ctx.lineTo(view, p);
    }
    ctx.strokeStyle = `rgba(0, 240, 255, ${minor})`;
    ctx.stroke();

    ctx.beginPath();
    for (let i = 5; i < GRID; i += 5) {
      const p = Math.round(i * cell) + 0.5;
      ctx.moveTo(p, 0);
      ctx.lineTo(p, view);
      ctx.moveTo(0, p);
      ctx.lineTo(view, p);
    }
    ctx.strokeStyle = `rgba(0, 240, 255, ${minor * 1.9})`;
    ctx.stroke();

    // ambient dust
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const d of this.dust) {
      const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.8 * d.speed * 4 + d.phase));
      ctx.globalAlpha = 0.16 * tw;
      ctx.fillStyle = "#9beaff";
      ctx.beginPath();
      ctx.arc(d.nx * view + Math.sin(t * d.speed + d.phase) * 6, d.ny * view, d.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    // arena frame
    const wallHot = this.opts.mode === "classic";
    const frameColor = wallHot ? "#00f0ff" : "#39ff14";
    ctx.save();
    ctx.shadowBlur = 18 + pulse * 26;
    ctx.shadowColor = frameColor;
    ctx.strokeStyle = wallHot ? "rgba(0,240,255,0.85)" : "rgba(57,255,20,0.7)";
    ctx.lineWidth = 2;
    ctx.strokeRect(1.5, 1.5, view - 3, view - 3);
    ctx.restore();

    // hazard chevrons on deadly walls (classic mode)
    if (wallHot) {
      ctx.save();
      ctx.globalAlpha = 0.55 + 0.25 * Math.sin(t * 2.2);
      ctx.fillStyle = "rgba(0,240,255,0.5)";
      const chev = 7;
      for (let x = cell * 0.6; x < view; x += cell * 2.2) {
        ctx.beginPath();
        ctx.moveTo(x, 4); ctx.lineTo(x + chev, 4); ctx.lineTo(x + chev / 2, 10); ctx.closePath(); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x, view - 4); ctx.lineTo(x + chev, view - 4); ctx.lineTo(x + chev / 2, view - 10); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }

    // corner brackets
    const bracket = cell * 1.15;
    const off = 5;
    ctx.save();
    ctx.strokeStyle = "#00f0ff";
    ctx.shadowBlur = 12;
    ctx.shadowColor = "#00f0ff";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    const corners: [number, number, number, number][] = [
      [off, off, 1, 1],
      [view - off, off, -1, 1],
      [off, view - off, 1, -1],
      [view - off, view - off, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + bracket * dx, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + bracket * dy);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderObstacles(ctx: CanvasRenderingContext2D, t: number, cell: number) {
    for (const o of this.obstacles) {
      const x = o.x * cell;
      const y = o.y * cell;
      const pulse = 0.7 + 0.3 * Math.sin(t * 3.1 + (o.x * 7 + o.y * 13) * 0.7);
      const inset = cell * 0.12;
      const w = cell - inset * 2;
      ctx.save();
      ctx.shadowBlur = 12 + pulse * 10;
      ctx.shadowColor = "#ff2bd6";
      // dark core
      ctx.fillStyle = "#26082a";
      ctx.beginPath();
      ctx.roundRect(x + inset, y + inset, w, w, 4);
      ctx.fill();
      // neon frame
      ctx.strokeStyle = `rgba(255, 43, 214, ${0.55 + pulse * 0.45})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(x + inset, y + inset, w, w, 4);
      ctx.stroke();
      // circuit glyph
      ctx.shadowBlur = 0;
      ctx.strokeStyle = `rgba(255, 122, 228, ${0.5 + pulse * 0.5})`;
      ctx.lineWidth = 1.2;
      const cx = x + cell / 2;
      const cy = y + cell / 2;
      const s = cell * 0.18;
      ctx.beginPath();
      ctx.moveTo(cx - s, cy); ctx.lineTo(cx + s, cy);
      ctx.moveTo(cx, cy - s); ctx.lineTo(cx, cy + s);
      ctx.stroke();
      ctx.fillStyle = `rgba(255, 179, 236, ${0.6 + pulse * 0.4})`;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(1.4, cell * 0.045), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private renderFoods(ctx: CanvasRenderingContext2D, t: number, cell: number) {
    for (const f of this.foods) {
      const cx = (f.x + 0.5) * cell;
      const cy = (f.y + 0.5) * cell;
      if (f.kind === "normal") {
        const pulse = 1 + 0.12 * Math.sin(t * 4.6 + f.x);
        const r = cell * 0.3 * pulse;
        ctx.save();
        ctx.shadowBlur = 22 + 8 * Math.sin(t * 4.6);
        ctx.shadowColor = "#ff2bd6";
        const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.15, cx, cy, r);
        g.addColorStop(0, "#ffd7f7");
        g.addColorStop(0.35, "#ff5df2");
        g.addColorStop(1, "#c00e9e");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        // orbiting spark
        const ang = t * 2.6 + f.y;
        ctx.fillStyle = "#ffffff";
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(ang) * cell * 0.44, cy + Math.sin(ang) * cell * 0.44, cell * 0.05, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        // golden star
        const pulse = 1 + 0.16 * Math.sin(t * 5.2);
        const rOuter = cell * 0.34 * pulse;
        const blink = f.ttl < 2 ? (Math.sin(t * 14) > 0 ? 1 : 0.25) : 1;
        ctx.save();
        ctx.globalAlpha = blink;
        ctx.translate(cx, cy);
        ctx.rotate(Math.sin(t * 1.4) * 0.35);
        ctx.shadowBlur = 26;
        ctx.shadowColor = "#ffc400";
        ctx.fillStyle = "#ffc400";
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
          const aInner = a + Math.PI / 5;
          const rInner = rOuter * 0.45;
          ctx.lineTo(Math.cos(a) * rOuter, Math.sin(a) * rOuter);
          ctx.lineTo(Math.cos(aInner) * rInner, Math.sin(aInner) * rInner);
        }
        ctx.closePath();
        const g = ctx.createRadialGradient(0, -rOuter * 0.3, rOuter * 0.1, 0, 0, rOuter);
        g.addColorStop(0, "#fffbe0");
        g.addColorStop(0.5, "#ffd23e");
        g.addColorStop(1, "#e08900");
        ctx.fillStyle = g;
        ctx.fill();
        ctx.restore();
      }
    }
  }

  private renderPowerUp(ctx: CanvasRenderingContext2D, t: number, cell: number) {
    const p = this.power;
    if (!p) return;
    const color = POWER_COLORS[p.kind];
    const bob = Math.sin(t * 2.8 + p.x) * cell * 0.07;
    const cx = (p.x + 0.5) * cell;
    const cy = (p.y + 0.5) * cell + bob;
    const blink = p.ttl < 2 ? (Math.sin(t * 13) > 0 ? 1 : 0.3) : 1;
    const R = cell * 0.36;

    ctx.save();
    ctx.globalAlpha = blink;
    // glowing core chip
    ctx.shadowBlur = 20;
    ctx.shadowColor = color;
    ctx.fillStyle = "rgba(6, 12, 26, 0.92)";
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();
    // rotating dashed ring
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t * 1.7);
    ctx.setLineDash([cell * 0.16, cell * 0.14]);
    ctx.globalAlpha = blink * 0.85;
    ctx.beginPath();
    ctx.arc(0, 0, R + cell * 0.09, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.setLineDash([]);

    // glyph
    ctx.shadowBlur = 8;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(1.4, cell * 0.045);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const s = cell * 0.17;
    if (p.kind === "shield") {
      // hexagon + check
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
        const px = cx + Math.cos(a) * s;
        const py = cy + Math.sin(a) * s;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.42, cy + s * 0.02);
      ctx.lineTo(cx - s * 0.08, cy + s * 0.38);
      ctx.lineTo(cx + s * 0.48, cy - s * 0.34);
      ctx.stroke();
    } else if (p.kind === "slowmo") {
      ctx.beginPath();
      ctx.arc(cx, cy, s, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy - s * 0.62);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + s * 0.48, cy + s * 0.28);
      ctx.stroke();
    } else if (p.kind === "double") {
      ctx.font = `800 ${Math.floor(cell * 0.34)}px Orbitron, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("2X", cx, cy + cell * 0.015);
    } else {
      // ghost wisp — three rising arcs
      ctx.beginPath();
      ctx.arc(cx, cy + s * 0.18, s * 0.72, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy + s * 0.02, s * 0.45, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.4, cy + s * 0.55);
      ctx.quadraticCurveTo(cx, cy + s * 0.28, cx + s * 0.4, cy + s * 0.55);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderSnake(ctx: CanvasRenderingContext2D, t: number, cell: number) {
    const interval = this.currentInterval();
    const alpha = this.status === "playing" || this.status === "dying"
      ? clamp(this.acc / interval, 0, 1)
      : 1;

    const len = this.snake.length;
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i < len; i++) {
      const cur = this.snake[i];
      const prev = this.prevSnake[Math.min(i, this.prevSnake.length - 1)] ?? cur;
      let ix = lerp(prev.x, cur.x, alpha);
      let iy = lerp(prev.y, cur.y, alpha);
      if (Math.abs(cur.x - prev.x) > GRID / 2) ix = cur.x;
      if (Math.abs(cur.y - prev.y) > GRID / 2) iy = cur.y;
      pts.push({ x: (ix + 0.5) * cell, y: (iy + 0.5) * cell });
    }

    const phasing = this.ghostT > 0;
    const goldenBody = this.doubleT > 0;
    const headColor = goldenBody ? "#ffd97a" : "#f4ffe9";
    const glowColor = goldenBody ? "rgba(255,196,0,0.85)" : "rgba(57,255,20,0.8)";
    const midColor = goldenBody ? "#ffc400" : "#39ff14";
    const tailColor = goldenBody ? "#7a4a00" : "#0b6b4f";

    ctx.save();
    if (phasing) ctx.globalAlpha = 0.55;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const headW = cell * 0.72;
    const tailW = cell * 0.16;

    // pass 1 — outer glow
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.shadowBlur = 17;
    ctx.shadowColor = goldenBody ? "#ffc400" : "#39ff14";
    for (let i = len - 1; i > 0; i--) {
      const f = i / (len - 1 || 1);
      ctx.strokeStyle = glowColor;
      ctx.globalAlpha = (phasing ? 0.5 : 0.85) * (1 - f * 0.55);
      ctx.lineWidth = lerp(headW, tailW, f) * 1.12;
      ctx.beginPath();
      ctx.moveTo(pts[i].x, pts[i].y);
      ctx.lineTo(pts[i - 1].x, pts[i - 1].y);
      ctx.stroke();
    }
    ctx.restore();

    // pass 2 — body gradient per segment
    for (let i = len - 1; i > 0; i--) {
      const f = i / (len - 1 || 1);
      const c = this.mixColor(midColor, tailColor, Math.pow(f, 1.15));
      ctx.strokeStyle = c;
      ctx.globalAlpha = phasing ? 0.75 : 1;
      ctx.lineWidth = lerp(headW, tailW, f);
      ctx.beginPath();
      ctx.moveTo(pts[i].x, pts[i].y);
      ctx.lineTo(pts[i - 1].x, pts[i - 1].y);
      ctx.stroke();
      // dorsal ridge highlight
      ctx.strokeStyle = "rgba(235,255,240,0.32)";
      ctx.lineWidth = lerp(headW, tailW, f) * 0.3;
      ctx.beginPath();
      ctx.moveTo(pts[i].x, pts[i].y - lerp(headW, tailW, f) * 0.14);
      ctx.lineTo(pts[i - 1].x, pts[i - 1].y - lerp(headW, tailW, f) * 0.14);
      ctx.stroke();
    }

    // defensive restore of alpha
    ctx.globalAlpha = phasing ? 0.6 : 1;

    // head — smoothly rotate toward travel direction
    const targetAngle = Math.atan2(this.dir.y, this.dir.x);
    let delta = targetAngle - this.headAngle;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    this.headAngle += delta * 0.28;

    const head = pts[0];
    ctx.save();
    ctx.translate(head.x, head.y);
    ctx.rotate(this.headAngle);
    const hs = cell * 0.62;

    ctx.shadowBlur = 20;
    ctx.shadowColor = goldenBody ? "#ffd97a" : "#7dffb0";
    const headGrad = ctx.createLinearGradient(-hs, 0, hs, 0);
    headGrad.addColorStop(0, goldenBody ? "#c98a00" : "#0e7a52");
    headGrad.addColorStop(0.55, midColor);
    headGrad.addColorStop(1, headColor);
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.moveTo(hs * 0.95, 0);
    ctx.lineTo(hs * 0.38, hs * 0.6);
    ctx.lineTo(-hs * 0.52, hs * 0.52);
    ctx.lineTo(-hs * 0.72, 0);
    ctx.lineTo(-hs * 0.52, -hs * 0.52);
    ctx.lineTo(hs * 0.38, -hs * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.restore();

    // eyes — glowing cyan visors
    const eyeForward = Math.cos(this.headAngle);
    const eyeSide = Math.sin(this.headAngle);
    const perpX = -eyeSide;
    const perpY = eyeForward;
    const eyeBaseX = head.x + eyeForward * cell * 0.16;
    const eyeBaseY = head.y + eyeSide * cell * 0.16;
    for (const side of [1, -1]) {
      const ex = eyeBaseX + perpX * cell * 0.185 * side;
      const ey = eyeBaseY + perpY * cell * 0.185 * side;
      ctx.save();
      ctx.shadowBlur = 10;
      ctx.shadowColor = "#00f0ff";
      ctx.fillStyle = "#aef7ff";
      ctx.beginPath();
      ctx.arc(ex, ey, cell * 0.068, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#062a33";
      ctx.beginPath();
      ctx.ellipse(ex + eyeForward * cell * 0.015, ey + eyeSide * cell * 0.015, cell * 0.022, cell * 0.045, this.headAngle, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // tongue flick right after eating
    if (this.tongueT > 0) {
      const flick = Math.abs(Math.sin(t * 26)) * (this.tongueT / 0.38);
      const tx = head.x + eyeForward * cell * (0.58 + flick * 0.18);
      const ty = head.y + eyeSide * cell * (0.58 + flick * 0.18);
      ctx.save();
      ctx.strokeStyle = "#ff4d6d";
      ctx.lineWidth = Math.max(1.2, cell * 0.032);
      ctx.shadowBlur = 6;
      ctx.shadowColor = "#ff4d6d";
      ctx.beginPath();
      ctx.moveTo(head.x + eyeForward * cell * 0.5, head.y + eyeSide * cell * 0.5);
      ctx.lineTo(tx, ty);
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + Math.cos(this.headAngle - 0.35) * cell * 0.1 * flick, ty + Math.sin(this.headAngle - 0.35) * cell * 0.1 * flick);
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + Math.cos(this.headAngle + 0.35) * cell * 0.1 * flick, ty + Math.sin(this.headAngle + 0.35) * cell * 0.1 * flick);
      ctx.stroke();
      ctx.restore();
    }

    // shield aura around the head
    if (this.shield) {
      ctx.save();
      ctx.translate(head.x, head.y);
      ctx.rotate(t * 1.3);
      ctx.globalAlpha = 0.75 + 0.25 * Math.sin(t * 4);
      ctx.strokeStyle = "#00f0ff";
      ctx.shadowBlur = 16;
      ctx.shadowColor = "#00f0ff";
      ctx.lineWidth = 2;
      const R = cell * 0.62;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const px = Math.cos(a) * R;
        const py = Math.sin(a) * R;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  private mixColor(a: string, b: string, t: number): string {
    const pa = this.hexToRgb(a);
    const pb = this.hexToRgb(b);
    const r = Math.round(lerp(pa.r, pb.r, t));
    const g = Math.round(lerp(pa.g, pb.g, t));
    const bl = Math.round(lerp(pa.b, pb.b, t));
    return `rgb(${r},${g},${bl})`;
  }

  private hexToRgb(hex: string) {
    const h = hex.replace("#", "");
    const v = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    const n = parseInt(v, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  private renderParticles(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const p of this.particles) {
      const a = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.shadowBlur = 8;
      ctx.shadowColor = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.5 + a * 0.7), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  private renderRings(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const r of this.rings) {
      const a = clamp(r.life / r.maxLife, 0, 1);
      ctx.globalAlpha = a * 0.9;
      ctx.strokeStyle = r.color;
      ctx.shadowBlur = 14;
      ctx.shadowColor = r.color;
      ctx.lineWidth = r.width * a + 0.6;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  private renderTexts(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const tx of this.texts) {
      const lifeFrac = clamp(tx.life / tx.maxLife, 0, 1);
      const pop = tx.life > tx.maxLife - 0.12 ? easeOutCubic((tx.maxLife - tx.life) / 0.12) : 1;
      ctx.globalAlpha = lifeFrac;
      ctx.font = `800 ${Math.floor(tx.size * (0.75 + pop * 0.35))}px Orbitron, sans-serif`;
      ctx.shadowBlur = 12;
      ctx.shadowColor = tx.color;
      ctx.fillStyle = tx.color;
      ctx.fillText(tx.text, tx.x, tx.y);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  private renderCountdown(ctx: CanvasRenderingContext2D, view: number, cell: number) {
    const labels = ["3", "2", "1", "GO"];
    const idx = clamp(Math.floor((1.7 - this.countdownT) / 0.425), 0, 3);
    const label = labels[idx];
    const local = ((1.7 - this.countdownT) % 0.425) / 0.425; // 0 → 1 within the step
    const pop = 1 + 0.85 * Math.pow(1 - local, 2.4);
    const isGo = label === "GO";

    ctx.save();
    ctx.fillStyle = "rgba(3, 6, 14, 0.35)";
    ctx.fillRect(0, 0, view, view);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `900 ${Math.floor(cell * 3.1 * pop)}px Orbitron, sans-serif`;
    ctx.shadowBlur = 34;
    ctx.shadowColor = isGo ? "#39ff14" : "#00f0ff";
    const g = ctx.createLinearGradient(0, view / 2 - cell * 1.6, 0, view / 2 + cell * 1.6);
    if (isGo) {
      g.addColorStop(0, "#eaffea");
      g.addColorStop(0.5, "#39ff14");
      g.addColorStop(1, "#0a8a3a");
    } else {
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.5, "#00f0ff");
      g.addColorStop(1, "#0a4a6a");
    }
    ctx.fillStyle = g;
    ctx.fillText(label, view / 2, view / 2 - cell * 0.25);

    ctx.shadowBlur = 0;
    ctx.font = `600 ${Math.floor(cell * 0.32)}px Rajdhani, sans-serif`;
    ctx.fillStyle = "rgba(190, 240, 255, 0.85)";
    const modeLabel = this.opts.mode === "classic" ? "CLASSIC // DEADLY WALLS" : this.opts.mode === "endless" ? "ENDLESS // PHASE BOUNDARY" : "TIME RUSH // 60 SECONDS";
    ctx.fillText(modeLabel, view / 2, view / 2 + cell * 1.9);
    ctx.restore();
  }
}
