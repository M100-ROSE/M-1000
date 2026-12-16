/* LITO — som sintetizado do drone (WebAudio, sem arquivos externos) */
(function () {
  'use strict';

  class Synth {
    constructor() {
      this.ctx = null;
      this.started = false;
      this.enabled = true;
    }

    ensure() {
      if (this.started) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 820;
        filter.Q.value = 1.6;

        this.o1 = this.ctx.createOscillator();
        this.o1.type = 'sawtooth';
        this.o1.frequency.value = 62;

        this.o2 = this.ctx.createOscillator();
        this.o2.type = 'triangle';
        this.o2.frequency.value = 126;
        const g2 = this.ctx.createGain();
        g2.gain.value = 0.32;

        this.o1.connect(filter);
        this.o2.connect(g2);
        g2.connect(filter);
        filter.connect(this.master);
        this.master.connect(this.ctx.destination);
        this.o1.start();
        this.o2.start();
        this.started = true;
      } catch (e) {
        this.ctx = null;
      }
    }

    resume() {
      this.ensure();
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    }

    setEnabled(v) {
      this.enabled = !!v;
    }

    /** throttle 0..1, vy em unidades/s da simulação, airborne booleano */
    update(throttle, vy, airborne) {
      if (!this.started || !this.ctx) return;
      const t = this.ctx.currentTime;
      let target = 0;
      if (this.enabled) {
        const base = airborne ? 0.055 + throttle * 0.075 : 0.01 + throttle * 0.05;
        target = base;
      }
      this.master.gain.setTargetAtTime(target, t, 0.12);
      const base = 56 + throttle * 88 + Math.max(0, vy) * 0.35;
      this.o1.frequency.setTargetAtTime(base, t, 0.08);
      this.o2.frequency.setTargetAtTime(base * 2.03, t, 0.08);
    }
  }

  window.LitoAudio = { Synth };
})();
