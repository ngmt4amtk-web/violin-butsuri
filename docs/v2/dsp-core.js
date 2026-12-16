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
    this.noiseSeed=1234567;this.noiseLow=0;this.noiseBand=0;
    this.history = new Float64Array(2048); this.hpos = 0; this.count = 0;
  }
  setPosition(x) { this.targetFrequency = this.openFrequency / (1 - Math.max(0, Math.min(.75, x))); }
  reset() { for (const d of [this.bn,this.nb,this.bb,this.rb]) d.clear(); this.low = 0; this.energy = 0; }
  tick(bow = 0, pressure = .5, beta = .12, rosin = 0) {
    this.targetBeta = Math.max(.045, Math.min(.24, beta));
    this.frequency += (this.targetFrequency - this.frequency) * .002;
    this.beta += (this.targetBeta - this.beta) * .002;
    // Clamp beta to a realizable segment (two samples) without lengthening
    // the round trip. Report the effective beta to the UI.
    const {short, long} = this.lengths();
    const fromNut = this.nb.read(long), fromBridge = this.rb.read(short);
    const velocity = fromNut + fromBridge;
    // A very quiet, deterministic band-limited rosin texture, excited only while bowing.
    this.noiseSeed=(Math.imul(this.noiseSeed,1664525)+1013904223)>>>0;
    const white=this.noiseSeed/2147483648-1;this.noiseLow+=.25*(white-this.noiseLow);this.noiseBand+=.025*(this.noiseLow-this.noiseBand);
    const delta = bow - velocity + (this.noiseLow-this.noiseBand)*rosin*.0001;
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
    // Audible texture stays outside the friction loop, preserving its stick/slip regimes.
    this.rosinOutput=(this.noiseLow-this.noiseBand)*rosin*.30;
    return bridge;
  }
  analyse(bow) {
    if (Math.abs(bow) < .005 || this.energy < 1e-8) { this.status = 'かすれ'; return; }
    const n = Math.max(8, Math.round(this.sampleRate / this.frequency));
    const h = this.history, len = h.length;
    let lo = Infinity, hi = -Infinity, diff = 0, power = 0;
    for (let i = 0; i < n * 2; i++) {
      const a = Math.sign(bow) * h[(this.hpos - 1 - i + len) % len];
      lo = Math.min(lo, a); hi = Math.max(hi, a);
      if (i < n) { const b = Math.sign(bow) * h[(this.hpos - 1 - i - n + len * 2) % len]; diff += (a-b)**2; power += a*a; }
    }
    if (hi - lo < .01) { this.status = 'かすれ'; return; }
    const threshold = lo + (hi-lo)*.35;
    let transitions = 0, previous = false;
    for (let i = 0; i < n * 2; i++) {
      let avg=0; for(let j=0;j<3;j++) avg += Math.sign(bow) * h[(this.hpos - 1 - i - j + len*2)%len] / 3;
      const slip=avg < threshold; if (slip && !previous) transitions++; previous=slip;
    }
    this.status = diff / Math.max(power, 1e-9) > .5 ? 'ギー' : transitions > 3 ? 'かすれ' : 'よく鳴っている';
  }
  pluck(position = .2) {
    this.reset();
    const {long, short} = this.lengths();
    const peak = Math.max(.05, Math.min(.95, position));
    const width = 2 / (long + short);
    const slope = x => {
      const t=Math.max(0,Math.min(1,(x-peak+width)/(2*width)));
      return (.12/peak)*(1-t)-(.12/(1-peak))*t;
    };
    // Age increases opposite to propagation. Equal and opposite waves at
    // the same physical x give zero velocity and the triangular slope.
    for (let age = 1; age < this.bn.data.length; age++) {
      const index = (this.bn.pos - age + this.bn.data.length) % this.bn.data.length;
      const left = age / long, right = age / short;
      if (age <= Math.ceil(long)+1) {
        this.bn.data[index] = slope((1-left)*(1-this.beta))*.5;
        this.nb.data[index] = -slope(left*(1-this.beta))*.5;
      }
      if (age <= Math.ceil(short)+1) {
        this.bb.data[index] = -slope(1-this.beta+right*this.beta)*.5;
        this.rb.data[index] = slope(1-right*this.beta)*.5;
      }
    }
  }
  lengths() {
    const total = Math.max(8, this.sampleRate / this.frequency - (1-this.brightness)/this.brightness + 2);
    this.beta = Math.max(this.beta, 4/total);
    const short = total*this.beta/2;
    return {short, long:total/2-short};
  }
  wavesAt(x) {
    const {short, long} = this.lengths();
    if (x < 1-this.beta) {
      const t=x/(1-this.beta);
      return [this.bn.read(long*(1-t)), this.nb.read(long*t)];
    }
    const t=(x-1+this.beta)/this.beta;
    return [this.rb.read(short*(1-t)), this.bb.read(short*t)];
  }

  shape(n = 80) {
    const out = new Float32Array(n);
    let sum = 0;
    for (let i = 1; i < n; i++) {
      const [left, right] = this.wavesAt(i/(n-1));
      const v = left-right;
      sum += v; out[i] = sum;
    }
    const end = out[n - 1]; let max = 1e-9;
    for (let i = 0; i < n; i++) { out[i] -= end * i / (n - 1); max = Math.max(max, Math.abs(out[i])); }
    for (let i = 0; i < n; i++) out[i] /= Math.max(max, n*.003);
    return out;
  }
}
globalThis.BowedString = BowedString;
