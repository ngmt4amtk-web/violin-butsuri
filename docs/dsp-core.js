/* Four travelling velocity waves, joined at the bow. */
class DelayLine {
  constructor(size) { this.data = new Float64Array(size); this.pos = 0; }
  read(delay) {
    const d = Math.max(1, Math.min(this.data.length - 2, delay));
    let p = this.pos - d;
    while (p < 0) p += this.data.length;
    const i = Math.floor(p), f = p - i;
    return this.data[i] * (1 - f) + this.data[(i + 1) % this.data.length] * f;
  }
  push(v) { this.data[this.pos] = v; this.pos = (this.pos + 1) % this.data.length; }
  clear() { this.data.fill(0); this.pos = 0; }
}
class BowedString {
  constructor(sampleRate, frequency = 440, brightness = .65) {
    this.sampleRate = sampleRate; this.openFrequency = frequency; this.brightness = brightness;
    const size = Math.ceil(sampleRate / 100) + 8;
    this.bn = new DelayLine(size); this.nb = new DelayLine(size);
    this.bb = new DelayLine(size); this.rb = new DelayLine(size);
    this.frequency = frequency; this.targetFrequency = frequency;
    this.beta = .12; this.targetBeta = .12; this.low = 0; this.energy = 0; this.status = '待機中';
    this.history = new Float64Array(2048); this.hpos = 0; this.count = 0;
  }
  setPosition(x) { this.targetFrequency = this.openFrequency / (1 - Math.max(0, Math.min(.75, x))); }
  reset() { for (const d of [this.bn,this.nb,this.bb,this.rb]) d.clear(); this.low = 0; this.energy = 0; }
  tick(bow = 0, pressure = .5, beta = .12) {
    this.targetBeta = Math.max(.045, Math.min(.24, beta));
    this.frequency += (this.targetFrequency - this.frequency) * .002;
    this.beta += (this.targetBeta - this.beta) * .002;
    const period = this.sampleRate / this.frequency;
    const filterDelay = (1 - this.brightness) / this.brightness;
    const total = Math.max(8, period - filterDelay + 2);
    const short = Math.max(1.1, total * this.beta / 2);
    const long = Math.max(1.1, total * (1 - this.beta) / 2);
    const fromNut = this.nb.read(long), fromBridge = this.rb.read(short);
    const velocity = fromNut + fromBridge;
    const delta = bow - velocity;
    const slope = 5 - 4 * Math.max(0, Math.min(1, pressure));
    const friction = Math.min(1, Math.pow(Math.abs(slope * delta) + .75, -4));
    const added = delta * friction * (pressure > .005 ? 1 : 0);
    this.bn.push(fromBridge + added); this.bb.push(fromNut + added);
    this.nb.push(-.999 * this.bn.read(long));
    const bridge = this.bb.read(short);
    this.low += this.brightness * (bridge - this.low);
    this.rb.push(-.997 * this.low);
    if (!Number.isFinite(bridge) || Math.abs(bridge) > 100) { this.reset(); return 0; }
    this.energy += .002 * (bridge * bridge - this.energy);
    this.history[this.hpos] = velocity; this.hpos = (this.hpos + 1) % this.history.length;
    this.count++;
    if (this.count % 1024 === 0) this.analyse(bow);
    return bridge;
  }
  analyse(bow) {
    if (Math.abs(bow) < .005 || this.energy < 1e-8) { this.status = 'かすれ'; return; }
    const n = Math.max(8, Math.round(this.sampleRate / this.frequency));
    const h = this.history, len = h.length;
    let lo = Infinity, hi = -Infinity, diff = 0, power = 0;
    for (let i = 0; i < n * 2; i++) {
      const a = h[(this.hpos - 1 - i + len) % len];
      lo = Math.min(lo, a); hi = Math.max(hi, a);
      if (i < n) { const b = h[(this.hpos - 1 - i - n + len * 2) % len]; diff += (a-b)**2; power += a*a; }
    }
    if (hi - lo < .01) { this.status = 'かすれ'; return; }
    const threshold = lo + (hi-lo)*.35;
    let transitions = 0, previous = false;
    for (let i = 0; i < n * 2; i++) {
      let avg=0; for(let j=0;j<3;j++) avg += h[(this.hpos - 1 - i - j + len*2)%len] / 3;
      const slip=avg < threshold; if (slip && !previous) transitions++; previous=slip;
    }
    this.status = diff / Math.max(power, 1e-9) > .5 ? 'ギー' : transitions > 3 ? 'かすれ' : 'よく鳴っている';
  }
  pluck(position = .2) {
    this.reset();
    const total = this.sampleRate / this.frequency;
    const peak = Math.max(.05, Math.min(.95, position));
    const long = total * (1 - this.beta) / 2, short = total * this.beta / 2;
    // Opposite travelling velocity waves encode the slope of an initial triangular displacement.
    const slope = x => x < peak ? .12 / peak : -.12 / (1 - peak);
    for (let i = 0; i < this.bn.data.length; i++) {
      const t = i / Math.max(1, long);
      if (t <= 1) { const x = t * (1 - this.beta); this.bn.data[(this.bn.pos - 1 - i + this.bn.data.length) % this.bn.data.length] = slope(x) * .5; this.nb.data[(this.nb.pos - 1 - i + this.nb.data.length) % this.nb.data.length] = -slope(x) * .5; }
      const q = i / Math.max(1, short);
      if (q <= 1) { const x = 1 - this.beta + q * this.beta; this.bb.data[(this.bb.pos - 1 - i + this.bb.data.length) % this.bb.data.length] = slope(x) * .5; this.rb.data[(this.rb.pos - 1 - i + this.rb.data.length) % this.rb.data.length] = -slope(x) * .5; }
    }
  }
  shape(n = 80) {
    const out = new Float32Array(n), total = this.sampleRate / this.frequency;
    const short = total * this.beta / 2, long = total * (1 - this.beta) / 2;
    let sum = 0;
    for (let i = 1; i < n; i++) {
      const x = i / (n - 1); let v;
      if (x < 1 - this.beta) { const t = x / (1 - this.beta); v = this.bn.read(long * (1 - t)) - this.nb.read(long * t); }
      else { const t = (x - 1 + this.beta) / this.beta; v = this.bb.read(short * t) - this.rb.read(short * (1 - t)); }
      sum += v; out[i] = sum;
    }
    const end = out[n - 1]; let max = 1e-9;
    for (let i = 0; i < n; i++) { out[i] -= end * i / (n - 1); max = Math.max(max, Math.abs(out[i])); }
    for (let i = 0; i < n; i++) out[i] /= max;
    return out;
  }
}
globalThis.BowedString = BowedString;
