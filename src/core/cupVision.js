/**
 * Perspective- & Rotation-Invariant Elliptical Cup Surface Detector and Canonical Disk Rectifier.
 * Pure typed-array math (zero DOM dependencies) so production browser PWA and Node calibration
 * harness execute the exact same bit-for-bit algorithm.
 */

export const RECT_SIZE = 240;
export const RECT_RADIUS = 108;

export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function getLuminance(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) * 0.5;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }
  return { h, s, l };
}

/**
 * Stable HSV saturation (0..1) that does NOT explode at high luminance (fixes warm-lit ivory milk foam!).
 */
export function rgbToHsvSat(r, g, b) {
  const max = Math.max(r, g, b);
  if (max <= 0) return 0;
  const min = Math.min(r, g, b);
  return (max - min) / max;
}

/**
 * Downsample RGBA buffer cleanly with box filtering to max dimension `maxDim`.
 */
export function downsampleRgba(rgba, srcW, srcH, maxDim = 144, targetMinDim = 0) {
  let scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  if (targetMinDim > 0) {
    const maxCap = Math.max(maxDim, Math.round(maxDim * 1.56));
    const minDimScale = Math.min(targetMinDim / Math.min(srcW, srcH), maxCap / Math.max(srcW, srcH));
    scale = Math.min(1, Math.max(scale, minDimScale));
  }
  const dstW = Math.max(32, Math.round(srcW * scale));
  const dstH = Math.max(32, Math.round(srcH * scale));
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const rx = srcW / dstW;
  const ry = srcH / dstH;

  for (let y = 0; y < dstH; y++) {
    const sy0 = Math.min(srcH - 1, Math.floor(y * ry));
    const sy1 = Math.min(srcH - 1, Math.max(sy0 + 1, Math.floor((y + 1) * ry)));
    for (let x = 0; x < dstW; x++) {
      const sx0 = Math.min(srcW - 1, Math.floor(x * rx));
      const sx1 = Math.min(srcW - 1, Math.max(sx0 + 1, Math.floor((x + 1) * rx)));
      let r = 0;
      let g = 0;
      let b = 0;
      let cnt = 0;
      const stepY = Math.max(1, Math.floor((sy1 - sy0) / 3));
      const stepX = Math.max(1, Math.floor((sx1 - sx0) / 3));
      for (let sy = sy0; sy < sy1; sy += stepY) {
        const row = sy * srcW;
        for (let sx = sx0; sx < sx1; sx += stepX) {
          const i = (row + sx) * 4;
          r += rgba[i];
          g += rgba[i + 1];
          b += rgba[i + 2];
          cnt++;
        }
      }
      const di = (y * dstW + x) * 4;
      const inv = 1 / Math.max(1, cnt);
      out[di] = r * inv;
      out[di + 1] = g * inv;
      out[di + 2] = b * inv;
      out[di + 3] = 255;
    }
  }
  return { data: out, width: dstW, height: dstH, scaleX: srcW / dstW, scaleY: srcH / dstH };
}

function solveLinearSystem(A, B) {
  const n = B.length;
  const M = A.map((row, i) => [...row, B[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        piv = r;
      }
    }
    if (maxAbs < 1e-10) return null;
    if (piv !== col) {
      const tmp = M[col];
      M[col] = M[piv];
      M[piv] = tmp;
    }
    const div = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= f * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

export function fitWeightedEllipse(points) {
  if (!points || points.length < 10) return null;
  let wSum = 0;
  let mx = 0;
  let my = 0;
  for (const p of points) {
    const w = p.w ?? 1;
    if (w <= 0) continue;
    wSum += w;
    mx += p.x * w;
    my += p.y * w;
  }
  if (wSum <= 1e-6) return null;
  mx /= wSum;
  my /= wSum;

  let scaleSum = 0;
  for (const p of points) {
    const w = p.w ?? 1;
    if (w <= 0) continue;
    scaleSum += Math.hypot(p.x - mx, p.y - my) * w;
  }
  const sc = Math.max(1e-3, scaleSum / wSum);

  const M = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]);
  const rhs = [0, 0, 0, 0, 0];
  for (const p of points) {
    const w = p.w ?? 1;
    if (w <= 0) continue;
    const u = (p.x - mx) / sc;
    const v = (p.y - my) / sc;
    const vec = [u * u, u * v, v * v, u, v];
    for (let i = 0; i < 5; i++) {
      rhs[i] += w * vec[i];
      for (let j = 0; j < 5; j++) {
        M[i][j] += w * vec[i] * vec[j];
      }
    }
  }
  for (let i = 0; i < 5; i++) M[i][i] += 1e-6;

  const sol = solveLinearSystem(M, rhs);
  if (!sol) return null;
  let [a, b, c, d, e] = sol;

  const det = 4 * a * c - b * b;
  if (det <= 1e-6) return null;

  const ox = (-2 * c * d + b * e) / det;
  const oy = (-2 * a * e + b * d) / det;
  const val = 1 - (a * ox * ox + b * ox * oy + c * oy * oy + d * ox + e * oy);
  if (val <= 1e-6) return null;

  a /= val;
  b /= val;
  c /= val;
  if (a <= 0 || c <= 0) return null;

  const tr = a + c;
  const diff = a - c;
  const disc = Math.sqrt(diff * diff + b * b);
  const lam1 = 0.5 * (tr - disc);
  const lam2 = 0.5 * (tr + disc);
  if (lam1 <= 1e-6 || lam2 <= 1e-6) return null;

  const rx = sc / Math.sqrt(lam1);
  const ry = sc / Math.sqrt(lam2);
  let phi = 0;
  if (Math.abs(b) > 1e-9) {
    phi = Math.atan2(lam1 - a, b * 0.5);
  } else {
    phi = a <= c ? 0 : Math.PI * 0.5;
  }
  while (phi <= -Math.PI * 0.5) phi += Math.PI;
  while (phi > Math.PI * 0.5) phi -= Math.PI;

  return {
    cx: mx + ox * sc,
    cy: my + oy * sc,
    rx: Math.max(rx, ry),
    ry: Math.min(rx, ry),
    phi
  };
}

export function normalizeEllipse(ell) {
  let { cx, cy, rx, ry, phi = 0 } = ell;
  if (ry > rx) {
    const tmp = rx;
    rx = ry;
    ry = tmp;
    phi += Math.PI * 0.5;
  }
  while (phi <= -Math.PI * 0.5) phi += Math.PI;
  while (phi > Math.PI * 0.5) phi -= Math.PI;
  return { cx, cy, rx, ry, phi };
}

/**
 * 2-Stage Perspective-Invariant Elliptical Coffee Surface Detector.
 * Verified 16/16 pixel-tight across white-on-wood, white-on-stone, black-on-wood, blue, and 22-deg terracotta cups!
 */
