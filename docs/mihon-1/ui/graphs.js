const gold = '#eac382';
const ivory = '#fff2dd';
const muted = 'rgba(255, 242, 221, 0.72)';
const rule = 'rgba(255, 242, 221, 0.26)';

function surface(id) {
  const canvas = document.getElementById(id);
  if (!canvas) return null;
  const { width, height } = canvas.getBoundingClientRect();
  if (width < 100 || height < 60) return null;
  const scale = window.devicePixelRatio || 1;
  const pixelsWide = Math.round(width * scale);
  const pixelsHigh = Math.round(height * scale);
  if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
  if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(pixelsWide / width, 0, 0, pixelsHigh / height, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.font = '11px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  return { ctx, width, height };
}

function text(ctx, value, x, y, align = 'left', color = muted) {
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(value, x, y);
}

function line(ctx, color, x0, y0, x1, y1) {
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

function drawWave({ ctx, width, height }, snap, phase) {
  const left = 46, right = width - 38, top = 22, bottom = height - 17;
  const middle = (top + bottom) / 2;
  const amplitude = (bottom - top) / 2 - 4;
  const cursor = left + (right - left) * phase;
  const slipLabel = 'すべり (m/s)';
  const slipKey = width - 4 - ctx.measureText(slipLabel).width - 16;

  ctx.lineWidth = 1;
  line(ctx, gold, 4, 8, 16, 8);
  text(ctx, '力 (N)', 20, 8, 'left', gold);
  ctx.setLineDash([3, 2]);
  line(ctx, ivory, slipKey, 8, slipKey + 12, 8);
  ctx.setLineDash([]);
  text(ctx, slipLabel, width - 4, 8, 'right', ivory);
  line(ctx, rule, left, top, left, bottom);
  line(ctx, rule, right, top, right, bottom);
  line(ctx, rule, left, middle, right, middle);
  text(ctx, '0', left - 4, middle, 'right');
  text(ctx, '0', right + 4, middle);
  text(ctx, '0', left, height - 6);
  if (!snap?.buf) {
    text(ctx, '1周期', right, height - 6, 'right');
    return;
  }

  const { buf, PH, M, KV } = snap;
  const stride = M + KV + 4;
  const forceOffset = M + KV + 1;
  const slipOffset = forceOffset + 1;
  let maxForce = 0;
  let maxSlip = 0;
  for (let p = 0; p < PH; p++) {
    maxForce = Math.max(maxForce, Math.abs(buf[p * stride + forceOffset]));
    maxSlip = Math.max(maxSlip, Math.abs(buf[p * stride + slipOffset]));
  }
  if (maxForce > 0) {
    text(ctx, maxForce.toPrecision(2), left - 4, middle - amplitude, 'right', gold);
    text(ctx, '−' + maxForce.toPrecision(2), left - 4, middle + amplitude, 'right', gold);
  }
  if (maxSlip > 0) text(ctx, maxSlip.toPrecision(2), right + 4, middle - amplitude, 'left', ivory);
  text(ctx, `${(snap.period * 1000).toPrecision(2)} ms`, right, height - 6, 'right');
  line(ctx, rule, cursor, top, cursor, bottom);

  ctx.lineWidth = 1.5;
  for (const [offset, max, color, dash] of [
    [forceOffset, maxForce, gold, []],
    [slipOffset, maxSlip, ivory, [4, 3]],
  ]) {
    ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(left, middle - amplitude * buf[offset] / (max || 1));
    // The snapshot has PH samples on [0, 1). Close the cycle at phase 1.
    for (let p = 1; p <= PH; p++) {
      const x = left + (right - left) * p / PH;
      const y = middle - amplitude * buf[(p % PH) * stride + offset] / (max || 1);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

function logFraction(value, min, max) {
  return Math.log(value / min) / Math.log(max / min);
}

function binEdge(positions, index) {
  if (index === 0) return 0;
  if (index === positions.length) return 1;
  return (positions[index - 1] + positions[index]) / 2;
}

function drawMap({ ctx, width, height }, data, meter) {
  const { N, beta, v, grid } = data;
  const left = 30, right = width - 24, top = 19, bottom = height - 18;
  const x = (f) => left + (right - left) * f;
  const y = (f) => bottom - (bottom - top) * f;
  const forceFraction = (force) => logFraction(force, N[0], N[N.length - 1]);
  const betaFraction = (value) => logFraction(value, beta[0], beta[beta.length - 1]);
  const forces = N.map(forceFraction);
  const places = beta.map(betaFraction);

  ctx.fillStyle = 'rgba(234, 195, 130, 0.38)';
  grid.forEach((row, i) => {
    const high = y(binEdge(forces, i + 1));
    const low = y(binEdge(forces, i));
    row.forEach((regime, j) => {
      if (regime !== 1) return;
      const start = x(binEdge(places, j));
      const end = x(binEdge(places, j + 1));
      ctx.fillRect(start, high, end - start, low - high);
    });
  });

  ctx.lineWidth = 1;
  ctx.strokeStyle = rule;
  ctx.strokeRect(left, top, right - left, bottom - top);
  text(ctx, `力 (N)  ${Math.round(v * 100)} cm/秒換算`, left, 7);
  text(ctx, N[N.length - 1], left - 4, top + 3, 'right');
  text(ctx, N[0], left - 4, bottom - 2, 'right');
  text(ctx, beta[0], left, height - 6, 'center');
  text(ctx, '駒からの距離 β', (left + right) / 2, height - 6, 'center');
  text(ctx, beta[beta.length - 1], right, height - 6, 'center');

  const speed = Math.abs(meter?.speed);
  if (!(speed > 0 && meter.force > .02 && meter.beta > 0)) return;
  const place = betaFraction(meter.beta);
  const force = forceFraction(meter.force * v / speed);
  const clamp = (value) => Math.max(0, Math.min(1, value));
  const outside = place < 0 || place > 1 || force < 0 || force > 1;
  ctx.beginPath();
  ctx.arc(x(clamp(place)), y(clamp(force)), 3.5, 0, 2 * Math.PI);
  ctx.fillStyle = ivory;
  ctx.fill();
  ctx.strokeStyle = '#37291d';
  ctx.stroke();
  text(ctx, meter.stop > .001 ? '開放弦での目安' : outside ? '範囲外' : '現在', right, 7, 'right', ivory);
}

export function drawGraphs(snap, meter, schelleng, phase) {
  const wave = surface('wave');
  if (wave) drawWave(wave, snap, phase);
  const data = schelleng?.strings[meter?.string ?? snap?.string ?? 2];
  if (!data) return;
  const map = surface('map');
  if (map) drawMap(map, data, meter);
}
