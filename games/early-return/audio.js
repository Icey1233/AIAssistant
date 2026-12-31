"use strict";

const ambience = (() => {
  let context, volume, rain, noise;
  let muted = false;
  let place = "room";
  let nextStep = 0;
  let nextBeat = 0;
  let nextStorm = 0;

  function rainLevel() {
    if (!context) return;
    rain.gain.setTargetAtTime(place === "yard" ? .105 : .034, context.currentTime, .2);
  }

  function levels() {
    if (context) volume.gain.setTargetAtTime(muted || document.hidden ? 0 : .65, context.currentTime, .03);
  }

  // All sounds are synthesized locally after a player gesture.
  function start() {
    if (!window.AudioContext) return;
    if (!context) {
      context = new AudioContext();
      volume = context.createGain();
      volume.connect(context.destination);
      levels();
      noise = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      const loop = context.createBufferSource();
      loop.buffer = noise;
      loop.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 2900;
      rain = context.createGain();
      rain.gain.value = 0;
      loop.connect(filter).connect(rain).connect(volume);
      loop.start();
      rainLevel();
      for (const freq of [55, 55.23, 82.41, 110.3]) {
        const drone = context.createOscillator();
        const amp = context.createGain();
        drone.frequency.value = freq;
        amp.gain.value = .024;
        drone.connect(amp).connect(volume);
        drone.start();
      }
    }
    if (context.state === "suspended") context.resume();
  }

  function note(freq, end, duration, gain, delay = 0, type = "sine") {
    if (!context || muted) return;
    const time = context.currentTime + delay;
    const amp = context.createGain();
    const source = context.createOscillator();
    source.type = type;
    source.frequency.setValueAtTime(freq, time);
    source.frequency.exponentialRampToValueAtTime(end, time + duration);
    amp.gain.setValueAtTime(.0001, time);
    amp.gain.exponentialRampToValueAtTime(gain, time + Math.min(.018, duration / 5));
    amp.gain.exponentialRampToValueAtTime(.0001, time + duration);
    source.connect(amp).connect(volume);
    source.start(time);
    source.stop(time + duration);
  }

  function rustle(hz, duration, gain, delay = 0) {
    if (!context || muted) return;
    const time = context.currentTime + delay;
    const src = context.createBufferSource();
    src.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = hz;
    const amp = context.createGain();
    amp.gain.setValueAtTime(gain, time);
    amp.gain.exponentialRampToValueAtTime(.0001, time + duration);
    src.connect(filter).connect(amp).connect(volume);
    src.start(time, Math.random() * .3);
    src.stop(time + duration);
  }

  function tick(moving, sprint, threat) {
    if (!context || muted) return;
    const t = context.currentTime;
    if (moving && t >= nextStep) {
      const pitch = place === "room" ? 179 : 120;
      note(pitch, 50, .16, .105);
      rustle(place === "yard" ? 2600 : 860, .13, .072);
      nextStep = t + (sprint ? .21 : .33);
    }
    if (threat && t >= nextBeat) {
      note(102, 43, .24, .19);
      note(85, 39, .22, .14, .16);
      nextBeat = t + .72;
    }
    if (t >= nextStorm) {
      rustle(219, 2.6, .37);
      note(66, 29, 2.55, .081);
      nextStorm = t + 13 + Math.random() * 17;
    }
  }

  return {
    start, levels, tick,
    toggle() { muted = !muted; start(); levels(); return muted; },
    enter(scene) {
      place = scene;
      rainLevel();
      note(147, 54, .45, .16);
      rustle(400, .29, .22);
    },
    handle(action) {
      const [pitch, end, duration, gain, dust] = {
        lift: [240, 150, .095, .045, 1740],
        drop: [166, 67, .12, .11, 1240],
        heavy: [112, 38, .24, .18, 670],
        lid: [308, 81, .19, .07, 2570],
        switch: [601, 177, .06, .083, 3100],
        drink: [160, 240, .24, .063, 540],
        sweep: [83, 67, .32, .027, 1600]
      }[action];
      note(pitch, end, duration, gain, 0, "triangle");
      rustle(dust, duration, .07);
    },
    pickup() {
      note(617, 640, .18, .073);
      note(826, 845, .32, .05, .085);
    },
    search() { rustle(2250, .4, .12); rustle(1350, .4, .09, .17); },
    scream() {
      for (const freq of [97, 125, 196, 367]) note(freq, 39, 1.55, .044, 0, "sawtooth");
      rustle(1408, 1.13, .22);
    },
    knock() {
      for (const delay of [0, .34, 1.03]) {
        note(354, 89, .28, .19, delay, "triangle");
        rustle(650, .18, .32, delay);
      }
    },
    sleep() {
      [262, 311, 392, 523].forEach((pitch, i) => note(pitch, pitch, 1.2, .069, i * .19));
    }
  };
})();