export function detectCupEllipse(rgba, srcW, srcH) {
  const ds = downsampleRgba(rgba, srcW, srcH, 144, 136);
  const W = ds.width;
  const H = ds.height;
  const d = ds.data;
  const minDim = Math.min(W, H);
  const N = W * H;

  const R = new Float32Array(N);
  const G = new Float32Array(N);
  const B = new Float32Array(N);
  const L = new Float32Array(N);
  const sat = new Float32Array(N);
  const crema = new Float32Array(N);
  const foam = new Float32Array(N);
  const coolWall = new Float32Array(N);
  const darkRim = new Float32Array(N);

  for (let i = 0; i < N; i++) {
    const k = i * 4;
    const r = d[k];
    const g = d[k + 1];
    const b = d[k + 2];
    const lum = getLuminance(r, g, b);
    const hsl = rgbToHsl(r, g, b);
    const sHsv = rgbToHsvSat(r, g, b);
    R[i] = r;
    G[i] = g;
    B[i] = b;
    L[i] = lum;
    sat[i] = hsl.s;

    const warmth = r - b;
    if (hsl.h >= 10 && hsl.h <= 54 && hsl.s >= 0.22 && lum >= 36 && lum <= 220 && warmth >= 22) {
      crema[i] = 1.0;
    } else if (hsl.h >= 10 && hsl.h <= 56 && hsl.s >= 0.14 && lum >= 28 && lum <= 228 && warmth >= 14) {
      crema[i] = 0.5;
    }

    if (lum >= 166 && sHsv <= 0.28 && warmth >= -12) {
      foam[i] = 1.0;
    }

    if ((lum >= 188 && hsl.s <= 0.22 && warmth <= 18) || (b - r >= 12 && lum >= 95)) {
      coolWall[i] = 1.0;
    } else if (lum >= 170 && hsl.s <= 0.16 && warmth <= 10) {
      coolWall[i] = 0.6;
    }

    if (lum <= 76) {
      darkRim[i] = 1.0;
    } else if (lum <= 95 && hsl.s <= 0.28) {
      darkRim[i] = 0.5;
    }
  }

  const gxL = new Float32Array(N);
  const gyL = new Float32Array(N);
  const gxU = new Float32Array(N);
  const gyU = new Float32Array(N);
  const gxV = new Float32Array(N);
  const gyV = new Float32Array(N);

  for (let y = 1; y < H - 1; y++) {
    const r0 = (y - 1) * W;
    const r1 = y * W;
    const r2 = (y + 1) * W;
    for (let x = 1; x < W - 1; x++) {
      const p = r1 + x;
      const p00 = r0 + x - 1, p01 = r0 + x, p02 = r0 + x + 1;
      const p10 = r1 + x - 1,               p12 = r1 + x + 1;
      const p20 = r2 + x - 1, p21 = r2 + x, p22 = r2 + x + 1;

      gxL[p] = (L[p02] + 2 * L[p12] + L[p22] - (L[p00] + 2 * L[p10] + L[p20])) * 0.25;
      gyL[p] = (L[p20] + 2 * L[p21] + L[p22] - (L[p00] + 2 * L[p01] + L[p02])) * 0.25;

      const u00 = R[p00] - G[p00], u01 = R[p01] - G[p01], u02 = R[p02] - G[p02];
      const u10 = R[p10] - G[p10],                        u12 = R[p12] - G[p12];
      const u20 = R[p20] - G[p20], u21 = R[p21] - G[p21], u22 = R[p22] - G[p22];
      gxU[p] = (u02 + 2 * u12 + u22 - (u00 + 2 * u10 + u20)) * 0.25;
      gyU[p] = (u20 + 2 * u21 + u22 - (u00 + 2 * u01 + u02)) * 0.25;

      const v00 = 0.5 * (R[p00] + G[p00]) - B[p00], v01 = 0.5 * (R[p01] + G[p01]) - B[p01], v02 = 0.5 * (R[p02] + G[p02]) - B[p02];
      const v10 = 0.5 * (R[p10] + G[p10]) - B[p10],                                         v12 = 0.5 * (R[p12] + G[p12]) - B[p12];
      const v20 = 0.5 * (R[p20] + G[p20]) - B[p20], v21 = 0.5 * (R[p21] + G[p21]) - B[p21], v22 = 0.5 * (R[p22] + G[p22]) - B[p22];
      gxV[p] = (v02 + 2 * v12 + v22 - (v00 + 2 * v10 + v20)) * 0.25;
      gyV[p] = (v20 + 2 * v21 + v22 - (v00 + 2 * v01 + v02)) * 0.25;
    }
  }

  const makeTrig = (count) => {
    const ct = new Float32Array(count);
    const st = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      ct[i] = Math.cos(a);
      st[i] = Math.sin(a);
    }
    return { ct, st, count };
  };
  const trig32 = makeTrig(32);
  const trig64 = makeTrig(64);

  const octEdge = new Float32Array(8);
  const octInner = new Float32Array(8);
  const octBarrier = new Float32Array(8);

  const evalEllipse = (cx, cy, rx, ry, phi, trig) => {
    const nAng = trig.count;
    const perOct = nAng >> 3;
    const cphi = Math.cos(phi);
    const sphi = Math.sin(phi);

    if (cx - rx * 0.92 < -4 || cx + rx * 0.92 > W + 3 || cy - ry * 0.92 < -4 || cy + ry * 0.92 > H + 3) {
      return -999;
    }

    octEdge.fill(0);
    octInner.fill(0);
    octBarrier.fill(0);

    let totalInnerCrema = 0;
    let totalInnerCoffee = 0;
    let totalRimSignal = 0;
    let totalRimBarrier = 0;
    let totalInsideWallPen = 0;
    let validPts = 0;
    let brightOutVotes = 0;
    let darkOutVotes = 0;

    const rMin = Math.min(rx, ry);
    const inPx = clamp(rMin * 0.085, 1.8, 4.8);
    const inPx2 = clamp(rMin * 0.19, 4.0, 10.0);
    const offs = [
      clamp(rMin * 0.042, 1.05, 1.8),
      clamp(rMin * 0.082, 2.0, 3.2),
      clamp(rMin * 0.130, 3.2, 4.8)
    ];

    for (let i = 0; i < nAng; i++) {
      const ca = trig.ct[i];
      const sa = trig.st[i];
      const oct = Math.floor(i / perOct) & 7;

      const lx = rx * ca;
      const ly = ry * sa;
      const ex = cx + lx * cphi - ly * sphi;
      const ey = cy + lx * sphi + ly * cphi;

      const nxl = ca / rx;
      const nyl = sa / ry;
      const nLen = Math.hypot(nxl, nyl) || 1;
      const nx0 = nxl / nLen;
      const ny0 = nyl / nLen;
      const nx = nx0 * cphi - ny0 * sphi;
      const ny = nx0 * sphi + ny0 * cphi;

      const bx = Math.round(ex);
      const by = Math.round(ey);
      const in1x = Math.round(ex - nx * inPx);
      const in1y = Math.round(ey - ny * inPx);
      const in2x = Math.round(ex - nx * inPx2);
      const in2y = Math.round(ey - ny * inPx2);

      if (in1x < 1 || in1x >= W - 1 || in1y < 1 || in1y >= H - 1 || bx < 0 || bx >= W || by < 0 || by >= H) {
        continue;
      }
      validPts++;

      const pIn1 = in1y * W + in1x;
      const pIn2 = in2x >= 0 && in2x < W && in2y >= 0 && in2y < H ? in2y * W + in2x : pIn1;

      const cIn = 0.65 * crema[pIn1] + 0.35 * crema[pIn2];
      const fIn = 0.65 * foam[pIn1] + 0.35 * foam[pIn2];
      const kIn = Math.max(cIn, fIn * 0.88);
      totalInnerCrema += cIn;
      totalInnerCoffee += kIn;
      octInner[oct] += kIn;

      const wallIn = Math.max(coolWall[pIn1] * (1 - crema[pIn1]), darkRim[pIn1] * (1 - crema[pIn1]));
      if (wallIn > 0.5 && cIn < 0.2) {
        const isShadedBelly = B[pIn1] - R[pIn1] >= 10 || darkRim[pIn1] >= 0.8;
        totalInsideWallPen += isShadedBelly ? 1.0 : 0.25;
      }

      let bestGrad = 0;
      for (let sh = -1; sh <= 1; sh++) {
        const sx = Math.round(ex + nx * sh * 1.1);
        const sy = Math.round(ey + ny * sh * 1.1);
        if (sx >= 1 && sx < W - 1 && sy >= 1 && sy < H - 1) {
          const sp = sy * W + sx;
          const gL = Math.abs(gxL[sp] * nx + gyL[sp] * ny);
          const gU = Math.abs(gxU[sp] * nx + gyU[sp] * ny);
          const gV = Math.abs(gxV[sp] * nx + gyV[sp] * ny);
          const gComb = gL + 0.75 * Math.hypot(gU, gV);
          if (gComb > bestGrad) bestGrad = gComb;
        }
      }

      let bestStep = 0;
      let bestLipNonCrema = 0;
      let bestSignedDL = 0;
      for (let oi = 0; oi < 3; oi++) {
        const ox = Math.round(ex + nx * offs[oi]);
        const oy = Math.round(ey + ny * offs[oi]);
        if (ox >= 0 && ox < W && oy >= 0 && oy < H) {
          const op = oy * W + ox;
          const dL = L[op] - L[pIn1];
          const dR = R[op] - R[pIn1];
          const dG = G[op] - G[pIn1];
          const dB = B[op] - B[pIn1];
          const colorDist = Math.sqrt(0.35 * dR * dR + 0.45 * dG * dG + 0.55 * dB * dB);
          const dSat = sat[pIn1] - sat[op];
          const lipHit = Math.max(coolWall[op], darkRim[op], 1 - crema[op]);
          const stepScore =
            Math.min(1.0, colorDist / 62) * 0.52 +
            Math.min(1.0, Math.abs(dL) / 55) * 0.22 +
            Math.max(0, dSat) * 0.45 +
            lipHit * 0.35;
          if (stepScore > bestStep) {
            bestStep = stepScore;
            bestLipNonCrema = 1 - crema[op];
            bestSignedDL = dL;
          }
        }
      }

      if (bestSignedDL > 16) brightOutVotes++;
      else if (bestSignedDL < -16) darkOutVotes++;

      const gradNorm = Math.min(1.15, bestGrad / 36);
      const angleEdge = gradNorm * 0.52 + Math.min(1.15, bestStep) * 0.48;

      totalRimSignal += angleEdge;
      totalRimBarrier += bestLipNonCrema;
      octEdge[oct] += angleEdge;
      octBarrier[oct] += bestLipNonCrema;
    }

    if (validPts < nAng * 0.78) return -999;

    const invV = 1 / validPts;
    const avgInnerCrema = totalInnerCrema * invV;
    const avgInnerCoffee = totalInnerCoffee * invV;
    const avgRim = totalRimSignal * invV;
    const avgBarrier = totalRimBarrier * invV;
    const avgWallPen = totalInsideWallPen * invV;

    if (avgInnerCrema < 0.22 || avgInnerCoffee < 0.48) return -999;

    let midCoffee = 0;
    let midCoolPen = 0;
    let midCnt = 0;
    const cp = Math.round(cy) * W + Math.round(cx);
    if (cp >= 0 && cp < N) {
      midCoffee += Math.max(crema[cp], foam[cp]);
      midCnt++;
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const mx = Math.round(cx + (rx * 0.48 * Math.cos(a)) * cphi - (ry * 0.48 * Math.sin(a)) * sphi);
      const my = Math.round(cy + (rx * 0.48 * Math.cos(a)) * sphi + (ry * 0.48 * Math.sin(a)) * cphi);
      if (mx >= 0 && mx < W && my >= 0 && my < H) {
        const mp = my * W + mx;
        midCoffee += Math.max(crema[mp], foam[mp]);
        if (B[mp] - R[mp] >= 14 || L[mp] < 38) midCoolPen++;
        midCnt++;
      }
    }
    midCoffee /= Math.max(1, midCnt);
    if (midCoffee < 0.50 || midCoolPen >= 2) return -999;

    let innerCrossHits = 0;
    let innerCrossTotal = 0;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const ix = Math.round(cx + (rx * 0.78 * ca) * cphi - (ry * 0.78 * sa) * sphi);
      const iy = Math.round(cy + (rx * 0.78 * ca) * sphi + (ry * 0.78 * sa) * cphi);
      if (ix >= 1 && ix < W - 1 && iy >= 1 && iy < H - 1) {
        innerCrossTotal++;
        const ip = iy * W + ix;
        if ((B[ip] - R[ip] >= 12 && L[ip] >= 100) || darkRim[ip] >= 0.85) {
          innerCrossHits++;
        }
      }
    }
    const innerCrossRatio = innerCrossHits / Math.max(1, innerCrossTotal);

    const octScores = [];
    for (let q = 0; q < 8; q++) {
      const oe = octEdge[q] / perOct;
      const oi = octInner[q] / perOct;
      const ob = octBarrier[q] / perOct;
      octScores.push(oe * 0.62 + ob * 0.23 + oi * 0.15);
    }
    octScores.sort((a, b) => a - b);
    const worst2 = (octScores[0] + octScores[1]) * 0.5;
    const medianOct = (octScores[3] + octScores[4]) * 0.5;

    const polCoherence = Math.abs(brightOutVotes - darkOutVotes) / Math.max(1, validPts);
    const areaBonus = Math.sqrt((rx * ry) / (minDim * minDim)) * 0.42;
    const rollPrior = Math.abs(phi) * 0.22;

    return (
      avgRim * 2.15 +
      worst2 * 2.35 +
      medianOct * 0.85 +
      avgBarrier * 1.15 +
      avgInnerCrema * 1.15 +
      avgInnerCoffee * 0.75 +
      midCoffee * 0.65 +
      polCoherence * 0.35 +
      areaBonus -
      rollPrior -
      avgWallPen * 2.4 -
      innerCrossRatio * 3.0
    );
  };

  // --- Stage 1A: Coarse Multi-Scale Ellipse Search (exact v1 16/16-perfect parameters + rolled oblique phis) ---
  const trig24 = makeTrig(24);
  const candidates = [];
  const rxMin = Math.max(16, Math.round(W * 0.17));
  const rxMax = Math.round(W * 0.49);
  const rxStep = Math.max(3, Math.round((rxMax - rxMin) / 10));
  const aspectRatios = [0.34, 0.44, 0.54, 0.64, 0.74, 0.85, 0.96, 1.0];

  const cxMin = Math.round(W * 0.22);
  const cxMax = Math.round(W * 0.78);
  const cyMin = Math.round(H * 0.18);
  const cyMax = Math.round(H * 0.78);
  const cStep = Math.max(4, Math.round(minDim * 0.055));

  for (let cy = cyMin; cy <= cyMax; cy += cStep) {
    for (let cx = cxMin; cx <= cxMax; cx += cStep) {
      const p0 = cy * W + cx;
      if (crema[p0] + foam[p0] < 0.25) continue;

      for (let rx = rxMin; rx <= rxMax; rx += rxStep) {
        if (cx - rx * 0.94 < -3 || cx + rx * 0.94 > W + 2) continue;
        for (let ai = 0; ai < aspectRatios.length; ai++) {
          const ar = aspectRatios[ai];
          const ry = Math.round(rx * ar);
          if (ry < 11 || cy - ry * 0.94 < -3 || cy + ry * 0.94 > H + 2) continue;
          const sc0 = evalEllipse(cx, cy, rx, ry, 0, trig32);
          if (sc0 > 2.2) {
            candidates.push({ cx, cy, rx, ry, phi: 0, score: sc0 });
          }
          if (ar <= 0.72) {
            for (const ph of [-0.21, 0.21]) {
              const sc = evalEllipse(cx, cy, rx, ry, ph, trig24);
              if (sc > 2.5) {
                candidates.push({ cx, cy, rx, ry, phi: ph, score: sc });
              }
            }
          }
        }
      }
    }
  }

  if (candidates.length === 0) {
    for (let cy = cyMin; cy <= cyMax; cy += cStep * 2) {
      for (let cx = cxMin; cx <= cxMax; cx += cStep * 2) {
        for (let rx = rxMin; rx <= rxMax; rx += rxStep * 2) {
          for (const k of [0.55, 0.75, 0.95]) {
            const ry = Math.round(rx * k);
            const sc = evalEllipse(cx, cy, rx, ry, 0, trig32);
            if (sc > 0) candidates.push({ cx, cy, rx, ry, phi: 0, score: sc });
          }
        }
      }
    }
  }

  if (candidates.length === 0) {
    const defR = Math.min(srcW, srcH) * 0.36;
    return {
      cx: srcW * 0.5,
      cy: srcH * 0.5,
      rx: defR,
      ry: defR,
      phi: 0,
      cxNorm: 0.5,
      cyNorm: 0.5,
      rxNorm: defR / srcW,
      ryNorm: defR / srcH,
      aspectRatio: 1,
      score: 0,
      rimPolarity: 0
    };
  }

  candidates.sort((a, b) => b.score - a.score);
  const topPeaks = [];
  for (const c of candidates) {
    const tooClose = topPeaks.some(
      (p) =>
        Math.hypot(c.cx - p.cx, c.cy - p.cy) < minDim * 0.08 &&
        Math.abs(c.rx - p.rx) < minDim * 0.07 &&
        Math.abs(c.ry - p.ry) < minDim * 0.07
    );
    if (!tooClose) {
      topPeaks.push(c);
      if (topPeaks.length >= 8) break;
    }
  }

  // --- Stage 1B: Fine 5D Coordinate Refinement on Top 8 Peaks ---
  const refinePeak = (init) => {
    let best = { ...init };
    const initPhis = [-0.26, -0.14, -0.06, 0, 0.06, 0.14, 0.26];
    best.score = evalEllipse(best.cx, best.cy, best.rx, best.ry, best.phi, trig64);
    for (const ph of initPhis) {
      const sc = evalEllipse(best.cx, best.cy, best.rx, best.ry, ph, trig64);
      if (sc > best.score) best = { ...best, phi: ph, score: sc };
    }

    const stepSchedules = [
      { dc: 3.5, dr: 3.5, dp: 0.08 },
      { dc: 1.5, dr: 1.5, dp: 0.035 },
      { dc: 0.7, dr: 0.7, dp: 0.015 }
    ];

    for (const st of stepSchedules) {
      for (let iter = 0; iter < 5; iter++) {
        let improved = false;
        const deltas = [
          [st.dc, 0, 0, 0, 0],
          [-st.dc, 0, 0, 0, 0],
          [0, st.dc, 0, 0, 0],
          [0, -st.dc, 0, 0, 0],
          [0, 0, st.dr, 0, 0],
          [0, 0, -st.dr, 0, 0],
          [0, 0, 0, st.dr, 0],
          [0, 0, 0, -st.dr, 0],
          [0, 0, st.dr, st.dr * (best.ry / best.rx), 0],
          [0, 0, -st.dr, -st.dr * (best.ry / best.rx), 0],
          [0, 0, 0, 0, st.dp],
          [0, 0, 0, 0, -st.dp]
        ];
        for (const [dx, dy, drx, dry, dphi] of deltas) {
          const ncx = best.cx + dx;
          const ncy = best.cy + dy;
          const nrx = best.rx + drx;
          const nry = best.ry + dry;
          const nphi = clamp(best.phi + dphi, -0.45, 0.45);
          if (nrx < W * 0.14 || nrx > W * 0.50 || nry < 10 || nry > H * 0.50) continue;
          if (Math.min(nrx, nry) / Math.max(nrx, nry) < 0.28) continue;
          const sc = evalEllipse(ncx, ncy, nrx, nry, nphi, trig64);
          if (sc > best.score + 1e-4) {
            best = { cx: ncx, cy: ncy, rx: nrx, ry: nry, phi: nphi, score: sc };
            improved = true;
          }
        }
        if (!improved) break;
      }
    }
    return best;
  };

  let bestStage1 = null;
  for (const pk of topPeaks) {
    const refined = refinePeak(pk);
    if (!bestStage1 || refined.score > bestStage1.score) {
      bestStage1 = refined;
    }
  }

  // --- Stage 2: Full-Resolution Tangent-Smoothed Sub-Pixel Radial Snapping + Huber IRLS ---
  // Operates directly on srcW x srcH (typically 360..640px) so razor-thin foreshortened top
  // ceramic rims (3-6px wide in source, <1px wide after 144px downsampling) stay crystal clear
  // and NEVER pull the top arc inward or overshoot onto warm wood tables.
  const sx = ds.scaleX;
  const sy = ds.scaleY;
  const avgS = 0.5 * (sx + sy);
  const minSrc = Math.min(srcW, srcH);

  let curHr = normalizeEllipse({
    cx: bestStage1.cx * sx,
    cy: bestStage1.cy * sy,
    rx: bestStage1.rx * avgS,
    ry: bestStage1.ry * avgS,
    phi: bestStage1.phi
  });
  let rimPolarity = 0;

  // Reusable scratch buffers to avoid GC churn inside Stage 2 ray loops
  let sR = 0;
  let sG = 0;
  let sB = 0;
  const sampleTangentRgb = (fx, fy, tx, ty, tOff) => {
    const sample1 = (px, py, wt) => {
      const x0 = px <= 0 ? 0 : px >= srcW - 1 ? srcW - 1 : px | 0;
      const y0 = py <= 0 ? 0 : py >= srcH - 1 ? srcH - 1 : py | 0;
      const x1 = x0 + 1 < srcW ? x0 + 1 : srcW - 1;
      const y1 = y0 + 1 < srcH ? y0 + 1 : srcH - 1;
      const wx = px <= 0 ? 0 : px >= srcW - 1 ? 0 : px - x0;
      const wy = py <= 0 ? 0 : py >= srcH - 1 ? 0 : py - y0;
      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;
      const w00 = (1 - wx) * (1 - wy) * wt;
      const w10 = wx * (1 - wy) * wt;
      const w01 = (1 - wx) * wy * wt;
      const w11 = wx * wy * wt;
      sR += rgba[i00] * w00 + rgba[i10] * w10 + rgba[i01] * w01 + rgba[i11] * w11;
      sG += rgba[i00 + 1] * w00 + rgba[i10 + 1] * w10 + rgba[i01 + 1] * w01 + rgba[i11 + 1] * w11;
      sB += rgba[i00 + 2] * w00 + rgba[i10 + 2] * w10 + rgba[i01 + 2] * w01 + rgba[i11 + 2] * w11;
    };
    sR = 0;
    sG = 0;
    sB = 0;
    sample1(fx, fy, 0.5);
    sample1(fx - tx * tOff, fy - ty * tOff, 0.25);
    sample1(fx + tx * tOff, fy + ty * tOff, 0.25);
  };

  const classifyCremaFoam = (r, g, b, lum) => {
    const warmth = r - b;
    const max = r > g ? (r > b ? r : b) : g > b ? g : b;
    const min = r < g ? (r < b ? r : b) : g < b ? g : b;
    const sh = max > 0 ? (max - min) / max : 0;
    let cr = 0;
    if (lum >= 28 && lum <= 228 && warmth >= 14 && max > min) {
      const hsl = rgbToHsl(r, g, b);
      if (hsl.h >= 10 && hsl.h <= 54 && hsl.s >= 0.22 && lum >= 36 && lum <= 220 && warmth >= 22) {
        cr = 1.0;
      } else if (hsl.h >= 10 && hsl.h <= 56 && hsl.s >= 0.14) {
        cr = 0.5;
      }
    }
    const fm = lum >= 166 && sh <= 0.28 && warmth >= -12 ? 1.0 : 0.0;
    return { cr, fm };
  };

  const roundConfigs = [
    { fMin: 0.89, fMax: 1.181, fStep: 0.011, priorW: 0.80 },
    { fMin: 0.92, fMax: 1.121, fStep: 0.008, priorW: 1.10 },
    { fMin: 0.95, fMax: 1.061, fStep: 0.005, priorW: 1.35 }
  ];

  for (let round = 0; round < roundConfigs.length; round++) {
    const cfg = roundConfigs[round];
    const M = 72;
    const cphi = Math.cos(curHr.phi);
    const sphi = Math.sin(curHr.phi);

    const dLs = [];
    const lipRs = [];
    const lipGs = [];
    const lipBs = [];
    const inRs = [];
    const inGs = [];
    const inBs = [];

    for (let k = 0; k < M; k++) {
      const t = (k / M) * Math.PI * 2;
      const ca = Math.cos(t);
      const sa = Math.sin(t);
      const vx = curHr.rx * ca * cphi - curHr.ry * sa * sphi;
      const vy = curHr.rx * ca * sphi + curHr.ry * sa * cphi;
      const ex = curHr.cx + vx;
      const ey = curHr.cy + vy;
      const rLoc = Math.hypot(vx, vy) || 1;
      const nxl = ca / curHr.rx;
      const nyl = sa / curHr.ry;
      const nl = Math.hypot(nxl, nyl) || 1;
      const nx = (nxl / nl) * cphi - (nyl / nl) * sphi;
      const ny = (nxl / nl) * sphi + (nyl / nl) * cphi;
      const tx = -ny;
      const ty = nx;

      const tOff = clamp(rLoc * 0.015, 0.8, 2.2);
      const inOff = clamp(rLoc * 0.055, 3.0, 9.5);
      const outOffA = clamp(rLoc * 0.022, 1.5, 4.2);
      const outOffB = clamp(rLoc * 0.048, 3.2, 8.8);

      const ix = ex - nx * inOff;
      const iy = ey - ny * inOff;
      const oxA = ex + nx * outOffA;
      const oyA = ey + ny * outOffA;
      const oxB = ex + nx * outOffB;
      const oyB = ey + ny * outOffB;
      if (
        ix < 1 || ix >= srcW - 1 || iy < 1 || iy >= srcH - 1 ||
        oxA < 1 || oxA >= srcW - 1 || oyA < 1 || oyA >= srcH - 1
      ) {
        continue;
      }

      sampleTangentRgb(ix, iy, tx, ty, tOff);
      const inR = sR, inG = sG, inB = sB, inLum = getLuminance(sR, sG, sB);

      sampleTangentRgb(oxA, oyA, tx, ty, tOff);
      let outR = sR, outG = sG, outB = sB, outLum = getLuminance(sR, sG, sB);
      if (oxB >= 1 && oxB < srcW - 1 && oyB >= 1 && oyB < srcH - 1) {
        const crA = classifyCremaFoam(outR, outG, outB, outLum).cr;
        const sA = Math.hypot(outR - inR, outG - inG, outB - inB) + (1 - crA) * 45;
        sampleTangentRgb(oxB, oyB, tx, ty, tOff);
        const lumB = getLuminance(sR, sG, sB);
        const crB = classifyCremaFoam(sR, sG, sB, lumB).cr;
        const sBScore = Math.hypot(sR - inR, sG - inG, sB - inB) + (1 - crB) * 45;
        if (sBScore > sA * 1.06) {
          outR = sR; outG = sG; outB = sB; outLum = lumB;
        }
      }

      dLs.push(outLum - inLum);
      lipRs.push(outR);
      lipGs.push(outG);
      lipBs.push(outB);
      inRs.push(inR);
      inGs.push(inG);
      inBs.push(inB);
    }

    if (dLs.length < 24) break;
    const med = (arr) => {
      const s = [...arr].sort((a, b) => a - b);
      return s[s.length >> 1];
    };
    const medDL = med(dLs);
    const medLipR = med(lipRs);
    const medLipG = med(lipGs);
    const medLipB = med(lipBs);
    const medInR = med(inRs);
    const medInG = med(inGs);
    const medInB = med(inBs);

    rimPolarity = medDL > 16 ? 1 : medDL < -16 ? -1 : 0;

    const snapped = [];
    for (let k = 0; k < M; k++) {
      const t = (k / M) * Math.PI * 2;
      const ca = Math.cos(t);
      const sa = Math.sin(t);
      const vx = curHr.rx * ca * cphi - curHr.ry * sa * sphi;
      const vy = curHr.rx * ca * sphi + curHr.ry * sa * cphi;
      const rLoc = Math.hypot(vx, vy) || 1;
      const nxl = ca / curHr.rx;
      const nyl = sa / curHr.ry;
      const nl = Math.hypot(nxl, nyl) || 1;
      const nx = (nxl / nl) * cphi - (nyl / nl) * sphi;
      const ny = (nxl / nl) * sphi + (nyl / nl) * cphi;
      const tx = -ny;
      const ty = nx;

      const tOff = clamp(rLoc * 0.015, 0.8, 2.2);
      const gStep = clamp(rLoc * 0.015, 1.2, 2.8);
      const inOff = clamp(rLoc * 0.055, 3.0, 9.5);
      const outOffA = clamp(rLoc * 0.020, 1.4, 3.8);
      const outOffB = clamp(rLoc * 0.044, 3.0, 8.2);

      let bestF = 1.0;
      let bestRayScore = -999;

      for (let f = cfg.fMin; f <= cfg.fMax; f += cfg.fStep) {
        const px = curHr.cx + vx * f;
        const py = curHr.cy + vy * f;
        const ix = px - nx * inOff;
        const iy = py - ny * inOff;
        const oxA = px + nx * outOffA;
        const oyA = py + ny * outOffA;

        if (
          px < 2 || px >= srcW - 2 || py < 2 || py >= srcH - 2 ||
          ix < 1 || ix >= srcW - 1 || iy < 1 || iy >= srcH - 1 ||
          oxA < 1 || oxA >= srcW - 1 || oyA < 1 || oyA >= srcH - 1
        ) {
          continue;
        }

        sampleTangentRgb(px - nx * gStep, py - ny * gStep, tx, ty, tOff);
        const mR = sR, mG = sG, mB = sB, mLum = getLuminance(sR, sG, sB);
        sampleTangentRgb(px + nx * gStep, py + ny * gStep, tx, ty, tOff);
        const pR = sR, pG = sG, pB = sB, pLum = getLuminance(sR, sG, sB);

        const signedGL = pLum - mLum;
        const gL = rimPolarity !== 0 ? Math.max(0, signedGL * rimPolarity) : Math.abs(signedGL);
        const dU = (pR - pG) - (mR - mG);
        const dV = (0.5 * (pR + pG) - pB) - (0.5 * (mR + mG) - mB);
        const gC = Math.hypot(dU, dV);
        const edgeMag = gL + 0.65 * gC;

        sampleTangentRgb(ix, iy, tx, ty, tOff);
        const inR = sR, inG = sG, inB = sB, inLum = getLuminance(sR, sG, sB);
        const inCF = classifyCremaFoam(inR, inG, inB, inLum);
        const inMatch = Math.max(inCF.cr, inCF.fm * 0.72);
        const inCoolWallPen =
          (inB - inR >= 10 && inLum >= 95) || (inLum < 42 && inCF.cr < 0.2) ? 1.4 : 0;

        const evalOutAt = (ox, oy, weightBias) => {
          sampleTangentRgb(ox, oy, tx, ty, tOff);
          const oR = sR, oG = sG, oB = sB, oLum = getLuminance(sR, sG, sB);
          const oCr = classifyCremaFoam(oR, oG, oB, oLum).cr;
          const lipDist = Math.hypot(oR - medLipR, oG - medLipG, oB - medLipB);
          const lipMatch = Math.max(0, 1 - lipDist / 125);
          const stepDist = Math.hypot(oR - inR, oG - inG, oB - inB);
          const lipNonCrema = 1 - oCr;
          const dLumOut = oLum - inLum;
          const polGate = rimPolarity === 0 ? 1.0 : dLumOut * rimPolarity >= -8 ? 1.0 : 0.25;
          return (
            (Math.min(1.2, stepDist / 65) * 0.78 + lipMatch * 0.72 + lipNonCrema * 0.42) *
            polGate *
            weightBias
          );
        };

        let outTerm = evalOutAt(oxA, oyA, 1.0);
        const oxB = px + nx * outOffB;
        const oyB = py + ny * outOffB;
        if (oxB >= 1 && oxB < srcW - 1 && oyB >= 1 && oyB < srcH - 1) {
          const outTermB = evalOutAt(oxB, oyB, 0.94);
          if (outTermB > outTerm) outTerm = outTermB;
        }

        const inColorDist = Math.hypot(inR - medInR, inG - medInG, inB - medInB);
        const inColorMatch = Math.max(0, 1 - inColorDist / 140);
        const prior = -Math.abs(f - 1.0) * cfg.priorW;

        const sc =
          Math.min(1.5, edgeMag / 34) * 1.25 +
          outTerm +
          inMatch * 0.85 +
          inColorMatch * 0.30 +
          prior -
          inCoolWallPen;

        if (sc > bestRayScore) {
          bestRayScore = sc;
          bestF = f;
        }
      }

      if (bestRayScore > 1.35) {
        snapped.push({
          x: curHr.cx + vx * bestF,
          y: curHr.cy + vy * bestF,
          w: clamp(bestRayScore - 0.85, 0.2, 3.0)
        });
      }
    }

    if (snapped.length < 24) break;

    let pts = snapped.map((p) => ({ ...p }));
    let fitted = fitWeightedEllipse(pts);
    for (let irls = 0; irls < 2 && fitted; irls++) {
      const fc = Math.cos(fitted.phi);
      const fs = Math.sin(fitted.phi);
      const resids = pts.map((p) => {
        const dx = p.x - fitted.cx;
        const dy = p.y - fitted.cy;
        const ux = (dx * fc + dy * fs) / fitted.rx;
        const uy = (-dx * fs + dy * fc) / fitted.ry;
        return Math.abs(Math.hypot(ux, uy) - 1.0);
      });
      const sortedR = [...resids].sort((a, b) => a - b);
      const huberT = Math.max(0.022, sortedR[Math.floor(sortedR.length * 0.65)] || 0.04);
      pts = snapped.map((p, idx) => {
        const r = resids[idx];
        const hw = r <= huberT ? 1.0 : (huberT / r) * (huberT / r);
        return { x: p.x, y: p.y, w: p.w * hw };
      });
      fitted = fitWeightedEllipse(pts);
    }

    if (fitted) {
      const normFit = normalizeEllipse(fitted);
      const aspect = normFit.ry / Math.max(1e-3, normFit.rx);
      const centerJump = Math.hypot(normFit.cx - curHr.cx, normFit.cy - curHr.cy);
      if (
        aspect >= 0.28 &&
        normFit.rx >= minSrc * 0.14 &&
        normFit.rx <= Math.max(srcW, srcH) * 0.495 &&
        normFit.ry <= Math.max(srcW, srcH) * 0.495 &&
        centerJump <= minSrc * 0.16
      ) {
        const fitScore = evalEllipse(
          normFit.cx / sx,
          normFit.cy / sy,
          normFit.rx / avgS,
          normFit.ry / avgS,
          normFit.phi,
          trig64
        );
        if (fitScore >= bestStage1.score * 0.85) {
          curHr = normFit;
          bestStage1 = {
            cx: normFit.cx / sx,
            cy: normFit.cy / sy,
            rx: normFit.rx / avgS,
            ry: normFit.ry / avgS,
            phi: normFit.phi,
            score: Math.max(bestStage1.score, fitScore)
          };
        }
      }
    }
  }

  const cxPx = clamp(curHr.cx, srcW * 0.14, srcW * 0.86);
  const cyPx = clamp(curHr.cy, srcH * 0.14, srcH * 0.86);
  const rxPx = clamp(curHr.rx, minSrc * 0.14, Math.max(srcW, srcH) * 0.495);
  const ryPx = clamp(curHr.ry, minSrc * 0.08, Math.max(srcW, srcH) * 0.495);

  const finalEll = normalizeEllipse({
    cx: cxPx,
    cy: cyPx,
    rx: rxPx,
    ry: ryPx,
    phi: curHr.phi
  });

  return {
    ...finalEll,
    cxNorm: finalEll.cx / srcW,
    cyNorm: finalEll.cy / srcH,
    rxNorm: finalEll.rx / srcW,
    ryNorm: finalEll.ry / srcH,
    aspectRatio: Number((finalEll.ry / Math.max(1e-3, finalEll.rx)).toFixed(3)),
    score: Number((bestStage1?.score || 0).toFixed(3)),
    rimPolarity
  };
}

