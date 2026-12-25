/**
 * Canvas renderer for StackTraceSiege (thin UI layer — no game logic).
 *
 * Draws the current GameState snapshot: descending enemies carrying
 * stack-trace frames, the baseline, and the HUD (hp/lives/score, focus
 * meter, damage preview, typed progress). Purely presentational — every
 * number comes from the reducer's state snapshot.
 */

import { damagePreview } from '../core/damage';
import type { GameState } from '../core/reducer';
import { formatFrame } from '../core/trace';

export interface RendererOptions {
  /** Canvas element to draw into. */
  canvas: HTMLCanvasElement;
  /** Logical width in CSS pixels (canvas is scaled by devicePixelRatio). */
  width?: number;
  /** Logical height in CSS pixels. */
  height?: number;
  /** When true, animated effects (glow/pulse) are skipped. */
  reducedMotion?: boolean;
}

export interface Renderer {
  /** Draws one frame of the game state. */
  draw(state: GameState): void;
  /** Resizes the canvas backing store to its CSS size × devicePixelRatio. */
  resize(): void;
  /** Destroys the renderer (no-op today; reserved for listeners). */
  destroy(): void;
}

const COLORS = {
  bg: '#0d1117',
  baseline: '#f85149',
  enemy: '#1f6feb',
  enemyTarget: '#d29922',
  enemyBug: '#a371f7',
  text: '#e6edf3',
  dim: '#8b949e',
  good: '#3fb950',
  bad: '#f85149',
  hud: '#161b22',
};

