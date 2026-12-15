// Short, soft sounds made here with Web Audio: no recordings, nothing from the game.
// Off until the person turns them on (pks_sound). Plain script: window.Sound.
(function (root) {
  "use strict";
  const KEY = "pks_sound";
  let ctx = null;
  const read = () => { try { return root.localStorage.getItem(KEY) === "on"; } catch (e) { return false; } };
  let on = read();

  // Each note: [frequency, start (s), length (s), loudness]
  const NOTES = {
    tab:  [[660, 0, 0.07, 0.05]],                                                  // a light tick
    save: [[587, 0, 0.12, 0.09], [880, 0.09, 0.2, 0.08]],                          // up a fifth
    done: [[523, 0, 0.14, 0.08], [659, 0.11, 0.14, 0.08], [784, 0.22, 0.3, 0.08]], // a little chord
    moon: [[988, 0, 0.6, 0.06], [1319, 0.18, 0.7, 0.05], [1568, 0.36, 0.9, 0.04]], // bells
  };

  function play(name) {
    if (!on || !NOTES[name]) return;
    try {
      ctx = ctx || new (root.AudioContext || root.webkitAudioContext)();
      if (ctx.state === "suspended") ctx.resume();
      const t0 = ctx.currentTime + 0.01;
      for (const [freq, start, len, loud] of NOTES[name]) {
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = name === "tab" ? "triangle" : "sine";
        osc.frequency.value = freq;
        // Soft start and a gentle fade, so nothing clicks
        gain.gain.setValueAtTime(0.0001, t0 + start);
        gain.gain.exponentialRampToValueAtTime(loud, t0 + start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + start + len);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0 + start);
        osc.stop(t0 + start + len + 0.05);
      }
    } catch (e) { /* no sound here: nothing to do */ }
  }
  function setOn(value) {
    on = !!value;
    try { root.localStorage.setItem(KEY, on ? "on" : "off"); } catch (e) { /* private window */ }
    if (on) play("save");
  }

  root.Sound = { play, setOn, isOn: () => on, NOTES };
})(typeof self !== "undefined" ? self : globalThis);