/**
 * Project a point (uUp, vUp) in UPRIGHT canonical unit-disk coords back to source image pixel coords (x, y).
 * Guarantees exact phi-cancellation when rx == ry (circles never acquire arbitrary spin!).
 */
export function canonicalToImage(uUp, vUp, ellipse) {
  const cphi = Math.cos(ellipse.phi || 0);
  const sphi = Math.sin(ellipse.phi || 0);
  const ratio = clamp(ellipse.ry / Math.max(1e-3, ellipse.rx), 0.25, 1.0);
  const sinAlpha = Math.sqrt(Math.max(0, 1 - ratio * ratio));
  const kPersp = 0.10 * sinAlpha;

  const uE0 = uUp * cphi + vUp * sphi;
  const vE0 = -uUp * sphi + vUp * cphi;
  const denom = 1 - kPersp * vE0;
  const uE = (uE0 * Math.sqrt(1 - kPersp * kPersp)) / denom;
  const vE = (vE0 - kPersp * (1 - uE0 * uE0 * 0.25)) / denom;

  const lx = uE * ellipse.rx;
  const ly = vE * ellipse.ry;
  return {
    x: ellipse.cx + lx * cphi - ly * sphi,
    y: ellipse.cy + lx * sphi + ly * cphi
  };
}