export function createRenderer(options: RendererOptions): Renderer {
  const canvas = options.canvas;
  const width = options.width ?? 960;
  const height = options.height ?? 640;
  const reducedMotion = options.reducedMotion ?? false;
  const ctx = canvas.getContext('2d');

  function resize(): void {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function draw(state: GameState): void {
    if (!ctx) return;
    const hudHeight = 96;
    const playHeight = height - hudHeight;

    // Background
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, width, height);

    // Baseline
    ctx.strokeStyle = COLORS.baseline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, playHeight - 2);
    ctx.lineTo(width, playHeight - 2);
    ctx.stroke();

    // Enemies
    for (const enemy of state.enemies) {
      const ex = enemy.x * (width - 40) + 20;
      const ey = enemy.y * (playHeight - 40) + 10;
      const isTarget = enemy.id === state.targetId;
      const isBug = state.fixPhase && isTarget;
      const boxW = Math.min(360, width - 60);
      const boxH = 34;
      const bx = Math.max(8, Math.min(width - boxW - 8, ex - boxW / 2));
      if (isTarget && state.focus.overclocked && !reducedMotion) {
        ctx.save();
        ctx.shadowColor = COLORS.good;
        ctx.shadowBlur = 12;
      }
      ctx.fillStyle = isTarget ? COLORS.enemyTarget : isBug ? COLORS.enemyBug : COLORS.enemy;
      ctx.globalAlpha = isTarget ? 0.95 : 0.75;
      ctx.beginPath();
      ctx.roundRect(bx, ey, boxW, boxH, 6);
      ctx.fill();
      ctx.globalAlpha = 1;
      if (isTarget && state.focus.overclocked && !reducedMotion) ctx.restore();
      ctx.fillStyle = COLORS.text;
      ctx.font = '12px monospace';
      ctx.textBaseline = 'middle';
      const label = state.fixPhase && isTarget ? state.targetText ?? '' : formatFrame(enemy.frame);
      const clipped = label.length > 52 ? label.slice(0, 51) + '…' : label;
      ctx.fillText(clipped, bx + 8, ey + boxH / 2);
      // hp bar
      const ratio = enemy.maxHp > 0 ? enemy.hp / enemy.maxHp : 0;
      ctx.fillStyle = COLORS.dim;
      ctx.fillRect(bx, ey + boxH + 3, boxW, 4);
      ctx.fillStyle = ratio > 0.5 ? COLORS.good : ratio > 0.25 ? COLORS.enemyTarget : COLORS.bad;
      ctx.fillRect(bx, ey + boxH + 3, boxW * ratio, 4);
    }

    // HUD
    ctx.fillStyle = COLORS.hud;
    ctx.fillRect(0, playHeight, width, hudHeight);
    ctx.strokeStyle = '#30363d';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, playHeight + 0.5);
    ctx.lineTo(width, playHeight + 0.5);
    ctx.stroke();

    ctx.fillStyle = COLORS.text;
    ctx.font = 'bold 14px monospace';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(`HP ${state.hp}/${state.maxHp}`, 16, playHeight + 24);
    ctx.fillText(`Lives ${state.lives}`, 16, playHeight + 46);
    ctx.fillText(`Score ${state.score}`, 16, playHeight + 68);
    ctx.fillText(`Wave ${state.wave}`, 150, playHeight + 24);
    ctx.fillText(`Kills ${state.kills}`, 150, playHeight + 46);
    ctx.fillText(`Breaches ${state.breaches}`, 150, playHeight + 68);

    // Focus meter
    const meterX = 280;
    const meterY = playHeight + 18;
    const meterW = 220;
    const meterH = 14;
    ctx.fillStyle = COLORS.dim;
    ctx.font = '12px monospace';
    ctx.fillText('Focus', meterX, meterY - 4);
    ctx.fillStyle = '#21262d';
    ctx.fillRect(meterX, meterY, meterW, meterH);
    const chargeRatio = state.focus.threshold > 0 ? state.focus.charge / state.focus.threshold : 0;
    ctx.fillStyle = state.focus.overclocked ? COLORS.good : COLORS.enemyTarget;
    ctx.fillRect(meterX, meterY, meterW * Math.min(1, chargeRatio), meterH);
    ctx.strokeStyle = '#30363d';
    ctx.strokeRect(meterX, meterY, meterW, meterH);
    ctx.fillStyle = state.focus.overclocked ? COLORS.good : COLORS.dim;
    ctx.fillText(
      state.focus.overclocked ? `OVERCLOCK ${state.focus.overclockRemaining.toFixed(1)}s` : `${Math.floor(state.focus.charge)}/${state.focus.threshold}`,
      meterX,
      meterY + meterH + 16,
    );

    // Damage preview + typed progress
    const target = state.enemies.find((e) => e.id === state.targetId);
    const previewX = 540;
    ctx.fillStyle = COLORS.text;
    ctx.font = 'bold 13px monospace';
    if (target) {
      const preview = damagePreview(target.frame, Math.max(1, state.charsTyped), state.errors);
      ctx.fillText(`Damage preview: ${preview.toFixed(1)}`, previewX, playHeight + 24);
      ctx.font = '12px monospace';
      ctx.fillStyle = COLORS.dim;
      ctx.fillText(`Typed: ${state.typed.length}/${(state.targetText ?? '').length}  Errors: ${state.errors}`, previewX, playHeight + 44);
      ctx.fillStyle = COLORS.text;
      const targetText = state.targetText ?? '';
      const shown = targetText.length > 44 ? targetText.slice(0, 43) + '…' : targetText;
      ctx.fillText(`Target: ${shown}`, previewX, playHeight + 66);
      // typed progress bar
      const barW = width - previewX - 24;
      ctx.fillStyle = '#21262d';
      ctx.fillRect(previewX, playHeight + 74, barW, 8);
      const typedRatio = targetText.length > 0 ? Math.min(1, state.typed.length / targetText.length) : 0;
      ctx.fillStyle = COLORS.good;
      ctx.fillRect(previewX, playHeight + 74, barW * typedRatio, 8);
    } else {
      ctx.fillText('No target', previewX, playHeight + 24);
    }

    // Status overlay
    if (state.status !== 'playing') {
      ctx.fillStyle = 'rgba(13, 17, 23, 0.72)';
      ctx.fillRect(0, 0, width, playHeight);
      ctx.fillStyle = COLORS.text;
      ctx.font = 'bold 28px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(state.status === 'paused' ? 'PAUSED' : 'GAME OVER', width / 2, playHeight / 2);
      ctx.textAlign = 'left';
    }
  }

  resize();
  return { draw, resize, destroy: () => undefined };
}
