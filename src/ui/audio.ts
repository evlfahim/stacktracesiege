/**
 * WebAudio click track (no asset downloads).
 *
 * A tiny synthesized blip for keystrokes, kills, breaches and bursts.
 * Mute-able; starts muted until the first user gesture (autoplay policy).
 */

export interface AudioHandle {
  /** Plays a short blip. */
  blip(kind: 'key' | 'kill' | 'breach' | 'burst' | 'error'): void;
  /** Toggles mute. Returns the new muted state. */
  toggleMute(): boolean;
  /** Sets mute state. */
  setMuted(muted: boolean): void;
  /** True when muted. */
  isMuted(): boolean;
  /** Tears down the AudioContext. */
  destroy(): void;
}

export function createAudio(): AudioHandle {
  let ctx: AudioContext | null = null;
  let muted = false;

  function ensure(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!ctx) ctx = new Ctor();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  }

  function blip(kind: 'key' | 'kill' | 'breach' | 'burst' | 'error'): void {
    if (muted) return;
    const ac = ensure();
    if (!ac) return;
    const freqs: Record<string, [number, number]> = {
      key: [660, 0.03],
      kill: [880, 0.09],
      breach: [140, 0.18],
      burst: [1320, 0.12],
      error: [220, 0.05],
    };
    const [freq, dur] = freqs[kind];
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = kind === 'breach' ? 'sawtooth' : 'square';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.08, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
    osc.connect(gain).connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + dur);
  }

  return {
    blip,
    toggleMute: () => {
      muted = !muted;
      return muted;
    },
    setMuted: (m) => {
      muted = m;
    },
    isMuted: () => muted,
    destroy: () => {
      if (ctx) void ctx.close();
      ctx = null;
    },
  };
}
