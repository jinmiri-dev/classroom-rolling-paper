// 효과음. 소리 파일 없이 그 자리에서 만들어 낸다(잡음과 단순한 파형).
// 브라우저는 사용자가 한 번 누르기 전에는 소리를 막으므로, 첫 누름에 unlock()을 불러 준다.

const STEP = Math.PI / 9; // 춤 한 박자(초). 캐릭터의 춤 움직임과 같은 빠르기다.

// 춤마다 다른 장단. k: 큰북, s: 작은북, h: 심벌, 숫자: 베이스 음(반음 수)
const BEATS = {
  dance: ['k0', 'h', 's7', 'h', 'k0', 'k', 's5', 'h'],
  dance2: ['k0', 'h4', 'h7', 'h4', 'k5', 'h9', 'h12', 'h9'],
  dance3: ['k0', 's', 'k3', 's', 'k5', 's', 'k3', 's7'],
  dance4: ['k0', 'k7', 's12', 'h', 'k0', 'k7', 's12', 's12'],
};

export function createSound(on = true) {
  let ctx = null, master = null, noise = null;
  let enabled = on;
  let dance = null, danceVol = 0, nextStep = 0, stepAt = 0, timer = 0;

  function unlock() {
    if (!enabled) return;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  const ready = () => enabled && ctx && ctx.state === 'running';

  /** 잡음 한 번. type과 freq로 음색을 고르고, len초 동안 잦아든다. */
  function hiss(t, vol, len, type, freq, q = 1, freqEnd = 0) {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random() * 0.5, len + 0.05);
  }

  /** 음 하나. f0에서 f1로 떨어지며 len초 동안 잦아든다. */
  function tone(t, vol, len, type, f0, f1 = f0) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  function clapAt(t, vol) {
    hiss(t, vol * 0.5, 0.02, 'bandpass', 1300, 0.9);
    hiss(t + 0.012, vol, 0.13, 'bandpass', 1100, 0.8);
  }

  function schedule() {
    if (!ready() || !dance) return;
    if (stepAt < ctx.currentTime - 0.1) stepAt = ctx.currentTime; // 쉬었다 오면 밀린 박자를 몰아 치지 않는다
    while (stepAt < ctx.currentTime + 0.15) {
      const cell = BEATS[dance][nextStep % 8];
      const t = Math.max(stepAt, ctx.currentTime);
      const v = danceVol;
      if (cell[0] === 'k') tone(t, v * 0.9, 0.2, 'sine', 150, 48);
      else if (cell[0] === 's') hiss(t, v * 0.45, 0.12, 'bandpass', 1900, 0.7);
      else hiss(t, v * 0.18, 0.04, 'highpass', 7000);
      if (cell.length > 1) tone(t, v * 0.22, 0.22, 'triangle', 110 * 2 ** (Number(cell.slice(1)) / 12));
      nextStep++;
      stepAt += STEP;
    }
  }

  return {
    unlock,
    get enabled() { return enabled; },
    setEnabled(v) {
      enabled = v;
      if (v) unlock();
      else if (ctx) { ctx.suspend().catch(() => {}); }
    },
    /** 찰칵 */
    shutter() {
      if (!ready()) return;
      const t = ctx.currentTime;
      hiss(t, 0.7, 0.03, 'highpass', 2600);
      hiss(t + 0.075, 0.55, 0.06, 'bandpass', 1700, 1.2);
    },
    /** 박수 여러 번. 캐릭터가 손뼉 치는 빠르기에 맞춘다. */
    claps(vol = 1, count = 7) {
      if (!ready() || vol <= 0.02) return;
      const t = ctx.currentTime + 0.12;
      for (let i = 0; i < count; i++) clapAt(t + i * (Math.PI / 10), vol * (0.85 + Math.random() * 0.15));
    },
    /** 책장 넘기는 소리 */
    page(vol = 1) {
      if (!ready()) return;
      hiss(ctx.currentTime, 0.28 * vol, 0.3, 'bandpass', 3200, 1.4, 900);
    },
    /** 춤 장단. kind가 null이면 멈춘다. 같은 값으로 매 프레임 불러도 된다. */
    setDance(kind, vol = 1) {
      danceVol = vol;
      if (kind === dance) return;
      dance = kind && BEATS[kind] ? kind : null;
      clearInterval(timer);
      timer = 0;
      if (!dance) return;
      nextStep = 0;
      stepAt = ctx ? ctx.currentTime + 0.05 : 0;
      timer = setInterval(schedule, 50);
    },
  };
}
