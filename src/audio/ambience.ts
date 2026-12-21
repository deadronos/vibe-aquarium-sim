/**
 * Procedural room-and-tank soundscape: the low hum of a filter, a soft water trickle, gentle rain,
 * a subtle lamp switch click, a quieter night mix, and the odd bubble. Generated with WebAudio,
 * so nothing is downloaded.
 */
const DAY_MASTER_GAIN = 0.5;
const DAY_TRICKLE_GAIN = 0.12;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export class Ambience {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private trickleGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private rainEnabled = false;
  private nightFactor = 0;
  private lampOn: boolean | null = null;
  private playing = false;
  private bubbleTimer: number | null = null;
  private suspendTimer: number | null = null;

  start() {
    if (!this.context) this.build();
    const { context, master } = this;
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    this.playing = true;
    void context!.resume();
    master!.gain.cancelScheduledValues(context!.currentTime);
    master!.gain.setTargetAtTime(this.targetMasterGain(), context!.currentTime, 0.8);
    this.applyNightMix(0.8);
    if (this.rainEnabled) this.applyRain(true);
    this.scheduleBubble();
  }

  setRain(enabled: boolean) {
    this.rainEnabled = enabled;
    if (this.context && this.master) this.applyRain(enabled);
  }

  /** Adjusts the mix smoothly for night quietness (0 = daytime, 1 = deep night). */
  setNightFactor(factor: number) {
    const next = clamp01(factor);
    if (Math.abs(next - this.nightFactor) < 0.005) return;
    this.nightFactor = next;
    if (this.playing && this.context && this.master) {
      this.applyNightMix(1.2);
    }
  }

  /** Plays a soft mechanical switch click when the floor lamp flips on or off. */
  setLampOn(on: boolean) {
    const previous = this.lampOn;
    this.lampOn = on;
    if (previous === null || previous === on) return;
    if (this.playing && this.context && this.master) {
      this.playLampClick(on);
    }
  }

  stop() {
    if (!this.context || !this.master) return;
    this.playing = false;
    this.master.gain.setTargetAtTime(0, this.context.currentTime, 0.4);
    if (this.bubbleTimer !== null) window.clearTimeout(this.bubbleTimer);
    this.bubbleTimer = null;
    if (this.suspendTimer !== null) window.clearTimeout(this.suspendTimer);
    this.suspendTimer = window.setTimeout(() => {
      this.suspendTimer = null;
      void this.context?.suspend();
    }, 400);
  }

  private targetMasterGain() {
    return DAY_MASTER_GAIN * (1 - this.nightFactor * 0.44);
  }

  private targetTrickleGain() {
    return DAY_TRICKLE_GAIN * (1 - this.nightFactor * 0.52);
  }

  private applyNightMix(timeConstant: number) {
    const { context, master, trickleGain } = this;
    if (!context || !master) return;
    master.gain.setTargetAtTime(this.targetMasterGain(), context.currentTime, timeConstant);
    if (trickleGain) {
      trickleGain.gain.setTargetAtTime(this.targetTrickleGain(), context.currentTime, timeConstant);
    }
  }

  private build() {
    const context = new AudioContext();
    const master = context.createGain();
    master.gain.value = 0;
    master.connect(context.destination);

    const seconds = 4;
    const buffer = context.createBuffer(1, context.sampleRate * seconds, context.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      // Brown noise: integrated white noise.
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3.5;
    }

    const hum = context.createBufferSource();
    hum.buffer = buffer;
    hum.loop = true;
    const humFilter = context.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 320;
    const humGain = context.createGain();
    humGain.gain.value = 0.35;
    hum.connect(humFilter).connect(humGain).connect(master);
    hum.start();

    const trickle = context.createBufferSource();
    trickle.buffer = buffer;
    trickle.loop = true;
    trickle.playbackRate.value = 3.1;
    const trickleFilter = context.createBiquadFilter();
    trickleFilter.type = 'bandpass';
    trickleFilter.frequency.value = 1400;
    trickleFilter.Q.value = 0.8;
    const trickleGain = context.createGain();
    trickleGain.gain.value = DAY_TRICKLE_GAIN;
    const wobble = context.createOscillator();
    wobble.frequency.value = 0.21;
    const wobbleDepth = context.createGain();
    wobbleDepth.gain.value = 0.05;
    wobble.connect(wobbleDepth).connect(trickleGain.gain);
    wobble.start();
    trickle.connect(trickleFilter).connect(trickleGain).connect(master);
    trickle.start();

    this.context = context;
    this.master = master;
    this.trickleGain = trickleGain;
  }

  private applyRain(enabled: boolean) {
    const { context, master } = this;
    if (!context || !master) return;
    if (enabled && !this.rainGain) {
      const seconds = 3;
      const buffer = context.createBuffer(1, context.sampleRate * seconds, context.sampleRate);
      const data = buffer.getChannelData(0);
      // Soft pink-ish rain patter noise.
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < data.length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        data[i] = Math.max(-0.95, Math.min(0.95, (b0 + b1 + b2 + white * 0.04) * 1.4));
      }
      const rain = context.createBufferSource();
      rain.buffer = buffer;
      rain.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 950;
      filter.Q.value = 0.55;
      const gain = context.createGain();
      gain.gain.value = 0;
      rain.connect(filter).connect(gain).connect(master);
      rain.start();
      this.rainGain = gain;
    }
    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(enabled ? 0.16 : 0, context.currentTime, 0.6);
    }
  }

  private scheduleBubble() {
    if (this.bubbleTimer !== null) return;
    const tick = () => {
      this.bubble();
      const nightScale = 1 + this.nightFactor * 0.85;
      this.bubbleTimer = window.setTimeout(tick, (250 + Math.random() * 1600) * nightScale);
    };
    this.bubbleTimer = window.setTimeout(tick, 400);
  }

  private playLampClick(on: boolean) {
    const { context, master } = this;
    if (!context || !master) return;
    const now = context.currentTime;
    // Short filtered tick for the tactile switch click.
    const length = Math.max(1, Math.floor(context.sampleRate * 0.018));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, 2.4);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const tick = context.createBufferSource();
    tick.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = on ? 2400 : 1700;
    filter.Q.value = 1.8;
    const tickGain = context.createGain();
    tickGain.gain.setValueAtTime(0.14, now);
    tickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);
    tick.connect(filter).connect(tickGain).connect(master);
    tick.onended = () => {
      tick.disconnect();
      filter.disconnect();
      tickGain.disconnect();
    };
    tick.start(now);
    tick.stop(now + 0.022);

    // Subtle warm body knock.
    const knock = context.createOscillator();
    const knockGain = context.createGain();
    knock.type = 'triangle';
    knock.frequency.setValueAtTime(on ? 520 : 380, now);
    knock.frequency.exponentialRampToValueAtTime(on ? 210 : 150, now + 0.028);
    knockGain.gain.setValueAtTime(0.06, now);
    knockGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
    knock.connect(knockGain).connect(master);
    knock.onended = () => {
      knock.disconnect();
      knockGain.disconnect();
    };
    knock.start(now);
    knock.stop(now + 0.035);
  }

  private bubble() {
    const { context, master } = this;
    if (!context || !master) return;
    const now = context.currentTime;
    const osc = context.createOscillator();
    const gain = context.createGain();
    const base = 500 + Math.random() * 700;
    const nightScale = 1 - this.nightFactor * 0.45;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 2.2, now + 0.06);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime((0.025 + Math.random() * 0.02) * nightScale, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    osc.connect(gain).connect(master);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.1);
  }
}

/** Shared procedural ambience instance controlled by the HUD and daylight driver. */
export const ambience = new Ambience();
