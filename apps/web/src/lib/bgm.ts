// Retro synthwave lobby BGM (pauses automatically while Nostalgist game audio is running so game OST plays cleanly!)
class RetroLobbyBgm {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private timer: number | null = null;
  private step = 0;
  private enabled = true;
  private inGame = false;
  private unlocked = false;

  private readonly melody = [
    72, null, 76, null, 79, null, 84, null, 83, null, 79, null, 76, null, null, null,
    74, null, 77, null, 81, null, 86, null, 84, null, 81, null, 79, null, null, null,
  ];
  private readonly bass = [
    48, null, 48, null, 48, null, 48, null, 45, null, 45, null, 45, null, 45, null,
    41, null, 41, null, 41, null, 41, null, 43, null, 43, null, 43, null, 47, null,
  ];

  constructor() {
    if (typeof window !== 'undefined') {
      this.enabled = localStorage.getItem('nra_bgm') !== '0';
      const unlock = () => {
        this.unlocked = true;
        this.sync();
      };
      window.addEventListener('pointerdown', unlock, { passive: true, once: true });
      document.addEventListener('visibilitychange', () => this.sync());
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(val: boolean): void {
    this.enabled = val;
    if (typeof window !== 'undefined') localStorage.setItem('nra_bgm', val ? '1' : '0');
    this.unlocked = true;
    this.sync();
  }

  public setInGame(playingEmulator: boolean): void {
    this.inGame = playingEmulator;
    this.sync();
  }

  private sync(): void {
    const shouldPlay = this.enabled && !this.inGame && this.unlocked && typeof document !== 'undefined' && !document.hidden;
    if (!shouldPlay) {
      if (this.timer !== null) {
        window.clearInterval(this.timer);
        this.timer = null;
      }
      return;
    }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!this.ctx) {
      this.ctx = new Ctx();
      this.gain = this.ctx.createGain();
      this.gain.gain.value = 0.28;
      this.gain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => undefined);
    if (this.timer === null) {
      this.timer = window.setInterval(() => this.tick(), 145);
    }
  }

  private tick(): void {
    if (!this.ctx || !this.gain) return;
    const now = this.ctx.currentTime;
    const m = this.melody[this.step % this.melody.length];
    const b = this.bass[this.step % this.bass.length];
    if (m) this.playNote(440 * Math.pow(2, (m - 69) / 12), now, 0.24, 'triangle', 0.14);
    if (b) this.playNote(440 * Math.pow(2, (b - 69) / 12), now, 0.28, 'sine', 0.16);
    this.step = (this.step + 1) % 32;
  }

  private playNote(freq: number, t: number, dur: number, type: OscillatorType, vol: number): void {
    if (!this.ctx || !this.gain) return;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(vol, t + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    osc.connect(env);
    env.connect(this.gain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }
}

export const lobbyBgm = new RetroLobbyBgm();
