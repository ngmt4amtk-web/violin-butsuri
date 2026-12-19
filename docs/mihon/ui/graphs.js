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

// 今の弦・指・弓の速さで鳴る圧の帯。横が駒からの距離、縦が圧
function drawMap({ ctx, width, height }, coach, meter, string) {
  const left = 30, right = width - 24, top = 19, bottom = height - 18;
  const B = [.05, .2], N = [.03, 8];
  const x = (beta) => left + (right - left) * Math.max(0, Math.min(1, logFraction(beta, ...B)));
  const y = (force) => bottom - (bottom - top) * Math.max(0, Math.min(1, logFraction(force, ...N)));
  const moving = Math.abs(meter?.speed) > .02 && meter.force > .02;
  const speed = moving ? Math.abs(meter.speed) : .3, stop = meter?.stop || 0;

  ctx.fillStyle = 'rgba(234, 195, 130, 0.38)';
  // 鳴る範囲が続く所ごとに、1つの形で塗る
  let run = [];
  const flush = () => {
    if (run.length > 1) {
      ctx.beginPath();
      for (const [px, , high] of run) ctx.lineTo(px, high);
      for (const [px, low] of run.reverse()) ctx.lineTo(px, low);
      ctx.fill();
    }
    run = [];
  };
  for (let i = 0, n = 40; i <= n; i++) {
    const beta = B[0] * (B[1] / B[0]) ** (i / n), r = coach.range(string, stop, beta, speed);
    if (r) run.push([x(beta), y(r[0]), y(r[1])]); else flush();
  }
  flush();

  ctx.lineWidth = 1;
  ctx.strokeStyle = rule;
  ctx.strokeRect(left, top, right - left, bottom - top);
  text(ctx, `力 (N)  ${Math.round(speed * 100)} cm/秒`, left, 7);
  text(ctx, N[1], left - 4, top + 3, 'right');
  text(ctx, N[0], left - 4, bottom - 2, 'right');
  text(ctx, B[0], left, height - 6, 'center');
  text(ctx, '駒からの距離 β', (left + right) / 2, height - 6, 'center');
  text(ctx, B[1], right, height - 6, 'center');
  if (!moving) return;
  ctx.beginPath();
  ctx.arc(x(meter.beta), y(meter.force), 3.5, 0, 2 * Math.PI);
  ctx.fillStyle = ivory;
  ctx.fill();
  ctx.strokeStyle = '#37291d';
  ctx.stroke();
  text(ctx, '現在', right, 7, 'right', ivory);
}

export function drawGraphs(snap, meter, coach, phase) {
  const wave = surface('wave');
  if (wave) drawWave(wave, snap, phase);
  if (!coach) return;
  const map = surface('map');
  if (map) drawMap(map, coach, meter, meter?.string ?? snap?.string ?? 2);
}