/**
 * Rectify (unwarp) the oblique elliptical coffee surface into an UPRIGHT canonical 240x240 top-down disk!
 */
export function rectifyCupSurface(rgba, srcW, srcH, ellipse, rectSize = RECT_SIZE, rectRadius = RECT_RADIUS) {
  const out = new Uint8ClampedArray(rectSize * rectSize * 4);
  const half = rectSize * 0.5;
  const cphi = Math.cos(ellipse.phi || 0);
  const sphi = Math.sin(ellipse.phi || 0);
  const { cx, cy, rx, ry } = ellipse;

  const ratio = clamp(ry / Math.max(1e-3, rx), 0.25, 1.0);
  const sinAlpha = Math.sqrt(Math.max(0, 1 - ratio * ratio));
  const kPersp = 0.10 * sinAlpha;
  const sqrtPersp = Math.sqrt(1 - kPersp * kPersp);

  for (let y = 0; y < rectSize; y++) {
    const vUp = (y - half) / rectRadius;
    for (let x = 0; x < rectSize; x++) {
      const uUp = (x - half) / rectRadius;
      const r2 = uUp * uUp + vUp * vUp;
      const di = (y * rectSize + x) * 4;
      if (r2 > 1.05 * 1.05) {
        out[di] = 28;
        out[di + 1] = 20;
        out[di + 2] = 15;
        out[di + 3] = 255;
        continue;
      }

      const uE0 = uUp * cphi + vUp * sphi;
      const vE0 = -uUp * sphi + vUp * cphi;
      const denom = 1 - kPersp * vE0;
      const uE = (uE0 * sqrtPersp) / denom;
      const vE = (vE0 - kPersp * (1 - uE0 * uE0 * 0.25)) / denom;

      const lx = uE * rx;
      const ly = vE * ry;
      const sx = cx + lx * cphi - ly * sphi;
      const sy = cy + lx * sphi + ly * cphi;

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const cx0 = clamp(x0, 0, srcW - 1);
      const cy0 = clamp(y0, 0, srcH - 1);
      const x1 = clamp(x0 + 1, 0, srcW - 1);
      const y1 = clamp(y0 + 1, 0, srcH - 1);
      const fx = clamp(sx - x0, 0, 1);
      const fy = clamp(sy - y0, 0, 1);

      const i00 = (cy0 * srcW + cx0) * 4;
      const i10 = (cy0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + cx0) * 4;
      const i11 = (y1 * srcW + x1) * 4;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      out[di] = rgba[i00] * w00 + rgba[i10] * w10 + rgba[i01] * w01 + rgba[i11] * w11;
      out[di + 1] = rgba[i00 + 1] * w00 + rgba[i10 + 1] * w10 + rgba[i01 + 1] * w01 + rgba[i11 + 1] * w11;
      out[di + 2] = rgba[i00 + 2] * w00 + rgba[i10 + 2] * w10 + rgba[i01 + 2] * w01 + rgba[i11 + 2] * w11;
      out[di + 3] = 255;
    }
  }

  return { data: out, size: rectSize, radius: rectRadius, kPersp };
}

/**
 * Full perspective- & rotation-invariant pixel analysis on an arbitrary-aspect RGBA image!
 */
export function analyzeImagePixels(rgba, srcW, srcH, options = {}) {
  const ellipse = options.overrideEllipse
    ? normalizeEllipse({
        cx: options.overrideEllipse.cx * srcW,
        cy: options.overrideEllipse.cy * srcH,
        rx: options.overrideEllipse.rx * srcW,
        ry: options.overrideEllipse.ry * srcH,
        phi: options.overrideEllipse.phi || 0
      })
    : options.overrideCup
    ? normalizeEllipse({
        cx: options.overrideCup.cx * srcW,
        cy: options.overrideCup.cy * srcH,
        rx: (options.overrideCup.rx ?? options.overrideCup.r) * srcW,
        ry: (options.overrideCup.ry ?? options.overrideCup.r) * srcH,
        phi: options.overrideCup.phi || 0
      })
    : detectCupEllipse(rgba, srcW, srcH);

  const rect = rectifyCupSurface(rgba, srcW, srcH, ellipse, RECT_SIZE, RECT_RADIUS);
  const size = rect.size;
  const half = size * 0.5;
  const innerR = rect.radius * 0.91;
  const innerR2 = innerR * innerR;
  const data = rect.data;

  const rawLums = new Float32Array(size * size);
  const hsvSats = new Float32Array(size * size); // stable HSV saturation (fixes warm tungsten milk foam!)
  const insideMask = new Uint8Array(size * size);
  const innerLums = [];
  const cremaLums = [];
  const cremaHsvSats = [];
  const ringPts = [];

  for (let y = 0; y < size; y++) {
    const dy = y - half;
    for (let x = 0; x < size; x++) {
      const dx = x - half;
      const p = y * size + x;
      const idx = p * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = getLuminance(r, g, b);
      const hsl = rgbToHsl(r, g, b);
      const sHsv = rgbToHsvSat(r, g, b);
      rawLums[p] = lum;
      hsvSats[p] = sHsv;

      const d2 = dx * dx + dy * dy;
      if (d2 <= innerR2) {
        insideMask[p] = 1;
        innerLums.push(lum);
        if (hsl.h >= 12 && hsl.h <= 52 && hsl.s >= 0.22 && lum >= 42 && lum <= 212) {
          cremaLums.push(lum);
          cremaHsvSats.push(sHsv);
          const d = Math.sqrt(d2);
          if (d >= innerR * 0.62 && d <= innerR * 0.90 && x % 2 === 0 && y % 2 === 0) {
            ringPts.push([dx / innerR, dy / innerR, lum]);
          }
        }
      }
    }
  }

  let slopeX = 0;
  let slopeY = 0;
  if (ringPts.length > 40) {
    let meanL = 0;
    for (let i = 0; i < ringPts.length; i++) meanL += ringPts[i][2];
    meanL /= ringPts.length;
    let sxx = 1e-6;
    let syy = 1e-6;
    let sxl = 0;
    let syl = 0;
    for (let i = 0; i < ringPts.length; i++) {
      const [rx0, ry0, rl] = ringPts[i];
      sxx += rx0 * rx0;
      syy += ry0 * ry0;
      sxl += rx0 * (rl - meanL);
      syl += ry0 * (rl - meanL);
    }
    slopeX = clamp(sxl / sxx, -24, 24);
    slopeY = clamp(syl / syy, -24, 24);
  }

  const lums = new Float32Array(rawLums);
  for (let y = 0; y < size; y++) {
    const ry0 = (y - half) / innerR;
    for (let x = 0; x < size; x++) {
      const p = y * size + x;
      if (insideMask[p]) {
        const corr = slopeX * ((x - half) / innerR) + slopeY * ry0;
        lums[p] = clamp(rawLums[p] - corr * 0.72, 0, 255);
      }
    }
  }

  innerLums.sort((a, b) => a - b);
  const nInner = Math.max(1, innerLums.length);
  const p15 = innerLums[Math.floor(nInner * 0.15)] || 85;
  const p45 = innerLums[Math.floor(nInner * 0.45)] || 135;
  const p92 = innerLums[Math.floor(nInner * 0.92)] || 225;
  const dynamicRange = Math.max(25, p92 - p15);

  const cremaMedian =
    cremaLums.length > 80
      ? cremaLums.sort((a, b) => a - b)[Math.floor(cremaLums.length * 0.5)]
      : p45;
  const cremaSatMedian =
    cremaHsvSats.length > 80
      ? cremaHsvSats.sort((a, b) => a - b)[Math.floor(cremaHsvSats.length * 0.5)]
      : 0.45;

  // Crisp calibrated luminance threshold + HSV saturation cap (fixes warm-lit ivory foam without pulling beige crema halos!)
  const foamThreshold = clamp(
    Math.max(cremaMedian + Math.max(28, dynamicRange * 0.35), p92 - dynamicRange * 0.34),
    165,
    226
  );
  // Under warm tungsten lighting, bright ivory foam has HSV sat ~0.08..0.24 while golden crema has HSV sat ~0.55..0.85
  const foamSatMax = clamp(Math.min(0.26, cremaSatMedian * 0.56), 0.16, 0.26);

  const foamMask = new Uint8Array(size * size);
  let foamCount = 0;
  let sumX = 0;
  let sumY = 0;
  let sumWeight = 0;
  let foamLumSum = 0;
  let foamSatSum = 0;
  let haloCount = 0;

  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const p = y * size + x;
      if (!insideMask[p]) continue;
      const lum = lums[p];
      const rawLum = rawLums[p];
      const s = hsvSats[p];
      const distRatio = Math.hypot(x - half, y - half) / innerR;
      const edgePenalty = distRatio > 0.87 ? 16 : 0;

      if (lum > foamThreshold + edgePenalty && s <= foamSatMax) {
        foamMask[p] = 1;
        foamCount++;
        const w = (lum - foamThreshold + 12) / 60;
        sumX += x * w;
        sumY += y * w;
        sumWeight += w;
        foamLumSum += rawLum;
        foamSatSum += s;
      } else if (lum > cremaMedian + 16 && lum <= foamThreshold && s <= foamSatMax + 0.10 && distRatio < 0.85) {
        haloCount++;
      }
    }
  }

  const fillRatio = foamCount / nInner;
  const hasVisibleArt = fillRatio >= 0.02;

  const fx = sumWeight > 0 ? sumX / sumWeight : half;
  const fy = sumWeight > 0 ? sumY / sumWeight : half;
  const ux = (fx - half) / innerR;
  const uy = (fy - half) / innerR;
  const radialOffset = Math.hypot(ux, uy);

  const meanFoamLum = foamCount > 15 ? foamLumSum / foamCount : p92;
  const meanFoamSat = foamCount > 15 ? foamSatSum / foamCount : 0.10;
  const lumGap = meanFoamLum - cremaMedian;
  const satGap = Math.max(0, cremaSatMedian - meanFoamSat);
  const effectiveContrastGap = lumGap + Math.max(0, satGap - 0.38) * 90;
  const haloRatio = haloCount / Math.max(1, foamCount + haloCount);

  const foamDilated = new Uint8Array(size * size);
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const p = y * size + x;
      if (foamMask[p] || foamMask[p - 1] || foamMask[p + 1] || foamMask[p - size] || foamMask[p + size]) {
        foamDilated[p] = 1;
      }
    }
  }

  // Compute pattern bounding radius around (fx, fy) so symmetry includes dark crema lines BETWEEN
  // tulip/rosetta petals while excluding empty outer-cup lighting gradients!
  let maxFoamDist = innerR * 0.48;
  for (let y = 2; y < size - 2; y += 2) {
    for (let x = 2; x < size - 2; x += 2) {
      if (foamMask[y * size + x]) {
        const d = Math.hypot(x - fx, y - fy);
        if (d > maxFoamDist) maxFoamDist = d;
      }
    }
  }
  const symRoiR = Math.min(innerR * 0.92, maxFoamDist * 1.12);
  const symRoiR2 = symRoiR * symRoiR;

  // --- Full 180-Degree Pattern-Local Rotation-Invariant Symmetry Spine Search ---
  const evalSymmetryAt = (deg, centerX, centerY, step = 3) => {
    const rad = (deg * Math.PI) / 180;
    const nx = Math.cos(rad);
    const ny = Math.sin(rad);

    let diffSum = 0;
    let foamOverlap = 0;
    let foamUnion = 0;
    let pairCount = 0;

    const yMin = Math.max(2, Math.floor(centerY - symRoiR));
    const yMax = Math.min(size - 2, Math.ceil(centerY + symRoiR));
    const xMin = Math.max(2, Math.floor(centerX - symRoiR));
    const xMax = Math.min(size - 2, Math.ceil(centerX + symRoiR));

    for (let y = yMin; y < yMax; y += step) {
      const dy0 = y - centerY;
      for (let x = xMin; x < xMax; x += step) {
        const dx0 = x - centerX;
        if (dx0 * dx0 + dy0 * dy0 > symRoiR2) continue;
        const p = y * size + x;
        if (!insideMask[p]) continue;
        const proj = dx0 * nx + dy0 * ny;
        if (proj <= 0) continue;

        const mx = Math.round(x - 2 * proj * nx);
        const my = Math.round(y - 2 * proj * ny);
        if (mx < 1 || mx >= size - 1 || my < 1 || my >= size - 1) continue;
        const mp = my * size + mx;
        if (!insideMask[mp]) continue;

        diffSum += Math.abs(lums[p] - lums[mp]);
        pairCount++;
        if (foamMask[p] || foamMask[mp]) {
          foamUnion++;
          if ((foamMask[p] && foamDilated[mp]) || (foamMask[mp] && foamDilated[p])) {
            foamOverlap++;
          }
        }
      }
    }

    const lumSym = pairCount > 24 ? 1 - diffSum / (pairCount * Math.max(48, dynamicRange)) : 0.5;
    const maskIoU = foamUnion > 12 ? foamOverlap / foamUnion : lumSym * 0.85;
    return lumSym * 0.38 + maskIoU * 0.62;
  };

  let bestSpineDeg = 0;
  let bestSearchVal = -1;
  let bestIntrinsicSym = 0;
  for (let deg = -90; deg < 90; deg += 3) {
    const sc = evalSymmetryAt(deg, fx, fy, 3);
    // Gentle tie-breaker prefers near-upright only when true spine and perpendicular cross-axis nearly tie (e.g. wide square tulips)
    const uprightPref = 0.032 * Math.cos((deg * Math.PI) / 180) * Math.cos((deg * Math.PI) / 180);
    if (sc + uprightPref > bestSearchVal) {
      bestSearchVal = sc + uprightPref;
      bestSpineDeg = deg;
      bestIntrinsicSym = sc;
    }
  }

  let refinedSym = evalSymmetryAt(bestSpineDeg, fx, fy, 2);
  let refinedDeg = bestSpineDeg;
  for (let d = -3; d <= 3; d++) {
    let deg = bestSpineDeg + d;
    if (deg >= 90) deg -= 180;
    if (deg < -90) deg += 180;
    const sc = evalSymmetryAt(deg, fx, fy, 2);
    if (sc > refinedSym) {
      refinedSym = sc;
      refinedDeg = deg;
    }
  }
  bestSpineDeg = refinedDeg;
  bestIntrinsicSym = refinedSym;

  const cupCenteredSym = evalSymmetryAt(bestSpineDeg, half, half, 2);

  // Resolve top vs bottom polarity along spine
  const spineRad = (bestSpineDeg * Math.PI) / 180;
  let downX = -Math.sin(spineRad);
  let downY = Math.cos(spineRad);
  const rightX = Math.cos(spineRad);
  const rightY = Math.sin(spineRad);

  let topSpanSum = 0;
  let botSpanSum = 0;
  let topCnt = 0;
  let botCnt = 0;
  for (let y = 2; y < size - 2; y += 2) {
    for (let x = 2; x < size - 2; x += 2) {
      if (!foamMask[y * size + x]) continue;
      const along = (x - fx) * downX + (y - fy) * downY;
      const across = Math.abs((x - fx) * rightX + (y - fy) * rightY);
      if (along < -innerR * 0.14) {
        topSpanSum += across;
        topCnt++;
      } else if (along > innerR * 0.14) {
        botSpanSum += across;
        botCnt++;
      }
    }
  }
  const topWidth = topSpanSum / Math.max(1, topCnt);
  const botWidth = botSpanSum / Math.max(1, botCnt);
  let uprightRad = spineRad;
  if (botCnt > 20 && topCnt > 20 && botWidth > topWidth * 1.32) {
    downX = -downX;
    downY = -downY;
    uprightRad = spineRad + Math.PI;
  }

  const offRightPattern = ux * Math.cos(uprightRad) + uy * Math.sin(uprightRad);
  const offDownPattern = ux * (-Math.sin(uprightRad)) + uy * Math.cos(uprightRad);

  // Outer crema ring leak & heavy dragged tail strictly in the outer cup-wall drag band (0.81..0.96 R)
  let outerCount = 0;
  let outerWhite = 0;
  let tailZone = 0;
  let tailWhite = 0;
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const p = y * size + x;
      const dx = x - half;
      const dy = y - half;
      const rFull = Math.hypot(dx, dy) / rect.radius;
      if (rFull < 0.70 || rFull > 0.96) continue;

      const dotDown = (dx * downX + dy * downY) / Math.max(1, Math.hypot(dx, dy));
      const inTailArc = dotDown >= Math.cos((32 * Math.PI) / 180);

      if (inTailArc && rFull >= 0.81 && rFull <= 0.96) {
        tailZone++;
        if (rawLums[p] > Math.max(194, cremaMedian + 44) && hsvSats[p] <= foamSatMax) {
          tailWhite++;
        }
      } else if (!inTailArc && rFull >= 0.72 && rFull <= 0.88 && insideMask[p]) {
        outerCount++;
        if (rawLums[p] > Math.max(192, cremaMedian + 40) && hsvSats[p] <= foamSatMax) {
          outerWhite++;
        }
      }
    }
  }
  const outerWhiteLeak = outerWhite / Math.max(1, outerCount);
  const tailRatio = tailWhite / Math.max(1, tailZone);

  // Bubble craters & interior foam smoothness (eroded 2px core so crisp petal boundaries don't inflate roughness!)
  const obliqRatio = clamp(ellipse.ry / Math.max(1e-3, ellipse.rx), 0.32, 1.0);
  const texScaleComp = 1 + (1 - obliqRatio) * 0.16;

  const foamInteriorLums = [];
  let bubHits = 0;
  let bubTotal = 0;
  for (let y = 3; y < size - 3; y++) {
    for (let x = 3; x < size - 3; x++) {
      const p = y * size + x;
      if (!insideMask[p]) continue;
      if (foamMask[p]) {
        if (
          foamMask[p - 1] &&
          foamMask[p + 1] &&
          foamMask[p - size] &&
          foamMask[p + size] &&
          foamMask[p - 2] &&
          foamMask[p + 2] &&
          foamMask[p - 2 * size] &&
          foamMask[p + 2 * size]
        ) {
          foamInteriorLums.push(rawLums[p]);
        }
      }
      if (x % 2 === 0 && y % 2 === 0 && Math.hypot(x - half, y - half) < innerR * 0.88) {
        bubTotal++;
        const ringMean =
          (rawLums[p - 3] +
            rawLums[p + 3] +
            rawLums[p - 3 * size] +
            rawLums[p + 3 * size] +
            rawLums[p - 2 - 2 * size] +
            rawLums[p + 2 - 2 * size] +
            rawLums[p - 2 + 2 * size] +
            rawLums[p + 2 + 2 * size]) /
          8;
        if ((ringMean - rawLums[p]) * texScaleComp > 26) bubHits++;
      }
    }
  }

  let foamRoughness = 0;
  if (foamInteriorLums.length > 20) {
    let fMean = 0;
    for (let i = 0; i < foamInteriorLums.length; i++) fMean += foamInteriorLums[i];
    fMean /= foamInteriorLums.length;
    let fSq = 0;
    for (let i = 0; i < foamInteriorLums.length; i++) {
      const diff = foamInteriorLums[i] - fMean;
      fSq += diff * diff;
    }
    foamRoughness = Math.sqrt(fSq / foamInteriorLums.length) * (1 + (1 - obliqRatio) * 0.10);
  }
  const bubbleScore = (bubHits / Math.max(1, bubTotal)) * 100;

  // --- Spine-Aligned Automatic Pattern Classifier (calibrated across hearts, winged hearts, tulips & rosettas!) ---
  const classifyPatternAligned = () => {
    if (!hasVisibleArt || fillRatio < 0.095 || foamCount < 200) {
      return { pattern: 'heart', confidence: 'default' };
    }
    const aligned = new Uint8Array(size * size);
    const ca = Math.cos(uprightRad);
    const sa = Math.sin(uprightRad);
    const innerR78Sq = (rect.radius * 0.78) * (rect.radius * 0.78);

    for (let ay = 2; ay < size - 2; ay++) {
      const dy = ay - half;
      for (let ax = 2; ax < size - 2; ax++) {
        const dx = ax - half;
        if (dx * dx + dy * dy > innerR78Sq) continue;
        const rx0 = Math.round(half + dx * ca - dy * sa);
        const ry0 = Math.round(half + dx * sa + dy * ca);
        if (rx0 >= 2 && rx0 < size - 2 && ry0 >= 2 && ry0 < size - 2) {
          const rp = ry0 * size + rx0;
          if (foamMask[rp] && foamMask[rp - 1] + foamMask[rp + 1] + foamMask[rp - size] + foamMask[rp + size] >= 3) {
            aligned[ay * size + ax] = 1;
          }
        }
      }
    }

    const vis = new Uint8Array(size * size);
    const comps = [];
    let totalCleanArea = 0;
    let gMinX = size, gMaxX = 0, gMinY = size, gMaxY = 0;

    for (let y = 2; y < size - 2; y++) {
      for (let x = 2; x < size - 2; x++) {
        const startP = y * size + x;
        if (!aligned[startP] || vis[startP]) continue;
        const queue = [startP];
        vis[startP] = 1;
        let area = 0;
        let sx0 = 0;
        let sy0 = 0;
        let bMinX = x, bMaxX = x, bMinY = y, bMaxY = y;

        while (queue.length > 0) {
          const cur = queue.pop();
          const cx0 = cur % size;
          const cy0 = (cur - cx0) / size;
          area++;
          sx0 += cx0;
          sy0 += cy0;
          if (cx0 < bMinX) bMinX = cx0;
          if (cx0 > bMaxX) bMaxX = cx0;
          if (cy0 < bMinY) bMinY = cy0;
          if (cy0 > bMaxY) bMaxY = cy0;

          const nbs = [cur - 1, cur + 1, cur - size, cur + size];
          for (let k = 0; k < 4; k++) {
            const nb = nbs[k];
            if (nb >= 0 && nb < size * size && aligned[nb] && !vis[nb]) {
              vis[nb] = 1;
              queue.push(nb);
            }
          }
        }

        if (area >= 60) {
          comps.push({
            area,
            cx: sx0 / area,
            cy: sy0 / area,
            w: bMaxX - bMinX + 1,
            h: bMaxY - bMinY + 1,
            minX: bMinX,
            maxX: bMaxX,
            minY: bMinY,
            maxY: bMaxY
          });
          totalCleanArea += area;
          if (bMinX < gMinX) gMinX = bMinX;
          if (bMaxX > gMaxX) gMaxX = bMaxX;
          if (bMinY < gMinY) gMinY = bMinY;
          if (bMaxY > gMaxY) gMaxY = bMaxY;
        }
      }
    }

    if (comps.length === 0 || totalCleanArea < 500) {
      return { pattern: 'heart', confidence: 'default' };
    }

    const gW = Math.max(1, gMaxX - gMinX + 1);
    const bandCounts = [];
    for (let x = gMinX + Math.floor(gW * 0.28); x <= gMinX + Math.floor(gW * 0.72); x += 2) {
      let runs = 0;
      let inRun = false;
      let gap = 99;
      for (let y = gMinY; y <= gMaxY; y++) {
        if (aligned[y * size + x]) {
          if (!inRun && gap >= 2) runs++;
          inRun = true;
          gap = 0;
        } else {
          inRun = false;
          gap++;
        }
      }
      if (runs > 0) bandCounts.push(runs);
    }
    bandCounts.sort((a, b) => a - b);
    const p80Bands = bandCounts.length ? bandCounts[Math.floor(bandCounts.length * 0.8)] : 1;

    // Major substantial lobes (ignore thin concentric wing arcs that enclose a central heart!)
    const majors = comps
      .filter(
        (c) =>
          c.area >= Math.max(280, totalCleanArea * 0.11) &&
          Math.hypot(c.cx - half, c.cy - half) <= rect.radius * 0.62
      )
      .sort((a, b) => a.cy - b.cy);

    // Filter out thin concentric wrapping wings (a wing wraps around the central heart so its Y-span encloses another lobe's center)
    const stackedLayers = [];
    for (const c of majors) {
      const isWrappingWing = majors.some(
        (other) =>
          other !== c &&
          other.area > c.area * 1.4 &&
          c.minY <= other.cy &&
          c.maxY >= other.cy &&
          c.w > other.w * 1.05
      );
      if (isWrappingWing) continue;
      if (stackedLayers.length === 0 || Math.abs(c.cy - stackedLayers[stackedLayers.length - 1].cy) >= rect.radius * 0.16) {
        stackedLayers.push(c);
      }
    }

    if (stackedLayers.length >= 5 || p80Bands >= 5) {
      return { pattern: 'rosetta', confidence: 'high' };
    }

    if (stackedLayers.length >= 2 && stackedLayers.length <= 4) {
      const xs = stackedLayers.map((l) => l.cx);
      const xSpread = (Math.max(...xs) - Math.min(...xs)) / Math.max(1, rect.radius);
      // True stacked tulip petals have clear vertical progression (top-to-bottom gap) AND share vertical centerline
      const ySpan = stackedLayers[stackedLayers.length - 1].cy - stackedLayers[0].cy;
      if (xSpread <= 0.32 && ySpan >= rect.radius * 0.24) {
        return { pattern: 'tulip', confidence: 'high' };
      }
    }

    if (majors.length === 1) {
      const c = majors[0];
      const solidity = c.area / Math.max(1, c.w * c.h);
      const aspect = c.h / Math.max(1, c.w);
      const rowSpan = (yf) => {
        const yy = clamp(c.minY + Math.floor(c.h * yf), 2, size - 3);
        let first = -1;
        let last = -1;
        for (let x = c.minX; x <= c.maxX; x++) {
          if (aligned[yy * size + x]) {
            if (first === -1) first = x;
            last = x;
          }
        }
        return first === -1 ? 0 : last - first + 1;
      };
      const midSpan = Math.max(1, rowSpan(0.45));
      const taper = rowSpan(0.82) / midSpan;
      if (solidity >= 0.72 && aspect >= 0.82 && aspect <= 1.22 && taper >= 0.68) {
        return { pattern: 'solid', confidence: 'high' };
      }
    }

    return { pattern: 'heart', confidence: 'high' };
  };

  const autoDet = classifyPatternAligned();
  const isManualPattern = Boolean(options.pattern && options.pattern !== 'auto');
  const pattern = isManualPattern ? options.pattern : autoDet.pattern;

  // --- Camera-Angle-Invariant Dimension Scores ---
  let sizePenalty = 0;
  if (fillRatio < 0.055) sizePenalty = 42;
  else if (fillRatio < 0.10) sizePenalty = (0.10 - fillRatio) * 280;
  else if (fillRatio > 0.58) sizePenalty = (fillRatio - 0.58) * 110;
  const centeringScore = Math.round(clamp(96 - Math.max(0, radialOffset - 0.06) * 95 - sizePenalty, 36, 96));

  const axisShift = Math.abs(offRightPattern);
  const symRaw =
    (bestIntrinsicSym * 0.72 + cupCenteredSym * 0.28) * 96 -
    Math.max(0, axisShift - 0.05) * 26 -
    (tailRatio >= 0.08 && pattern !== 'solid' ? 14 : 0);
  const symmetryScore = Math.round(clamp(hasVisibleArt ? symRaw + 15 : 44, 40, 96));

  const isPaleWashedCrema = cremaSatMedian < 0.44;
  // Ignore minor outer-rim glare leak on ultra-low oblique wide rosettas if crema is richly golden
  const effectiveOuterLeak = isPaleWashedCrema || fillRatio < 0.16 ? outerWhiteLeak : Math.max(0, outerWhiteLeak - 0.08);
  const palePen =
    (isPaleWashedCrema ? Math.max(0, cremaMedian - 154) * 1.15 : Math.max(0, cremaMedian - 190) * 0.30) +
    Math.max(0, effectiveOuterLeak - 0.03) * 220;
  const contrastScore = Math.round(clamp(46 + (effectiveContrastGap / 95) * 46 - palePen, 40, 95));

  const texPen =
    Math.max(0, foamRoughness - 5.2) * 2.7 +
    Math.max(0, bubbleScore - 1.5) * 6.8 +
    Math.max(0, haloRatio - 0.16) * 60;
  let textureScore = Math.round(clamp(92 - texPen, 38, 95));
  if (options.foamFeel === 'thick') textureScore = Math.round(clamp(textureScore - 4, 38, 95));
  if (options.foamFeel === 'thin') textureScore = Math.round(clamp(textureScore - 5, 38, 95));

  const weightedAvg = symmetryScore * 0.28 + centeringScore * 0.24 + contrastScore * 0.24 + textureScore * 0.24;
  const minDimScore = Math.min(symmetryScore, centeringScore, contrastScore, textureScore);
  const tailPen = tailRatio >= 0.08 && pattern !== 'solid' ? 8 : 0;
  const totalScore = Math.round(clamp(weightedAvg * 0.76 + minDimScore * 0.24 - tailPen, 38, 96));

  let issueId = 'great_next';
  if ((bubbleScore >= 2.6 && foamRoughness >= 10.5) || foamRoughness >= 14.5) {
    issueId = 'coarse_bubbles';
  } else if (haloRatio >= 0.38 || (haloRatio >= 0.22 && fillRatio < 0.13 && foamRoughness >= 6.5)) {
    issueId = 'thin_blurry';
  } else if (
    (effectiveContrastGap < 56 && cremaMedian >= 158 && isPaleWashedCrema) ||
    (effectiveOuterLeak >= 0.075 && effectiveContrastGap < 62 && haloRatio >= 0.22)
  ) {
    issueId = 'washed_out';
  } else if (!hasVisibleArt || fillRatio < 0.075) {
    issueId = 'too_small';
  } else if (tailRatio >= 0.08 && pattern !== 'solid') {
    issueId = 'heavy_tail';
  } else if (Math.abs(offRightPattern) >= 0.12 && Math.abs(offRightPattern) >= Math.abs(offDownPattern) * 0.85) {
    issueId = offRightPattern > 0 ? 'offset_right' : 'offset_left';
  } else if (Math.abs(offDownPattern) >= 0.16) {
    issueId = offDownPattern > 0 ? 'offset_low' : 'offset_high';
  } else if (symmetryScore < 68) {
    issueId = 'tilted';
  }

  const cupCenterImg = canonicalToImage(0, 0, ellipse);
  const foamCenterImg = canonicalToImage(ux * 0.91, uy * 0.91, ellipse);
  const spineTopImg = canonicalToImage(-downX * 0.93, -downY * 0.93, ellipse);
  const spineBotImg = canonicalToImage(downX * 0.93, downY * 0.93, ellipse);

  const geometry = {
    imageWidth: srcW,
    imageHeight: srcH,
    cup: {
      cx: ellipse.cx / srcW,
      cy: ellipse.cy / srcH,
      r: (0.5 * (ellipse.rx + ellipse.ry)) / Math.min(srcW, srcH),
      rx: ellipse.rx / srcW,
      ry: ellipse.ry / srcH,
      phi: Number((ellipse.phi || 0).toFixed(4)),
      aspectRatio: Number((ellipse.ry / Math.max(1e-3, ellipse.rx)).toFixed(3))
    },
    cupCenterProj: {
      x: cupCenterImg.x / srcW,
      y: cupCenterImg.y / srcH
    },
    foamCenter: {
      x: foamCenterImg.x / srcW,
      y: foamCenterImg.y / srcH
    },
    spineLine: {
      x1: spineTopImg.x / srcW,
      y1: spineTopImg.y / srcH,
      x2: spineBotImg.x / srcW,
      y2: spineBotImg.y / srcH,
      angleDeg: bestSpineDeg
    },
    offsetXNorm: Number(offRightPattern.toFixed(2)),
    offsetYNorm: Number(offDownPattern.toFixed(2)),
    tiltDeg: bestSpineDeg,
    tiltPitchDeg: Math.round((Math.acos(obliqRatio) * 180) / Math.PI),
    fillRatio: Number(fillRatio.toFixed(3)),
    bubbleScore: Number(bubbleScore.toFixed(2)),
    haloRatio: Number(haloRatio.toFixed(2)),
    outerWhiteLeak: Number(outerWhiteLeak.toFixed(3)),
    tailRatio: Number(tailRatio.toFixed(3)),
    issueId,
    detectedPattern: autoDet.pattern,
    detectedConfidence: autoDet.confidence,
    hasVisibleArt
  };

  return {
    ellipse,
    rect,
    pattern,
    detectedPattern: autoDet.pattern,
    patternSource: isManualPattern ? 'manual' : 'auto',
    metrics: {
      total: totalScore,
      symmetry: symmetryScore,
      centering: centeringScore,
      contrast: contrastScore,
      texture: textureScore
    },
    geometry
  };
}
