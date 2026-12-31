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

function smooth1D(arr, radius = 1) {
  const n = arr.length;
  if (radius <= 0 || n < 3) return Float32Array.from(arr);
  const out = new Float32Array(n);
  const kernel = [];
  let kSum = 0;
  const sigma = Math.max(0.6, radius * 0.65);
  for (let k = -radius; k <= radius; k++) {
    const w = Math.exp(-(k * k) / (2 * sigma * sigma));
    kernel.push(w);
    kSum += w;
  }
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) {
      const idx = clamp(i + k, 0, n - 1);
      acc += arr[idx] * kernel[k + radius];
    }
    out[i] = acc / kSum;
  }
  return out;
}

/**
 * Extract prominent local maxima from a 1D luminance profile along a vertical bilateral strip.
 * Returns peaks with position, height, prominence, FWHM thickness, and valley depths between peaks.
 */
function findProminentPeaks1D(profile, minHeight, minProm, minDist) {
  const n = profile.length;
  const rawPeaks = [];
  for (let i = 1; i < n - 1; i++) {
    const v = profile[i];
    if (v < minHeight) continue;
    if (v >= profile[i - 1] && v >= profile[i + 1] && (v > profile[i - 1] || v > profile[i + 1])) {
      // Compute left/right saddle minima before encountering a higher peak
      let leftMin = v;
      for (let j = i - 1; j >= 0; j--) {
        if (profile[j] < leftMin) leftMin = profile[j];
        if (profile[j] > v) break;
      }
      let rightMin = v;
      for (let j = i + 1; j < n; j++) {
        if (profile[j] < rightMin) rightMin = profile[j];
        if (profile[j] > v) break;
      }
      const refBase = Math.max(leftMin, rightMin);
      const prom = v - refBase;
      if (prom >= minProm) {
        // Estimate FWHM thickness around this peak
        const halfLevel = refBase + prom * 0.48;
        let lIdx = i;
        while (lIdx > 0 && profile[lIdx] > halfLevel) lIdx--;
        let rIdx = i;
        while (rIdx < n - 1 && profile[rIdx] > halfLevel) rIdx++;
        rawPeaks.push({
          idx: i,
          val: v,
          prom,
          width: Math.max(1, rIdx - lIdx)
        });
      }
    }
  }

  // Greedy non-maximum suppression by minDist (strongest peaks survive)
  rawPeaks.sort((a, b) => b.val - a.val);
  const kept = [];
  for (const pk of rawPeaks) {
    if (!kept.some((k) => Math.abs(k.idx - pk.idx) < minDist)) {
      kept.push(pk);
    }
  }
  kept.sort((a, b) => a.idx - b.idx);

  // Measure valleys between adjacent kept peaks
  const valleys = [];
  for (let i = 0; i < kept.length - 1; i++) {
    let minV = 999;
    for (let j = kept[i].idx; j <= kept[i + 1].idx; j++) {
      if (profile[j] < minV) minV = profile[j];
    }
    const peakMin = Math.min(kept[i].val, kept[i + 1].val);
    valleys.push(Math.max(0, peakMin - minV));
  }
  return { peaks: kept, valleys };
}

function medianOf(arr, fallback = 0) {
  if (!arr || arr.length === 0) return fallback;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length * 0.5)];
}

function quantileOf(arr, q, fallback = 0) {
  if (!arr || arr.length === 0) return fallback;
  const s = [...arr].sort((a, b) => a - b);
  return s[clamp(Math.floor(s.length * q), 0, s.length - 1)];
}

/**
 * 360-degree optical macro-bubble crater detector + eroded foam micro-roughness.
 * Detects BOTH glossy specular-glint + dark-crescent domes in open crema AND compact dark pits,
 * strictly excluding major latte art petals so crisp rosettas and 4-layer tulips score 0 false bubbles!
 */
function detectMacroBubblesAndRoughness(
  rawLums,
  hsvSats,
  foamMask,
  insideMask,
  size,
  half,
  innerR,
  cremaMedian,
  p92,
  foamThreshold,
  obliqRatio,
  srcMinDim = 640
) {
  const resComp = clamp(256 / Math.max(120, srcMinDim || 640), 1.0, 1.32);
  const texScaleComp = (1 + (1 - obliqRatio) * 0.12) * resComp;
  const foamInteriorLums = [];
  let foamPitHits = 0;
  let foamInteriorTotal = 0;

  // 1) Eroded foam interior (2px erosion so crisp petal edges never inflate roughness or foam pits)
  const foamCore = new Uint8Array(size * size);
  for (let y = 3; y < size - 3; y++) {
    const row = y * size;
    for (let x = 3; x < size - 3; x++) {
      const p = row + x;
      if (
        foamMask[p] &&
        foamMask[p - 1] &&
        foamMask[p + 1] &&
        foamMask[p - size] &&
        foamMask[p + size] &&
        foamMask[p - 2] &&
        foamMask[p + 2] &&
        foamMask[p - 2 * size] &&
        foamMask[p + 2 * size]
      ) {
        foamCore[p] = 1;
        foamInteriorLums.push(rawLums[p]);
      }
    }
  }

  const dirs8 = [];
  for (let k = 0; k < 8; k++) {
    const ang = (k * Math.PI) / 4;
    dirs8.push([Math.cos(ang), Math.sin(ang)]);
  }

  // Dense micro-pitting strictly inside solid foam core (neutral gray pits, NOT warm golden crema crevices!)
  for (let y = 4; y < size - 4; y += 2) {
    const row = y * size;
    for (let x = 4; x < size - 4; x += 2) {
      const p = row + x;
      if (!foamCore[p]) continue;
      foamInteriorTotal++;
      if (hsvSats[p] > 0.34) continue; // Ignore warm golden espresso crema gaps
      const cLum = rawLums[p];
      let brighterCnt = 0;
      let ringSum = 0;
      let validRing = 0;
      for (let k = 0; k < 8; k++) {
        const nx = Math.round(x + dirs8[k][0] * 2.5);
        const ny = Math.round(y + dirs8[k][1] * 2.5);
        const np = ny * size + nx;
        if (!foamMask[np]) continue;
        validRing++;
        ringSum += rawLums[np];
        if ((rawLums[np] - cLum) * texScaleComp >= 15) brighterCnt++;
      }
      if (validRing >= 7 && brighterCnt >= 6 && (ringSum / validRing - cLum) * texScaleComp >= 18) {
        foamPitHits++;
      }
    }
  }

  // 2) Build major pattern mask (connected components of softFoam with area >= 45px)
  // Tiny 1..25px bright specular reflection dots on coffee bubbles are NOT in majorFoam!
  const patTh = Math.min(foamThreshold - 10, cremaMedian + Math.max(22, (p92 - cremaMedian) * 0.40));
  const softFoam = new Uint8Array(size * size);
  for (let p = 0; p < size * size; p++) {
    if (insideMask[p] && rawLums[p] > patTh && hsvSats[p] <= 0.34) {
      softFoam[p] = 1;
    }
  }

  const vis = new Uint8Array(size * size);
  const majorFoam = new Uint8Array(size * size);
  for (let y = 2; y < size - 2; y++) {
    for (let x = 2; x < size - 2; x++) {
      const sp = y * size + x;
      if (!softFoam[sp] || vis[sp]) continue;
      const q = [sp];
      const pts = [sp];
      vis[sp] = 1;
      while (q.length > 0) {
        const c = q.pop();
        const nbs = [c - 1, c + 1, c - size, c + size];
        for (let k = 0; k < 4; k++) {
          const nb = nbs[k];
          if (nb >= 0 && nb < size * size && softFoam[nb] && !vis[nb]) {
            vis[nb] = 1;
            q.push(nb);
            pts.push(nb);
          }
        }
      }
      if (pts.length >= 45) {
        for (let i = 0; i < pts.length; i++) majorFoam[pts[i]] = 1;
      }
    }
  }

  // 3) Optical macro-bubble crater detector in open crema (r <= 0.88 innerR, zero overlap with majorFoam!)
  const bubbleCandidates = [];
  const maxBubR2 = (innerR * 0.88) * (innerR * 0.88);

  for (let y = 12; y < size - 12; y += 2) {
    const dy = y - half;
    for (let x = 12; x < size - 12; x += 2) {
      const dx = x - half;
      if (dx * dx + dy * dy > maxBubR2) continue;
      const p = y * size + x;
      if (!insideMask[p] || majorFoam[p]) continue;

      let bestStrength = 0;
      let bestRad = 0;

      for (const rad of [2.5, 4.0, 6.0, 8.5]) {
        const outerRad = rad + 2.8;
        let outSum = 0;
        let outMin = 255;
        let outPat = 0;
        let outValid = 0;
        const outVals = new Float32Array(8);

        for (let k = 0; k < 8; k++) {
          const ox = Math.round(x + dirs8[k][0] * outerRad);
          const oy = Math.round(y + dirs8[k][1] * outerRad);
          if (ox < 2 || ox >= size - 2 || oy < 2 || oy >= size - 2) break;
          const op = oy * size + ox;
          if (!insideMask[op]) break;
          if (majorFoam[op]) outPat++;
          const ov = rawLums[op];
          outVals[k] = ov;
          outSum += ov;
          if (ov < outMin) outMin = ov;
          outValid++;
        }
        if (outValid < 8 || outPat > 2) continue;
        if (outPat > 0 && rad > 4.0) continue;

        const outMean = outSum / 8;
        let varSum = 0;
        for (let k = 0; k < 8; k++) {
          const d = outVals[k] - outMean;
          varSum += d * d;
        }
        const outStd = Math.sqrt(varSum / 8);
        let effOutMean = outMean;
        let effOutMin = outMin;
        let isClusteredCrema = false;
        if (outPat > 0) {
          // Bubble sits near a foam boundary: evaluate outer background strictly on the >=6 open-crema ring samples
          // (rejects crevices between two petals because crevices open into dark crema along the gap axis!)
          const openVals = [];
          for (let k = 0; k < 8; k++) {
            const ox = Math.round(x + dirs8[k][0] * outerRad);
            const oy = Math.round(y + dirs8[k][1] * outerRad);
            if (!majorFoam[oy * size + ox]) openVals.push(outVals[k]);
          }
          if (openVals.length < 6) continue;
          let oSum = 0;
          let oMin = 255;
          for (let k = 0; k < openVals.length; k++) {
            oSum += openVals[k];
            if (openVals[k] < oMin) oMin = openVals[k];
          }
          effOutMean = oSum / openVals.length;
          effOutMin = oMin;
        } else if (outStd > 26) {
          // In densely bubbly crema, 1-2 of the 8 outer ring samples may dip into a neighboring dark bubble!
          // Check the upper 6 ring pixels: if they sit uniformly on crema (NOT a bright petal halo), allow clustered domes/pits!
          const sOut = [...outVals].sort((a, b) => a - b);
          let uSum = 0;
          for (let k = 2; k < 8; k++) uSum += sOut[k];
          const uMean = uSum / 6;
          let uVar = 0;
          for (let k = 2; k < 8; k++) {
            const d = sOut[k] - uMean;
            uVar += d * d;
          }
          const uStd = Math.sqrt(uVar / 6);
          if (uStd > 21 || sOut[7] - sOut[2] > 50) continue;
          let touchesFoam = false;
          for (let k = 0; k < 8; k++) {
            const ox = Math.round(x + dirs8[k][0] * outerRad);
            const oy = Math.round(y + dirs8[k][1] * outerRad);
            if (foamMask[oy * size + ox]) {
              touchesFoam = true;
              break;
            }
          }
          if (touchesFoam) continue;
          effOutMean = uMean;
          effOutMin = sOut[2];
          isClusteredCrema = true;
        }

        // Scan interior disk of radius rad (reject if ANY majorFoam petal overlaps inside!)
        let minIn = 255;
        let maxIn = 0;
        let darkPx = 0;
        let brightPx = 0;
        let totalIn = 0;
        let sumIn = 0;
        let patIn = 0;
        const ri = Math.ceil(rad);
        const rad2 = rad * rad;

        for (let oy = -ri; oy <= ri; oy++) {
          const ry = (y + oy) * size;
          const oy2 = oy * oy;
          for (let ox = -ri; ox <= ri; ox++) {
            if (ox * ox + oy2 > rad2) continue;
            const ip = ry + x + ox;
            if (majorFoam[ip]) {
              patIn++;
              break;
            }
            const lv = rawLums[ip];
            sumIn += lv;
            totalIn++;
            if (lv < minIn) minIn = lv;
            if (lv > maxIn) maxIn = lv;
            if ((effOutMean - lv) * texScaleComp >= 24) darkPx++;
            if ((lv - effOutMean) * resComp >= 20) brightPx++;
          }
          if (patIn > 0) break;
        }
        if (patIn > 0 || totalIn < 6) continue;

        const darkFrac = darkPx / totalIn;
        const brightFrac = brightPx / totalIn;
        const meanDrop = (effOutMean - sumIn / totalIn) * texScaleComp;

        // Type A: Glossy coffee bubble dome = compact specular glint (<= 34% area) + deep dark crescent shadow!
        // Require outPat === 0 so adjacent white foam petals never mimic a specular glint.
        const glintMin = isClusteredCrema ? 24 : 22;
        const shadowMin = isClusteredCrema ? 32 : 30;
        if (
          outPat === 0 &&
          (maxIn - effOutMean) * resComp >= glintMin &&
          brightFrac > 0 &&
          brightFrac <= 0.34 &&
          (effOutMin - minIn) * texScaleComp >= shadowMin &&
          darkFrac >= 0.14
        ) {
          const sc = (effOutMean - minIn) * texScaleComp + (maxIn - effOutMean) * resComp * 0.65;
          if (sc > bestStrength) {
            bestStrength = sc;
            bestRad = rad;
          }
        }

        // Type B: Compact dark pit crater in crema (>= 7/8 uniform crema OR >= 6/8 in densely clustered frothy crema)
        const minDirDark = isClusteredCrema ? 6 : 7;
        const pitDropMin = isClusteredCrema ? 35 : 32;
        const pitMeanMin = isClusteredCrema ? 28 : 25;
        if (rad <= 6.5 && (effOutMin - minIn) * texScaleComp >= pitDropMin && meanDrop >= pitMeanMin && darkFrac >= 0.34) {
          let dirDark = 0;
          let openDirDark = 0;
          let openDirCnt = 0;
          for (let k = 0; k < 8; k++) {
            const isDark = (outVals[k] - rawLums[p]) * texScaleComp >= 24;
            if (isDark) dirDark++;
            if (outPat > 0) {
              const ox = Math.round(x + dirs8[k][0] * outerRad);
              const oy = Math.round(y + dirs8[k][1] * outerRad);
              if (!majorFoam[oy * size + ox]) {
                openDirCnt++;
                if (isDark) openDirDark++;
              }
            }
          }
          const nearFoamOk = outPat === 0 || (openDirCnt >= 6 && openDirDark === openDirCnt);
          if (dirDark >= minDirDark && nearFoamOk) {
            let sc = meanDrop * 1.45 + (effOutMin - minIn) * texScaleComp * 0.6;
            // Solid 8/8 dark circular burst crater under indoor lighting (deep uniform hole, zero bright interior)
            if (
              rad <= 4.0 &&
              dirDark === 8 &&
              darkFrac >= 0.70 &&
              meanDrop >= 34 &&
              (effOutMin - minIn) * texScaleComp >= 34 &&
              maxIn <= effOutMean - 14 &&
              minIn <= cremaMedian - 22
            ) {
              sc = Math.max(sc, 108 + (meanDrop - 34) * 1.2);
            }
            if (sc > bestStrength) {
              bestStrength = sc;
              bestRad = rad;
            }
          }
        }
      }

      if (bestStrength >= 108) {
        bubbleCandidates.push({ x, y, r: bestRad, strength: bestStrength });
      }
    }
  }

  // 3b) Type C: Distinct coarse bubble craters & glossy gray domes strictly enclosed INSIDE solid white foam petals
  // Requires BOTH outerRad AND innerRing to sit 100% on white foamMask -> ZERO false hits on silky petals/creases!
  for (let y = 12; y < size - 12; y += 2) {
    const dy = y - half;
    for (let x = 12; x < size - 12; x += 2) {
      const dx = x - half;
      if (dx * dx + dy * dy > maxBubR2) continue;
      const p = y * size + x;
      if (!insideMask[p] || !majorFoam[p]) continue;
      if (rawLums[p] > foamThreshold - 12) continue;

      for (const rad of [3.5, 5.5, 7.5]) {
        const outerRad = rad + 2.5;
        const innerRing = rad + 1.2;
        let outSum = 0;
        let outMin = 255;
        let allFoam = true;
        for (let k = 0; k < 8; k++) {
          const ox = Math.round(x + dirs8[k][0] * outerRad);
          const oy = Math.round(y + dirs8[k][1] * outerRad);
          const ix = Math.round(x + dirs8[k][0] * innerRing);
          const iy = Math.round(y + dirs8[k][1] * innerRing);
          if (ox < 2 || ox >= size - 2 || oy < 2 || oy >= size - 2) {
            allFoam = false;
            break;
          }
          const op = oy * size + ox;
          const ip = iy * size + ix;
          if (!foamMask[op] || !foamMask[ip]) {
            allFoam = false;
            break;
          }
          const ov = rawLums[op];
          outSum += ov;
          if (ov < outMin) outMin = ov;
        }
        if (!allFoam) continue;
        const outMean = outSum / 8;
        const drop = (outMin - rawLums[p]) * texScaleComp;
        const meanDrop = (outMean - rawLums[p]) * texScaleComp;
        if (drop >= 24 && meanDrop >= 32) {
          bubbleCandidates.push({ x, y, r: rad, strength: 108 + drop });
          break;
        }
      }
    }
  }

  // 3c) Circular-bowl small/medium crema bubble detector (1.5-3.0mm pinholes & medium bubbles in open crema)
  // Requires a smooth uniform crema outer ring (std <= 11.5, rejecting tiger-stripe espresso streaks),
  // 8/8 compass directions strictly brighter than the 3x3 dark bowl core, and strictly outside dilated softFoam!
  const softFoamExcl = new Uint8Array(size * size);
  for (let y = 4; y < size - 4; y++) {
    for (let x = 4; x < size - 4; x++) {
      if (!softFoam[y * size + x]) continue;
      for (let oy = -4; oy <= 4; oy++) {
        const rr = (y + oy) * size;
        for (let ox = -4; ox <= 4; ox++) softFoamExcl[rr + x + ox] = 1;
      }
    }
  }

  const smallBubbleCands = [];
  const tightBubbleCands = [];
  const smallMaxR2 = (innerR * 0.86) * (innerR * 0.86);

  for (let y = 10; y < size - 10; y++) {
    const dy = y - half;
    for (let x = 10; x < size - 10; x++) {
      const dx = x - half;
      if (dx * dx + dy * dy > smallMaxR2) continue;
      const p = y * size + x;
      if (!insideMask[p] || softFoamExcl[p]) continue;
      const c = rawLums[p];
      if (c > rawLums[p - 1] || c > rawLums[p + 1] || c > rawLums[p - size] || c > rawLums[p + size]) continue;

      let s3 = 0;
      const v3 = new Float32Array(9);
      let idx3 = 0;
      for (let oy = -1; oy <= 1; oy++) {
        const rr = (y + oy) * size;
        for (let ox = -1; ox <= 1; ox++) {
          const v = rawLums[rr + x + ox];
          v3[idx3++] = v;
          s3 += v;
        }
      }
      const m3 = s3 / 9;

      let bestTightDrop = 0;
      let bestMedDrop = 0;
      let bestPromo = null;

      for (const rRing of [3.2, 4.5]) {
        let sum = 0;
        let mn = 255;
        let mx = 0;
        let ok = true;
        const vals = new Float32Array(8);
        for (let k = 0; k < 8; k++) {
          const ox = Math.round(x + dirs8[k][0] * rRing);
          const oy = Math.round(y + dirs8[k][1] * rRing);
          const op = oy * size + ox;
          if (!insideMask[op] || softFoam[op]) {
            ok = false;
            break;
          }
          const v = rawLums[op];
          vals[k] = v;
          sum += v;
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
        if (!ok) continue;
        const mean = sum / 8;
        let vSum = 0;
        for (let k = 0; k < 8; k++) {
          const d = vals[k] - mean;
          vSum += d * d;
        }
        const std = Math.sqrt(vSum / 8);
        if (std > 11.5 || mx - mn > 30) continue;

        const m3Drop = (mean - m3) * texScaleComp;
        const minM3Drop = (mn - m3) * texScaleComp;
        const cDrop = (mean - c) * texScaleComp;
        let d3 = 0;
        for (let k = 0; k < 9; k++) {
          if ((mean - v3[k]) * texScaleComp >= 11) d3++;
        }
        let dirDark = 0;
        let dirDarkC = 0;
        for (let k = 0; k < 8; k++) {
          if ((vals[k] - m3) * texScaleComp >= 10) dirDark++;
          if ((vals[k] - c) * texScaleComp >= 18) dirDarkC++;
        }

        if (dirDark === 8 && dirDarkC === 8 && d3 >= 6 && m3Drop >= 18 && minM3Drop >= 10 && cDrop >= 26) {
          if (m3Drop > bestTightDrop) bestTightDrop = m3Drop;
          // Distinct medium-large circular bowl crater on smooth uniform crema -> promote into macroBubbles
          if (std <= 9.5 && m3Drop >= 40 && cDrop >= 48 && minM3Drop >= 20) {
            const sc = 108 + (m3Drop - 38) * 1.4;
            if (!bestPromo || sc > bestPromo.strength) {
              bestPromo = { x, y, r: rRing <= 3.5 ? 2.6 : 3.2, strength: sc };
            }
          }
        }
        if (dirDark === 8 && dirDarkC >= 7 && d3 >= 5 && m3Drop >= 14 && minM3Drop >= 7 && cDrop >= 20 && std <= 9.5) {
          if (m3Drop > bestMedDrop) bestMedDrop = m3Drop;
        }
      }

      if (bestPromo) bubbleCandidates.push(bestPromo);
      if (bestTightDrop > 0) tightBubbleCands.push({ x, y, sc: bestTightDrop });
      if (bestMedDrop > 0) smallBubbleCands.push({ x, y, sc: bestMedDrop });
    }
  }

  bubbleCandidates.sort((a, b) => b.strength - a.strength);
  const macroBubbles = [];
  for (const cand of bubbleCandidates) {
    const tooClose = macroBubbles.some(
      (b) => Math.hypot(b.x - cand.x, b.y - cand.y) < Math.max(11, b.r + cand.r + 2)
    );
    if (!tooClose) {
      macroBubbles.push(cand);
      if (macroBubbles.length >= 20) break;
    }
  }

  const nmsSmall = (cands, minDist = 7) => {
    cands.sort((a, b) => b.sc - a.sc);
    const out = [];
    for (const c of cands) {
      if (!out.some((b) => Math.hypot(b.x - c.x, b.y - c.y) < minDist)) {
        out.push(c);
      }
    }
    return out;
  };
  const cremaSmallBubbles = nmsSmall(smallBubbleCands, 7);
  const cremaTightBubbles = nmsSmall(tightBubbleCands, 7);
  // Count additional fine/small bubbles distinct from already-counted macroBubbles to avoid double-penalizing!
  const distinctSmallBubbles = cremaSmallBubbles.filter(
    (s) => !macroBubbles.some((m) => Math.hypot(m.x - s.x, m.y - s.y) < 9)
  );
  const distinctTightBubbles = cremaTightBubbles.filter(
    (s) => !macroBubbles.some((m) => Math.hypot(m.x - s.x, m.y - s.y) < 9)
  );

  let foamRoughness = 0;
  if (foamInteriorLums.length > 24) {
    let fMean = 0;
    for (let i = 0; i < foamInteriorLums.length; i++) fMean += foamInteriorLums[i];
    fMean /= foamInteriorLums.length;
    let fSq = 0;
    for (let i = 0; i < foamInteriorLums.length; i++) {
      const diff = foamInteriorLums[i] - fMean;
      fSq += diff * diff;
    }
    foamRoughness = Math.sqrt(fSq / foamInteriorLums.length) * (1 + (1 - obliqRatio) * 0.08);
  }

  const foamPitPct = foamInteriorTotal > 20 ? (foamPitHits / foamInteriorTotal) * 100 : 0;
  const cremaSmallBubbleCount = distinctSmallBubbles.length;
  const cremaTightBubbleCount = distinctTightBubbles.length;
  const bubbleScore =
    macroBubbles.length * 0.85 +
    foamPitPct * 0.4 +
    Math.max(0, cremaSmallBubbleCount - 3) * 0.25;

  return {
    macroBubbles,
    macroBubbleCount: macroBubbles.length,
    cremaSmallBubbleCount,
    cremaTightBubbleCount,
    totalCremaSmallCount: cremaSmallBubbles.length,
    foamPitPct,
    foamRoughness,
    bubbleScore,
    softFoam
  };
}

/**
 * Narrow spine-corridor dragged tail + drip-dot detector in spine-aligned coordinates.
 * Requires EITHER a sustained narrow protruding milk stream reaching into the outer rim zone (>= 0.82 R)
 * OR a genuinely detached dark-crema-separated drip dot near the bottom rim!
 */
function detectDraggedTailCorridor(
  alignedRawLum,
  alignedSat,
  alignedMask,
  size,
  half,
  rectRadius,
  cremaMedian,
  foamThreshold,
  foamSatMax,
  exitXNorm,
  offDownPattern
) {
  const R = rectRadius;
  const xExit = clamp(half + exitXNorm * R, half - R * 0.34, half + R * 0.34);
  const maxR = R * 0.91;
  const maxR2 = maxR * maxR;

  const evalEnd = (dirSign) => {
    let furthestNorm = 0;
    let outerTailRows = 0;
    let outerRows = 0;
    let narrowTailRows = 0;
    const rowData = [];

    for (let yf = 0.58; yf <= 0.905; yf += 0.02) {
      const y = Math.round(half + dirSign * yf * R);
      if (y < 3 || y >= size - 3) continue;
      const dy = y - half;
      if (yf >= 0.78) outerRows++;

      const corrHalf = Math.round(R * 0.14);
      const flankIn = Math.round(R * 0.18);
      const flankOut = Math.round(R * 0.38);

      let corrMaxLum = 0;
      let corrWhiteCnt = 0;
      let corrValid = 0;
      let corrFirstX = 999;
      let corrLastX = -999;

      const whiteLumMin = Math.max(cremaMedian + 42, foamThreshold - 8);
      const whiteSatMax = Math.min(0.25, foamSatMax + 0.01);

      for (let x = Math.round(xExit - corrHalf); x <= Math.round(xExit + corrHalf); x++) {
        if (x < 2 || x >= size - 2) continue;
        const dx = x - half;
        if (dx * dx + dy * dy > maxR2) continue;
        corrValid++;
        const p = y * size + x;
        const lum = alignedRawLum[p];
        const sat = alignedSat[p];
        if (sat <= whiteSatMax && lum > corrMaxLum) corrMaxLum = lum;
        if (lum >= whiteLumMin && sat <= whiteSatMax) {
          corrWhiteCnt++;
          if (x < corrFirstX) corrFirstX = x;
          if (x > corrLastX) corrLastX = x;
        }
      }

      if (corrValid < 4) {
        rowData.push({ yf, hit: false, hasWhite: false, pureBead: false, w: 0 });
        continue;
      }

      const flankLums = [];
      let flankWhite = 0;
      for (const side of [-1, 1]) {
        const x0 = Math.round(xExit + side * flankIn);
        const x1 = Math.round(xExit + side * flankOut);
        const lo = Math.min(x0, x1);
        const hi = Math.max(x0, x1);
        for (let x = lo; x <= hi; x++) {
          if (x < 2 || x >= size - 2) continue;
          const dx = x - half;
          if (dx * dx + dy * dy > maxR2) continue;
          const p = y * size + x;
          flankLums.push(alignedRawLum[p]);
          if (alignedRawLum[p] >= whiteLumMin && alignedSat[p] <= whiteSatMax) {
            flankWhite++;
          }
        }
      }

      if (flankLums.length < 6) {
        rowData.push({ yf, hit: false, hasWhite: corrWhiteCnt > 0, pureBead: false, w: 0 });
        continue;
      }

      const flankMed = medianOf(flankLums, cremaMedian);
      const flankWhiteFrac = flankWhite / flankLums.length;
      const widthNorm = corrWhiteCnt > 0 ? (corrLastX - corrFirstX + 1) / R : 0;

      // Genuine narrow white milk tail/bead strictly flanked by dark golden crema
      const isTailRow =
        corrWhiteCnt >= 1 &&
        corrMaxLum - flankMed >= 36 &&
        corrMaxLum >= Math.max(182, cremaMedian + 42) &&
        flankWhiteFrac < 0.26 &&
        widthNorm <= 0.24;

      // High-purity detached milk drip bead strictly inside the outer coffee meniscus (yf ∈ [0.82, 0.855], NOT rim glare or clean tulip stem tip!)
      const isPureBead =
        isTailRow &&
        yf >= 0.82 &&
        yf <= 0.855 &&
        corrMaxLum >= Math.max(198, foamThreshold - 4) &&
        widthNorm <= 0.16;

      rowData.push({ yf, hit: isTailRow, hasWhite: corrWhiteCnt > 0, pureBead: isPureBead, w: widthNorm });
      if (isTailRow) {
        if (yf > furthestNorm) furthestNorm = yf;
        if (yf >= 0.78) outerTailRows++;
        if (yf >= 0.66 && widthNorm <= 0.17) narrowTailRows++;
      }
    }

    // TRUE detached drip dot: MUST have a genuine >= 2-row (0.04 R) contiguous DARK CREMA gap
    // immediately preceding a crisp white milk bead near the outer rim (yf ∈ [0.82, 0.855])!
    let hasDripDot = false;
    let seenPatternWhite = false;
    let gapRows = 0;
    for (let i = 0; i < rowData.length; i++) {
      if (rowData[i].hasWhite && !rowData[i].pureBead) {
        if (rowData[i].yf <= 0.80) seenPatternWhite = true;
        gapRows = 0;
      } else if (seenPatternWhite && !rowData[i].hasWhite && rowData[i].yf >= 0.64 && rowData[i].yf <= 0.82) {
        gapRows++;
      } else if (gapRows >= 2 && rowData[i].pureBead) {
        hasDripDot = true;
        break;
      }
    }

    const lowShiftAllowance = dirSign > 0 ? Math.max(0, offDownPattern - 0.06) * 0.30 : 0;
    const effReach = furthestNorm - lowShiftAllowance;
    const outerFrac = outerRows > 0 ? outerTailRows / outerRows : 0;

    let severity = 0;
    // Require sustained protruding narrow tail reaching >= 0.862 R OR genuine dark-crema-separated white milk drip dot!
    const totalTailRows = rowData.filter((r) => r.hit && r.yf >= 0.68).length;
    if (hasDripDot && furthestNorm >= 0.82) {
      const reachScore = clamp((effReach - 0.76) / 0.13, 0, 1);
      severity = clamp(0.50 + reachScore * 0.36 + outerFrac * 0.22, 0, 1);
    } else if (effReach >= 0.862 && outerTailRows >= 3 && totalTailRows >= 4) {
      const reachScore = clamp((effReach - 0.78) / 0.12, 0, 1);
      const narrowBoost = narrowTailRows >= 4 ? 0.18 : 0;
      severity = clamp(reachScore * 0.56 + outerFrac * 0.34 + narrowBoost, 0, 1);
    } else if (effReach >= 0.872 && outerTailRows >= 2 && narrowTailRows >= 3) {
      const reachScore = clamp((effReach - 0.79) / 0.12, 0, 1);
      severity = clamp(reachScore * 0.52 + outerFrac * 0.30, 0, 0.85);
    }

    return {
      furthestNorm,
      outerFrac,
      outerTailRows,
      narrowTailRows,
      hasDripDot,
      severity,
      tailRatioCompat: Number((outerFrac * 0.22).toFixed(3))
    };
  };

  const bot = evalEnd(1);
  const top = evalEnd(-1);
  const topExtreme = top.furthestNorm >= 0.84 && top.outerTailRows >= 3 && top.narrowTailRows >= 3 ? top.severity * 0.65 : 0;
  const combinedSeverity = clamp(Math.max(bot.severity, topExtreme), 0, 1);

  return {
    tailSeverity: Number(combinedSeverity.toFixed(3)),
    tailReach: Number(bot.furthestNorm.toFixed(3)),
    tailOuterFrac: Number(bot.outerFrac.toFixed(3)),
    hasDripDot: bot.hasDripDot,
    topRimSmear: topExtreme > 0.35,
    tailRatio: Math.max(bot.tailRatioCompat, Number((combinedSeverity * 0.18).toFixed(3)))
  };
}

/**
 * Measure foam-to-crema boundary edge sharpness AND background crema canvas cleanliness.
 * Uses POSITIVE (pale/washed) crema deviation so dark rich espresso tiger-striping or cup rim
 * shadow NEVER gets penalized as dirty crema!
 */
function measureEdgeSharpnessAndCanvas(
  rawLums,
  lums,
  hsvSats,
  foamMask,
  softFoam,
  insideMask,
  size,
  half,
  innerR,
  cremaMedian,
  cremaSatMedian,
  lumGap
) {
  const edgeNormR2 = (innerR * 0.84) * (innerR * 0.84);
  let sharpSum = 0;
  let sharpCnt = 0;
  const gradScale = Math.max(66, lumGap);

  for (let y = 3; y < size - 3; y++) {
    const dy = y - half;
    for (let x = 3; x < size - 3; x++) {
      const dx = x - half;
      if (dx * dx + dy * dy > edgeNormR2) continue;
      const p = y * size + x;
      if (!foamMask[p]) continue;
      if (foamMask[p - 1] && foamMask[p + 1] && foamMask[p - size] && foamMask[p + size]) continue;

      const gx = rawLums[p + 2] - rawLums[p - 2];
      const gy = rawLums[p + 2 * size] - rawLums[p - 2 * size];
      const gMag = Math.hypot(gx, gy);
      sharpSum += clamp(gMag / (gradScale * 0.88), 0, 1.15);
      sharpCnt++;
    }
  }
  const rawSharp = sharpCnt > 16 ? sharpSum / sharpCnt : 0.35;
  const edgeSharpness = clamp((rawSharp - 0.24) / 0.42, 0, 1);

  // Exclude 8px envelope around white pattern (foamMask) for hard washout,
  // and 8px around (foamMask || softFoam) for relative milky-crema swirl streaks so lacy rosetta/tulip wrap fringes
  // NEVER get miscounted as dirty crema!
  const excl = new Uint8Array(size * size);
  const exclSoft = new Uint8Array(size * size);
  for (let y = 8; y < size - 8; y += 2) {
    for (let x = 8; x < size - 8; x += 2) {
      const p0 = y * size + x;
      const isHard = foamMask[p0];
      const isSoft = isHard || (softFoam && softFoam[p0]);
      if (!isSoft) continue;
      for (let oy = -8; oy <= 8; oy += 2) {
        const rr = (y + oy) * size;
        for (let ox = -8; ox <= 8; ox += 2) {
          if (isHard) excl[rr + x + ox] = 1;
          exclSoft[rr + x + ox] = 1;
        }
      }
    }
  }

  let bgCount = 0;
  let paleSqSum = 0;
  let paleSwirlHits = 0;
  let brightSplashHits = 0;
  const openRawLums = [];
  const openSats = [];
  const bgMaxR2 = (innerR * 0.84) * (innerR * 0.84);

  for (let y = 4; y < size - 4; y += 2) {
    const dy = y - half;
    for (let x = 4; x < size - 4; x += 2) {
      const dx = x - half;
      if (dx * dx + dy * dy > bgMaxR2) continue;
      const p = y * size + x;
      if (!insideMask[p] || excl[p]) continue;
      const lum = lums[p];
      const sat = hsvSats[p];
      bgCount++;
      if (!exclSoft[p]) {
        openRawLums.push(rawLums[p]);
        openSats.push(sat);
      }
      // Only penalize genuinely DESATURATED milky washout (sat <= 0.27), NEVER rich warm golden crema highlights!
      const milkySatCap = Math.min(0.27, cremaSatMedian * 0.58);
      const desatFactor = clamp((milkySatCap + 0.06 - sat) / 0.14, 0, 1);
      const paleExcess = Math.max(0, lum - (cremaMedian + 16)) * desatFactor;
      paleSqSum += paleExcess * paleExcess;
      if (lum > Math.max(168, cremaMedian + 26) && sat <= milkySatCap) {
        paleSwirlHits++;
      }
      if (lum > Math.max(195, cremaMedian + 48) && sat <= Math.min(0.20, milkySatCap)) {
        brightSplashHits++;
      }
    }
  }

  // Relative milky-crema swirl streak detector on strictly open crema (outside softFoam + 8px):
  // captures pale tan/beige marble streaks (sat 0.28..0.43) in diluted crema bases (cremaSatMedian < 0.56).
  let relSwirlRatio = 0;
  const openCnt = openRawLums.length;
  if (openCnt >= 55 && cremaSatMedian < 0.56) {
    const sL = [...openRawLums].sort((a, b) => a - b);
    const sS = [...openSats].sort((a, b) => a - b);
    const bgMedL = sL[Math.floor(openCnt * 0.5)];
    const bgP75S = sS[Math.floor(openCnt * 0.75)];
    let relSwirlHits = 0;
    for (let i = 0; i < openCnt; i++) {
      if (openRawLums[i] > bgMedL + 9 && openSats[i] < bgP75S - 0.12 && openSats[i] < 0.43) {
        relSwirlHits++;
      }
    }
    relSwirlRatio = relSwirlHits / openCnt;
  }

  const paleCanvasRms = bgCount >= 55 ? Math.sqrt(paleSqSum / bgCount) : 5;
  const hardSwirlRatio = bgCount >= 55 ? paleSwirlHits / bgCount : 0;
  const paleSwirlRatio = Math.max(hardSwirlRatio, relSwirlRatio);
  const brightSplashRatio = bgCount >= 55 ? brightSplashHits / bgCount : 0;
  // Also reflect globally pale/milky low-saturation crema base (washed-out fusion)
  const globalWashPen =
    cremaSatMedian < 0.44 && cremaMedian >= 164
      ? clamp((0.44 - cremaSatMedian) * 2.2 + (cremaMedian - 164) / 48, 0, 0.45)
      : 0;
  const canvasCleanliness = clamp(
    1 -
      Math.max(0, paleCanvasRms - 9) / 24 -
      Math.max(0, hardSwirlRatio - 0.05) * 2.2 -
      Math.max(0, relSwirlRatio - 0.06) * 2.4 -
      Math.max(0, brightSplashRatio - 0.02) * 3.0 -
      globalWashPen,
    0,
    1
  );

  return {
    edgeSharpness: Number(edgeSharpness.toFixed(3)),
    canvasLumStd: Number(paleCanvasRms.toFixed(1)),
    paleSwirlRatio: Number(paleSwirlRatio.toFixed(3)),
    canvasCleanliness: Number(canvasCleanliness.toFixed(3))
  };
}

/**
 * Extract rich spine-aligned anatomical features from the rectified disk.
 * Works robustly even when the central vertical cut-through stem bridges all tulip layers!
 */
function extractSpineAlignedFeatures(
  alignedLum,
  alignedRawLum,
  alignedSat,
  alignedMask,
  alignedClean,
  size,
  half,
  rectRadius,
  cremaMedian,
  foamThreshold,
  lumGap,
  obliqRatio = 1.0,
  axisAlignedX = null
) {
  const R = rectRadius;
  const vis = new Uint8Array(size * size);
  const comps = [];
  let totalCleanArea = 0;
  let gMinX = size, gMaxX = 0, gMinY = size, gMaxY = 0;

  for (let y = 2; y < size - 2; y++) {
    for (let x = 2; x < size - 2; x++) {
      const startP = y * size + x;
      if (!alignedClean[startP] || vis[startP]) continue;
      const queue = [startP];
      vis[startP] = 1;
      let area = 0;
      let perim = 0;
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
        let isBorder = false;
        for (let k = 0; k < 4; k++) {
          const nb = nbs[k];
          if (nb >= 0 && nb < size * size && alignedClean[nb]) {
            if (!vis[nb]) {
              vis[nb] = 1;
              queue.push(nb);
            }
          } else {
            isBorder = true;
          }
        }
        if (isBorder) perim++;
      }

      if (area >= 48) {
        comps.push({
          area,
          perim: Math.max(1, perim),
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

  if (comps.length === 0 || totalCleanArea < 160) {
    return {
      valid: false,
      totalCleanArea,
      compsCount: comps.length
    };
  }

  comps.sort((a, b) => b.area - a.area);
  const bodyComps = comps.filter((c) => c.area >= Math.max(110, totalCleanArea * 0.045));
  const useComps = bodyComps.length > 0 ? bodyComps : [comps[0]];

  let pMinX = size, pMaxX = 0, pMinY = size, pMaxY = 0;
  let bodyArea = 0;
  let bodyCxSum = 0;
  for (const c of useComps) {
    if (c.minX < pMinX) pMinX = c.minX;
    if (c.maxX > pMaxX) pMaxX = c.maxX;
    if (c.minY < pMinY) pMinY = c.minY;
    if (c.maxY > pMaxY) pMaxY = c.maxY;
    bodyArea += c.area;
    bodyCxSum += c.cx * c.area;
  }

  const rawW = Math.max(12, pMaxX - pMinX + 1);
  const bodyCx = bodyCxSum / Math.max(1, bodyArea);

  const rowBounds = [];
  for (let y = pMinY; y <= pMaxY; y++) {
    let f = -1, l = -1, cnt = 0;
    for (let x = pMinX; x <= pMaxX; x++) {
      if (alignedClean[y * size + x]) {
        if (f === -1) f = x;
        l = x;
        cnt++;
      }
    }
    rowBounds.push({ y, first: f, last: l, span: f === -1 ? 0 : l - f + 1, cnt });
  }

  let trimMaxY = pMaxY;
  for (let i = rowBounds.length - 1; i >= Math.floor(rowBounds.length * 0.55); i--) {
    const rb = rowBounds[i];
    if (rb.y > half + R * 0.54 && rb.span < rawW * 0.22) {
      trimMaxY = rb.y - 1;
    } else {
      break;
    }
  }
  const trimMinY = pMinY; // Keep full top so collapsed narrow top flames are NEVER trimmed away!

  const bW = Math.max(14, pMaxX - pMinX + 1);
  const bH = Math.max(14, trimMaxY - trimMinY + 1);
  const halfW = bW * 0.5;
  const aspect = bH / bW;
  const mainComp = comps[0];
  const largestShare = mainComp.area / Math.max(1, totalCleanArea);
  const solidity = bodyArea / Math.max(1, bW * bH);
  const mainCircularity = clamp((4 * Math.PI * mainComp.area) / (mainComp.perim * mainComp.perim), 0, 1.2);

  let maxSpan = 1;
  let yAtMaxSpan = trimMinY + bH * 0.5;
  let topMaxSpan = 0;
  let botMaxSpan = 0;
  let topBudSpanSum = 0;
  let topBudSpanCnt = 0;
  let tipSpanSum = 0;
  let tipSpanCnt = 0;
  let botExitXSum = 0;
  let botExitXCnt = 0;

  for (let y = trimMinY; y <= trimMaxY; y++) {
    const t = (y - trimMinY) / Math.max(1, bH - 1);
    const rb = rowBounds[y - pMinY];
    if (!rb || rb.span <= 0) continue;
    if (rb.span > maxSpan) {
      maxSpan = rb.span;
      yAtMaxSpan = y;
    }
    if (t >= 0.08 && t <= 0.32 && rb.span > topMaxSpan) topMaxSpan = rb.span;
    if (t >= 0.56 && t <= 0.86 && rb.span > botMaxSpan) botMaxSpan = rb.span;
    if (t >= 0.05 && t <= 0.26) {
      topBudSpanSum += rb.span;
      topBudSpanCnt++;
    }
    if (t >= 0.82 && t <= 0.96) {
      tipSpanSum += rb.span;
      tipSpanCnt++;
    }
    if (t >= 0.72) {
      botExitXSum += 0.5 * (rb.first + rb.last);
      botExitXCnt++;
    }
  }

  // Tight ±2px micro-shift around bodyCx (fixes 1.5px rounding on thin leaves WITHOUT hiding lopsided hearts!)
  // Also compute wiggle-tolerant 3px vertical IoU for high-frequency alternating fern leaves (rosettas)!
  let bestSymCx = bodyCx;
  let bestBoxScore = -1;
  let internalLumSym = 0.5;
  let internalMaskIoU = 0.5;
  let wiggleMaskIoU = 0.5;
  let widthBalanceSym = 0.5;

  const cxCandidates = [];
  for (let shift = -2; shift <= 2; shift++) cxCandidates.push(bodyCx + shift);
  if (axisAlignedX != null && Number.isFinite(axisAlignedX) && Math.abs(axisAlignedX - bodyCx) <= 10) {
    for (let shift = -2; shift <= 2; shift++) {
      const candX = axisAlignedX + shift;
      if (!cxCandidates.some((v) => Math.abs(v - candX) < 0.6)) cxCandidates.push(candX);
    }
  }

  for (const cxTest of cxCandidates) {
    let symDiff = 0;
    let symTot = 0;
    for (let y = trimMinY; y <= trimMaxY; y++) {
      const rb = rowBounds[y - pMinY];
      if (!rb || rb.span <= 0) continue;
      const wL = Math.max(0, cxTest - rb.first);
      const wR = Math.max(0, rb.last - cxTest);
      symDiff += Math.abs(wL - wR);
      symTot += wL + wR;
    }
    const wBal = symTot > 20 ? clamp(1 - symDiff / symTot, 0, 1) : 0.5;

    let boxLumDiff = 0;
    let boxLumCnt = 0;
    let boxMaskInter = 0;
    let boxMaskInterWig = 0;
    let boxMaskUnion = 0;
    for (let y = trimMinY; y <= trimMaxY; y += 2) {
      for (let dx = 1; dx <= Math.ceil(halfW * 1.05); dx += 2) {
        const xl = Math.round(cxTest - dx);
        const xr = Math.round(cxTest + dx);
        if (xl < 4 || xr >= size - 4) continue;
        const pl = y * size + xl;
        const pr = y * size + xr;
        boxLumDiff += Math.abs(alignedLum[pl] - alignedLum[pr]);
        boxLumCnt++;
        const ml = alignedClean[pl];
        const mr = alignedClean[pr];
        if (ml || mr) {
          boxMaskUnion++;
          const mlHit = ml || alignedClean[pl - 1] || alignedClean[pl + 1] || alignedClean[pl - size] || alignedClean[pl + size];
          const mrHit = mr || alignedClean[pr - 1] || alignedClean[pr + 1] || alignedClean[pr - size] || alignedClean[pr + size];
          if ((ml && mrHit) || (mr && mlHit)) {
            boxMaskInter++;
            boxMaskInterWig++;
          } else {
            // Wiggle-tolerant match (±3px vertical half-wave offset for alternating barista rosetta leaves!)
            let wHit = false;
            if (ml) {
              for (let dy = -3; dy <= 3 && !wHit; dy++) {
                const p2 = pr + dy * size;
                if (p2 >= 2 && p2 < size * size - 2 && (alignedClean[p2] || alignedClean[p2 - 2] || alignedClean[p2 + 2])) wHit = true;
              }
            }
            if (!wHit && mr) {
              for (let dy = -3; dy <= 3 && !wHit; dy++) {
                const p2 = pl + dy * size;
                if (p2 >= 2 && p2 < size * size - 2 && (alignedClean[p2] || alignedClean[p2 - 2] || alignedClean[p2 + 2])) wHit = true;
              }
            }
            if (wHit) boxMaskInterWig++;
          }
        }
      }
    }
    const lSym = boxLumCnt > 20 ? clamp(1 - boxLumDiff / (boxLumCnt * Math.max(48, lumGap * 1.1)), 0, 1) : 0.5;
    const mIoU = boxMaskUnion > 20 ? boxMaskInter / boxMaskUnion : 0.5;
    const wIoU = boxMaskUnion > 20 ? boxMaskInterWig / boxMaskUnion : 0.5;
    const comb = mIoU * 0.48 + wBal * 0.30 + lSym * 0.22;
    if (comb > bestBoxScore) {
      bestBoxScore = comb;
      bestSymCx = cxTest;
      internalLumSym = lSym;
      internalMaskIoU = mIoU;
      wiggleMaskIoU = wIoU;
      widthBalanceSym = wBal;
    }
  }

  // Upper-half left-vs-right lobe area balance (catches lopsided hearts like cal_heart_asym_tierb!)
  let upperL = 0;
  let upperR = 0;
  const upperEndY = trimMinY + Math.round(bH * 0.55);
  for (let y = trimMinY; y <= upperEndY; y++) {
    const row = y * size;
    for (let x = pMinX; x <= pMaxX; x++) {
      if (!alignedClean[row + x]) continue;
      if (x < bodyCx) upperL++;
      else if (x > bodyCx) upperR++;
    }
  }
  const upperLobeBalance = upperL + upperR > 40 ? 1 - Math.abs(upperL - upperR) / (upperL + upperR) : 0.85;

  const yPeakWidthFrac = (yAtMaxSpan - trimMinY) / Math.max(1, bH);
  const topToMaxWidth = topMaxSpan / Math.max(1, maxSpan);
  const botToMaxWidth = botMaxSpan / Math.max(1, maxSpan);
  const topBudWidthRatio = (topBudSpanSum / Math.max(1, topBudSpanCnt)) / Math.max(1, maxSpan);
  const tipTaperRatio = (tipSpanSum / Math.max(1, tipSpanCnt)) / Math.max(1, maxSpan);
  const exitXNorm = botExitXCnt > 0 ? (botExitXSum / botExitXCnt - half) / R : (bestSymCx - half) / R;

  // Radial contour irregularity
  const rads = [];
  for (let a = 0; a < 36; a++) {
    const ang = (a * 2 * Math.PI) / 36;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    let maxD = 0;
    for (let d = 2; d < R * 0.85; d += 1.5) {
      const rx0 = Math.round(mainComp.cx + ca * d);
      const ry0 = Math.round(mainComp.cy + sa * d);
      if (rx0 < 2 || rx0 >= size - 2 || ry0 < 2 || ry0 >= size - 2) break;
      if (alignedClean[ry0 * size + rx0]) maxD = d;
    }
    if (maxD > 2) rads.push(maxD);
  }
  let radialCV = 0.25;
  let radialRipple = 0;
  if (rads.length >= 24) {
    const rMean = rads.reduce((a, b) => a + b, 0) / rads.length;
    const rStd = Math.sqrt(rads.reduce((a, b) => a + (b - rMean) ** 2, 0) / rads.length);
    radialCV = rStd / Math.max(1, rMean);
    let jagSum = 0;
    for (let i = 0; i < rads.length; i++) {
      const prev = rads[(i - 1 + rads.length) % rads.length];
      const next = rads[(i + 1) % rads.length];
      jagSum += Math.abs(rads[i] - 0.5 * (prev + next));
    }
    radialRipple = jagSum / (rads.length * Math.max(1, rMean));
  }

  // Top Cleft (V-notch) depth using median center top (avoids false clefts on lumpy unformed clouds!)
  const cleftLumThresh = cremaMedian + Math.max(24, lumGap * 0.50);
  const findTopYProfile = (x0, x1) => {
    const lo = clamp(Math.round(x0), 2, size - 3);
    const hi = clamp(Math.round(x1), 2, size - 3);
    const ys = [];
    for (let x = lo; x <= hi; x++) {
      for (let y = Math.max(2, trimMinY - 2); y <= Math.min(size - 3, trimMinY + Math.round(bH * 0.45)); y++) {
        if (alignedLum[y * size + x] >= cleftLumThresh && alignedSat[y * size + x] <= 0.30) {
          ys.push(y);
          break;
        }
      }
    }
    return ys;
  };
  const ySL = findTopYProfile(bestSymCx - halfW * 0.65, bestSymCx - halfW * 0.16);
  const ySR = findTopYProfile(bestSymCx + halfW * 0.16, bestSymCx + halfW * 0.65);
  const ySC = findTopYProfile(bestSymCx - Math.max(3, halfW * 0.08), bestSymCx + Math.max(3, halfW * 0.08));
  const yShoulderL = ySL.length ? quantileOf(ySL, 0.25, trimMinY) : trimMinY + bH * 0.35;
  const yShoulderR = ySR.length ? quantileOf(ySR, 0.25, trimMinY) : trimMinY + bH * 0.35;
  const yCenterTop = ySC.length ? quantileOf(ySC, 0.55, trimMinY) : trimMinY + bH * 0.35;
  // Require BOTH left & right shoulders to sit higher than center notch (true symmetric heart V-cleft!)
  const minShoulderLift = Math.min(yCenterTop - yShoulderL, yCenterTop - yShoulderR);
  const avgShoulderLift = yCenterTop - 0.5 * (yShoulderL + yShoulderR);
  const topCleftDepth = clamp(
    (minShoulderLift > 0 ? avgShoulderLift : avgShoulderLift * 0.35) / Math.max(14, bH),
    -0.25,
    0.35
  );

  // Stacked distinct connected components
  const majors = comps
    .filter((c) => c.area >= Math.max(160, totalCleanArea * 0.075) && Math.hypot(c.cx - half, c.cy - half) <= R * 0.68)
    .sort((a, b) => a.cy - b.cy);
  const stackedComps = [];
  for (const c of majors) {
    const isWrapWing = majors.some(
      (o) => o !== c && o.area > c.area * 1.45 && c.minY <= o.cy && c.maxY >= o.cy && c.w > o.w * 1.06
    );
    if (isWrapWing) continue;
    if (stackedComps.length === 0 || Math.abs(c.cy - stackedComps[stackedComps.length - 1].cy) >= R * 0.14) {
      stackedComps.push(c);
    }
  }

  // --- BILATERAL OFF-SPINE VERTICAL RIDGE/VALLEY ANALYSIS ---
  const yStart = Math.max(2, trimMinY - 4);
  const yEnd = Math.min(size - 3, trimMaxY + 4);
  const profLen = Math.max(8, yEnd - yStart + 1);
  const minPeakHeight = cremaMedian + Math.max(18, lumGap * 0.34);
  const finePromMin = Math.max(13, lumGap * 0.17);
  const coarsePromMin = Math.max(17, lumGap * 0.22);

  const sampleStrip = (xPos) => {
    const xi = clamp(Math.round(xPos), 3, size - 4);
    const raw = new Float32Array(profLen);
    let maxRun = 0;
    let curRun = 0;
    let foamPx = 0;
    let highFreqSum = 0;
    for (let i = 0; i < profLen; i++) {
      const y = yStart + i;
      const p = y * size + xi;
      const v = (alignedLum[p - 1] + alignedLum[p] * 2 + alignedLum[p + 1]) * 0.25;
      raw[i] = v;
      if (alignedClean[p] || (v > foamThreshold - 8 && alignedSat[p] <= 0.28)) {
        foamPx++;
        curRun++;
        if (curRun > maxRun) maxRun = curRun;
      } else {
        curRun = 0;
      }
      if (i >= 2 && i < profLen - 2) {
        highFreqSum += Math.abs(raw[i] - raw[i - 2]);
      }
    }
    const fineSm = smooth1D(raw, 1);
    const coarseSm = smooth1D(raw, 3);
    const fine = findProminentPeaks1D(fineSm, minPeakHeight, finePromMin, 4);
    const coarse = findProminentPeaks1D(coarseSm, minPeakHeight, coarsePromMin, 10);
    return {
      fineCount: fine.peaks.length,
      coarseCount: coarse.peaks.length,
      fineWidths: fine.peaks.map((pk) => pk.width),
      coarseValleys: coarse.valleys,
      maxRunFrac: maxRun / Math.max(10, bH),
      foamFrac: foamPx / Math.max(1, profLen),
      vertGradEnergy: highFreqSum / (Math.max(1, profLen) * Math.max(40, lumGap))
    };
  };

  const innerOffsets = [0.16, 0.24, 0.32, 0.42];
  const outerOffsets = [0.48, 0.58, 0.68];

  const innerFineCountsL = [], innerFineCountsR = [];
  const innerCoarseCountsL = [], innerCoarseCountsR = [];
  const innerMaxRunFracs = [];
  const innerFineWidths = [];
  const innerValleys = [];
  const innerGradEnergies = [];

  for (const frac of innerOffsets) {
    const dx = Math.max(5, halfW * frac);
    const stL = sampleStrip(bestSymCx - dx);
    const stR = sampleStrip(bestSymCx + dx);
    innerFineCountsL.push(stL.fineCount);
    innerFineCountsR.push(stR.fineCount);
    innerCoarseCountsL.push(stL.coarseCount);
    innerCoarseCountsR.push(stR.coarseCount);
    if (stL.foamFrac > 0.08) innerMaxRunFracs.push(stL.maxRunFrac);
    if (stR.foamFrac > 0.08) innerMaxRunFracs.push(stR.maxRunFrac);
    innerFineWidths.push(...stL.fineWidths, ...stR.fineWidths);
    innerValleys.push(...stL.coarseValleys, ...stR.coarseValleys);
    innerGradEnergies.push(stL.vertGradEnergy, stR.vertGradEnergy);
  }

  const allFineCounts = [...innerFineCountsL, ...innerFineCountsR];
  const outerFineCounts = [];
  const outerFineWidths = [];
  const outerGradEnergies = [];
  for (const frac of outerOffsets) {
    const dx = Math.max(8, halfW * frac);
    const stL = sampleStrip(bestSymCx - dx);
    const stR = sampleStrip(bestSymCx + dx);
    outerFineCounts.push(stL.fineCount, stR.fineCount);
    allFineCounts.push(stL.fineCount, stR.fineCount);
    outerFineWidths.push(...stL.fineWidths, ...stR.fineWidths);
    outerGradEnergies.push(stL.vertGradEnergy, stR.vertGradEnergy);
  }

  const maxFineL = Math.max(0, ...innerFineCountsL);
  const maxFineR = Math.max(0, ...innerFineCountsR);
  const maxCoarseL = Math.max(0, ...innerCoarseCountsL);
  const maxCoarseR = Math.max(0, ...innerCoarseCountsR);
  const pairedFineMin = Math.min(maxFineL, maxFineR);
  const pairedCoarseMin = Math.min(maxCoarseL, maxCoarseR);
  const p75Fine = quantileOf(allFineCounts, 0.75, 1);
  const maxFineAny = Math.max(0, ...allFineCounts);
  const meanInnerFine = (innerFineCountsL.reduce((a, b) => a + b, 0) + innerFineCountsR.reduce((a, b) => a + b, 0)) / (innerOffsets.length * 2);
  const meanInnerCoarse = (innerCoarseCountsL.reduce((a, b) => a + b, 0) + innerCoarseCountsR.reduce((a, b) => a + b, 0)) / (innerOffsets.length * 2);
  const meanOuterFine = outerFineCounts.reduce((a, b) => a + b, 0) / Math.max(1, outerFineCounts.length);

  // Oblique perspective slightly widens rectified vertical peaks; compensate mildly when obliqRatio < 0.80
  const obliqWidthComp = 0.72 + 0.28 * clamp(obliqRatio, 0.45, 1.0);
  const allPeakWidths = [...innerFineWidths, ...outerFineWidths];
  const medianPeakWidth = medianOf(allPeakWidths, 18) * obliqWidthComp;
  const innerPeakWidth = medianOf(innerFineWidths, 18) * obliqWidthComp;
  const thinPeakFrac = allPeakWidths.length
    ? allPeakWidths.filter((w) => w * obliqWidthComp <= 11.5).length / allPeakWidths.length
    : 0;
  const maxInnerRunFrac = innerMaxRunFracs.length ? Math.max(...innerMaxRunFracs) : 0.7;
  const medInnerRunFrac = medianOf(innerMaxRunFracs, 0.6);
  const meanValleyDepthNorm = innerValleys.length
    ? (innerValleys.reduce((a, b) => a + b, 0) / innerValleys.length) / Math.max(40, lumGap)
    : 0;
  const vertStripeEnergy =
    ((innerGradEnergies.reduce((a, b) => a + b, 0) / Math.max(1, innerGradEnergies.length)) * 0.65 +
      (outerGradEnergies.reduce((a, b) => a + b, 0) / Math.max(1, outerGradEnergies.length)) * 0.35) *
    (1 + (1 - clamp(obliqRatio, 0.5, 1.0)) * 0.28);

  const wProfile = new Float32Array(bH);
  for (let i = 0; i < bH; i++) {
    const rb = rowBounds[trimMinY - pMinY + i];
    wProfile[i] = rb ? rb.span : 0;
  }
  const wSm = smooth1D(wProfile, 2);
  const widthPeaks = findProminentPeaks1D(wSm, maxSpan * 0.22, Math.max(5, maxSpan * 0.085), 9);

  const topZoneH = Math.max(6, Math.round(bH * 0.26));
  let topFlameThinRows = 0;
  for (let y = trimMinY; y < trimMinY + topZoneH; y++) {
    const rb = rowBounds[y - pMinY];
    if (rb && rb.span > 0 && rb.span < maxSpan * 0.36) topFlameThinRows++;
  }
  const collapsedTopFlame = topFlameThinRows / topZoneH;

  let spineWhiteFrac = 0;
  let spineSamples = 0;
  for (let y = trimMinY + Math.round(bH * 0.18); y <= trimMinY + Math.round(bH * 0.82); y++) {
    const p = y * size + clamp(Math.round(bestSymCx), 2, size - 3);
    spineSamples++;
    if (alignedClean[p]) spineWhiteFrac++;
  }
  spineWhiteFrac /= Math.max(1, spineSamples);

  return {
    valid: true,
    totalCleanArea,
    bodyArea,
    bW,
    bH,
    aspect: Number(aspect.toFixed(3)),
    solidity: Number(solidity.toFixed(3)),
    largestShare: Number(largestShare.toFixed(3)),
    mainCircularity: Number(mainCircularity.toFixed(3)),
    radialCV: Number(radialCV.toFixed(3)),
    radialRipple: Number(radialRipple.toFixed(3)),
    widthBalanceSym: Number(widthBalanceSym.toFixed(3)),
    internalLumSym: Number(internalLumSym.toFixed(3)),
    internalMaskIoU: Number(internalMaskIoU.toFixed(3)),
    wiggleMaskIoU: Number(wiggleMaskIoU.toFixed(3)),
    upperLobeBalance: Number(upperLobeBalance.toFixed(3)),
    yPeakWidthFrac: Number(yPeakWidthFrac.toFixed(3)),
    topToMaxWidth: Number(topToMaxWidth.toFixed(3)),
    botToMaxWidth: Number(botToMaxWidth.toFixed(3)),
    topBudWidthRatio: Number(topBudWidthRatio.toFixed(3)),
    tipTaperRatio: Number(tipTaperRatio.toFixed(3)),
    topCleftDepth: Number(topCleftDepth.toFixed(3)),
    collapsedTopFlame: Number(collapsedTopFlame.toFixed(3)),
    spineWhiteFrac: Number(spineWhiteFrac.toFixed(3)),
    exitXNorm: Number(exitXNorm.toFixed(3)),
    stackedCompCount: stackedComps.length,
    pairedFineMin,
    pairedCoarseMin,
    maxFineL,
    maxFineR,
    maxFineAny,
    p75Fine,
    meanInnerFine: Number(meanInnerFine.toFixed(2)),
    meanInnerCoarse: Number(meanInnerCoarse.toFixed(2)),
    meanOuterFine: Number(meanOuterFine.toFixed(2)),
    medianPeakWidth: Number(medianPeakWidth.toFixed(1)),
    innerPeakWidth: Number(innerPeakWidth.toFixed(1)),
    thinPeakFrac: Number(thinPeakFrac.toFixed(2)),
    maxInnerRunFrac: Number(maxInnerRunFrac.toFixed(3)),
    medInnerRunFrac: Number(medInnerRunFrac.toFixed(3)),
    meanValleyDepthNorm: Number(meanValleyDepthNorm.toFixed(3)),
    vertStripeEnergy: Number(vertStripeEnergy.toFixed(3)),
    widthPeakCount: widthPeaks.peaks.length
  };
}

/**
 * Calibrated multi-class pattern classifier (solid / heart / tulip / rosetta).
 */
function classifyPatternV2(feat, fillRatio, hasVisibleArt, extra = {}) {
  if (!hasVisibleArt || !feat.valid || fillRatio < 0.025) {
    return {
      pattern: 'solid',
      confidence: 'low',
      scores: { solid: 1, heart: 0, tulip: 0, rosetta: 0 }
    };
  }

  if (fillRatio < 0.055) {
    if (feat.topCleftDepth >= 0.06 && feat.tipTaperRatio <= 0.36) {
      return {
        pattern: 'heart',
        confidence: 'medium',
        scores: { solid: 0.2, heart: 0.8, tulip: 0, rosetta: 0 }
      };
    }
    return {
      pattern: 'solid',
      confidence: 'medium',
      scores: { solid: 0.85, heart: 0.15, tulip: 0, rosetta: 0 }
    };
  }

  if (
    (extra.foamRoughness >= 14.8 && fillRatio >= 0.30 && (extra.edgeSharpness ?? 1) <= 0.42) ||
    (extra.foamRoughness >= 13.5 && feat.stackedCompCount <= 1 && feat.meanValleyDepthNorm < 0.62 && feat.vertStripeEnergy < 0.095) ||
    (extra.haloRatio >= 0.36 && feat.topCleftDepth < 0.075 && feat.vertStripeEnergy < 0.11 && feat.pairedCoarseMin <= 1 && feat.meanInnerCoarse < 1.85)
  ) {
    return {
      pattern: 'solid',
      confidence: 'high',
      scores: { solid: 0.88, heart: 0.08, tulip: 0.04, rosetta: 0 }
    };
  }

  let sRosetta = 0;
  let sTulip = 0;
  let sHeart = 0;
  let sSolid = 0;

  // --- 1. ROSETTA: p75Fine >= 7, slender ribs, high inner rib count, short individual rib runs ---
  if (feat.p75Fine >= 7) sRosetta += 4.0;
  else if (feat.p75Fine >= 6) sRosetta += 1.2;
  else sRosetta -= 3.2;

  if (feat.maxFineAny >= 9) sRosetta += 2.6;
  else if (feat.maxFineAny >= 8) sRosetta += 1.8;
  else if (feat.maxFineAny <= 6) sRosetta -= 2.8;

  if (feat.medianPeakWidth <= 12.2) sRosetta += 2.8;
  else if (feat.medianPeakWidth <= 14.5) sRosetta += 1.0;
  else if (feat.medianPeakWidth >= 18) sRosetta -= 3.2;

  if (feat.innerPeakWidth <= 12.2) sRosetta += 2.0;
  else if (feat.innerPeakWidth >= 15.5) sRosetta -= 2.0;

  if (feat.vertStripeEnergy >= 0.175) sRosetta += 2.4;
  else if (feat.vertStripeEnergy >= 0.14) sRosetta += 1.2;
  else if (feat.vertStripeEnergy < 0.125) sRosetta -= 2.5;

  if (feat.thinPeakFrac >= 0.44) sRosetta += 1.8;
  else if (feat.thinPeakFrac <= 0.25) sRosetta -= 1.8;

  if (feat.meanInnerFine >= 5.5) sRosetta += 2.2;
  else if (feat.meanInnerFine <= 3.5) sRosetta -= 1.8;

  // High inner layer count (>= 5.5) + ultra-short individual ribs (<= 0.145) + slender crown = fern rosetta (incl. oblique!)
  if (feat.meanInnerCoarse >= 5.5 && feat.medInnerRunFrac <= 0.145 && feat.topBudWidthRatio <= 0.40) {
    sRosetta += 2.6;
  }
  // Thin ribbed fern leaves (medianPeakWidth <= 11.8) with >= 6 fine ripples distinguish messy/smudged rosettas from plump tulips
  if (feat.medianPeakWidth <= 11.8 && feat.p75Fine >= 6 && feat.vertStripeEnergy >= 0.13) {
    sRosetta += 2.0;
  }

  if (feat.medInnerRunFrac >= 0.42) sRosetta -= 3.2;
  // Coarse bubbles punching holes in a stacked tulip create fake high-frequency peaks; damp rosetta noise ONLY on layered tulips (NOT hearts!)
  if (
    (extra.macroBubbleCount || 0) >= 3 &&
    feat.stackedCompCount >= 2 &&
    feat.topCleftDepth < 0.05 &&
    feat.medInnerRunFrac < 0.42 &&
    feat.vertStripeEnergy < 0.18
  ) {
    sRosetta -= 2.6;
    sTulip += 1.2;
  }

  // --- 2. TULIP: 2-4 stacked plump petals (bridged OR separate), broken inner run, narrower top bud ---
  if (feat.medInnerRunFrac <= 0.36 && feat.meanInnerCoarse >= 2.1) sTulip += 3.6;
  else if (feat.medInnerRunFrac <= 0.46 && feat.meanInnerCoarse >= 2.8 && feat.tipTaperRatio >= 0.58) sTulip += 3.0;
  else if (feat.medInnerRunFrac >= 0.52) sTulip -= 2.8;

  if (feat.pairedCoarseMin >= 2 && feat.pairedCoarseMin <= 5) sTulip += 2.2;
  else if (feat.pairedCoarseMin <= 1) sTulip -= 2.6;

  if (feat.meanInnerCoarse >= 2.3 && feat.meanInnerCoarse <= 5.3) sTulip += 2.2;

  if (feat.medianPeakWidth >= 13.5 && feat.medianPeakWidth <= 34) sTulip += 2.4;
  else if (feat.medianPeakWidth <= 11.8 && feat.p75Fine >= 6) sTulip -= 2.6;

  if (feat.topBudWidthRatio <= 0.68 && feat.topCleftDepth <= 0.05) sTulip += 2.4;
  else if (feat.topBudWidthRatio >= 0.75 && feat.topCleftDepth >= 0.08) sTulip -= 2.6;

  if (feat.yPeakWidthFrac >= 0.42) sTulip += 1.2;
  if (feat.meanValleyDepthNorm >= 0.62 && feat.meanInnerCoarse >= 2.5) sTulip += 1.4;
  if (feat.collapsedTopFlame >= 0.40 && feat.meanInnerCoarse >= 2.2 && feat.meanInnerCoarse <= 5.2) sTulip += 1.4;
  if (feat.p75Fine >= 7 && feat.maxFineAny >= 10 && feat.medianPeakWidth <= 12.5) sTulip -= 3.6;
  if (feat.meanInnerCoarse >= 5.5 && feat.medInnerRunFrac <= 0.145 && feat.topBudWidthRatio <= 0.40) sTulip -= 2.4;

  // --- 3. HEART: continuous dominant heart core + wide upper shoulders + top V-cleft + bottom point ---
  if (feat.medInnerRunFrac >= 0.44) sHeart += 3.2;
  else if (feat.medInnerRunFrac < 0.34) sHeart -= 3.0;

  if (feat.topCleftDepth >= 0.08) sHeart += 3.6;
  else if (feat.topCleftDepth >= 0.05) sHeart += 1.2;
  else if (feat.topCleftDepth < 0.03) sHeart -= 2.4;

  if (feat.topBudWidthRatio >= 0.72) sHeart += 2.4;
  else if (feat.topBudWidthRatio <= 0.56) sHeart -= 2.4;

  if (feat.tipTaperRatio <= 0.40) sHeart += 2.2;
  else if (feat.tipTaperRatio >= 0.48) sHeart -= 2.2;

  if (feat.topCleftDepth >= 0.085 && feat.topBudWidthRatio >= 0.74 && feat.medInnerRunFrac >= 0.42) {
    sHeart += 2.6;
  }
  if (feat.topBudWidthRatio >= 0.76 && feat.tipTaperRatio <= 0.22 && feat.pairedCoarseMin <= 1 && feat.yPeakWidthFrac <= 0.35) {
    sHeart += 3.6;
  }

  if (feat.meanInnerCoarse >= 2.9 && feat.medInnerRunFrac < 0.46) sHeart -= 2.6;
  // Reject unformed blobs that have neither a clear symmetric cleft nor a sharp bottom point!
  if (feat.topCleftDepth < 0.065 && feat.tipTaperRatio > 0.42) sHeart -= 3.2;

  // --- 4. SOLID (Monk's Head OR Unformed Beginner Blob / Dry Stiff Clump / Failed Smear) ---
  const isRoundMonk =
    feat.solidity >= 0.66 &&
    feat.mainCircularity >= 0.68 &&
    feat.aspect >= 0.78 &&
    feat.aspect <= 1.26 &&
    feat.topCleftDepth < 0.04 &&
    feat.tipTaperRatio >= 0.55 &&
    feat.pairedCoarseMin <= 1;
  if (isRoundMonk) sSolid += 8.0;

  // Lumpy 3D dry stiff meringue mounds (high roughness, blunt bottom, scalloped bumpy top) are unformed clumps, NOT hearts/tulips!
  if (
    (extra.foamRoughness || 0) >= 13.0 &&
    feat.tipTaperRatio >= 0.58 &&
    feat.solidity >= 0.54 &&
    feat.stackedCompCount <= 1 &&
    feat.vertStripeEnergy < 0.095
  ) {
    sSolid += 6.0;
    sHeart -= 4.0;
    sTulip -= 4.0;
  }

  if (feat.topCleftDepth < 0.045) sSolid += 2.6;
  if (feat.tipTaperRatio >= 0.47) sSolid += 2.6;
  if (feat.meanInnerCoarse <= 1.6 && feat.stackedCompCount <= 1) sSolid += 2.4;
  if (feat.medInnerRunFrac >= 0.68 && feat.topCleftDepth < 0.055 && feat.tipTaperRatio >= 0.46) sSolid += 3.0;
  if (feat.topCleftDepth >= 0.075) sSolid -= 4.0;
  if (feat.tipTaperRatio <= 0.28) sSolid -= 3.0;
  if (feat.meanInnerCoarse >= 2.4 || feat.p75Fine >= 5) sSolid -= 3.8;

  const rawMap = { solid: sSolid, heart: sHeart, tulip: sTulip, rosetta: sRosetta };
  const entries = Object.entries(rawMap).sort((a, b) => b[1] - a[1]);
  const [bestPat, bestVal] = entries[0];
  const margin = bestVal - entries[1][1];

  const exps = Object.fromEntries(entries.map(([k, v]) => [k, Math.exp((v - bestVal) * 0.55)]));
  const sumExp = Object.values(exps).reduce((a, b) => a + b, 0);
  const probs = Object.fromEntries(Object.entries(exps).map(([k, v]) => [k, Number((v / sumExp).toFixed(3))]));

  return {
    pattern: bestPat,
    confidence: margin >= 2.2 ? 'high' : margin >= 0.9 ? 'medium' : 'low',
    scores: probs
  };
}

/**
 * Pattern-aware WLAC/SCA-inspired 5-dimension barista scoring and primary issue diagnosis.
 * Calibrated for the 5 professional milk-foam states: silky, thin_blurry, coarse_bubbles, stratified (前淡后白), dry_stiff (过于干硬).
 */
export function evaluateBaristaScoring(sf, targetPattern, options = {}) {
  const pattern = targetPattern || sf.detectedPattern || 'heart';
  const hasVisibleArt = Boolean(sf.hasVisibleArt);
  const dryClumpScore = sf.dryClumpScore ?? 0;
  const stratifiedScore = sf.stratifiedScore ?? 0;

  // 1. Centering & Proportion (居中占比)
  let sizePenalty = 0;
  if (sf.fillRatio < 0.05) sizePenalty = 48;
  else if (sf.fillRatio < 0.10) sizePenalty = (0.10 - sf.fillRatio) * 340;
  else if (sf.fillRatio < 0.16) sizePenalty = (0.16 - sf.fillRatio) * 145;
  else if (sf.fillRatio > 0.62) sizePenalty = (sf.fillRatio - 0.62) * 110;
  if (pattern === 'heart' && sf.fillRatio >= 0.10 && sf.fillRatio < 0.20) {
    sizePenalty += (0.20 - sf.fillRatio) * 115;
  }
  const centeringScore = Math.round(
    clamp(96 - Math.max(0, sf.radialOffset - 0.045) * 145 - sizePenalty, 30, 96)
  );

  // 2. True Pattern Symmetry (左右对称 — phase-tolerant for multi-layer tulips/rosettas, strict for solid/hearts!)
  const isLayeredOrRibbed =
    pattern === 'rosetta' ||
    sf.p75Fine >= 7 ||
    (pattern === 'tulip' && sf.meanInnerCoarse >= 2.4);
  const effMaskIoU = isLayeredOrRibbed ? (sf.wiggleMaskIoU ?? sf.internalMaskIoU) : sf.internalMaskIoU;
  const coreSym = sf.validFeat
    ? isLayeredOrRibbed
      ? effMaskIoU * 0.50 + sf.widthBalanceSym * 0.36 + sf.internalLumSym * 0.14
      : effMaskIoU * 0.44 + sf.widthBalanceSym * 0.34 + sf.internalLumSym * 0.22
    : sf.bestIntrinsicSym;
  const symBase = isLayeredOrRibbed
    ? clamp((coreSym - 0.39) / 0.45, 0, 1) * 96
    : clamp((coreSym - 0.43) / 0.46, 0, 1) * 96;
  const axisPen = Math.max(0, Math.abs(sf.offRightPattern) - 0.07) * 32;
  const lobePen =
    pattern === 'heart' && sf.upperLobeBalance != null ? Math.max(0, 0.92 - sf.upperLobeBalance) * 115 : 0;
  const symTailPen = pattern !== 'solid' ? sf.tailSeverity * 8 : 0;
  const drySymPen = dryClumpScore >= 0.50 ? (dryClumpScore - 0.35) * 32 : 0;
  const tornHeartSymPen = pattern === 'heart' && sf.topCleftDepth > 0.265 ? Math.min(18, (sf.topCleftDepth - 0.265) * 125) : 0;
  const symmetryScore = Math.round(
    clamp(hasVisibleArt ? symBase - axisPen - lobePen - symTailPen - drySymPen - tornHeartSymPen : 38, 34, 96)
  );

  // 3. Contrast & Crema Canvas Cleanliness (黑白对比与底色洁净)
  const isPaleWashedCrema = sf.cremaSatMedian < 0.39;
  const effectiveOuterLeak =
    isPaleWashedCrema || sf.fillRatio < 0.16 ? sf.outerWhiteLeak : Math.max(0, sf.outerWhiteLeak - 0.08);
  const palePen =
    (isPaleWashedCrema ? Math.max(0, sf.cremaMedian - 150) * 1.05 : Math.max(0, sf.cremaMedian - 188) * 0.32) +
    Math.max(0, effectiveOuterLeak - 0.035) * 165;
  const rawDirtyPen = Math.max(0, 0.86 - sf.canvasCleanliness) * 30 + Math.max(0, sf.paleSwirlRatio - 0.055) * 52;
  const dirtyCanvasPen = stratifiedScore >= 0.45 ? rawDirtyPen * 0.40 : rawDirtyPen;
  const fuzzyContrastPen = Math.min(24, Math.max(0, sf.haloRatio - 0.22) * 66) + Math.max(0, 0.38 - sf.edgeSharpness) * 56;
  const stratContrastPen = stratifiedScore >= 0.45 ? (stratifiedScore - 0.35) * 14 : 0;
  const rawContrast = 48 + clamp(sf.effectiveContrastGap / 85, 0, 1.08) * 46;
  const contrastScore = Math.round(clamp(rawContrast - palePen - dirtyCanvasPen - fuzzyContrastPen - stratContrastPen, 34, 96));

  // 4. Microfoam Texture & Professional Milk-State Fidelity (奶泡细腻 — catches coarse bubbles, dry stiff clumps, stratified & watery foam!)
  const isStratPinholes = stratifiedScore >= 0.72 && sf.macroBubbleCount <= 3 && sf.foamPitPct < 1.5;
  const macroBubPen = isStratPinholes
    ? sf.macroBubbleCount * 4.5
    : sf.macroBubbleCount === 0
    ? 0
    : sf.macroBubbleCount === 1
    ? 4
    : sf.macroBubbleCount === 2
    ? 11
    : Math.min(54, 24 + (sf.macroBubbleCount - 2) * 9.0);
  const pitPen = Math.max(0, sf.foamPitPct - 1.2) * 14;
  const distinctTight = sf.cremaTightBubbleCount || 0;
  const distinctSmall = sf.cremaSmallBubbleCount || 0;
  // Penalize scattered 1.5-3mm small crema bubbles above the clean-espresso noise floor (tight <= 2, small <= 4)
  const smallBubPen = Math.min(
    28,
    Math.max(0, distinctTight - 2) * 5.2 + Math.max(0, distinctSmall - 4) * 2.6
  );
  const roughPen = Math.max(0, sf.foamRoughness - 8.6) * 3.4;
  const haloPen = Math.min(24, Math.max(0, sf.haloRatio - 0.21) * 60);
  const softEdgeTexPen = Math.max(0, 0.42 - sf.edgeSharpness) * 66;
  const dryTexPen = dryClumpScore >= 0.45 ? dryClumpScore * 54 : 0;
  // Avoid double-stacking stratified penalty on top of existing haloPen + roughPen!
  const stratTexPen = stratifiedScore >= 0.45 ? Math.max(0, stratifiedScore * 28 - (haloPen + roughPen) * 0.82) : 0;
  // Low-contrast pale blurry foam (thin/watery milk) should never score café-grade 90+ microfoam!
  const wateryTexPen =
    sf.effectiveContrastGap < 56 && sf.edgeSharpness < 0.42 && sf.cremaSatMedian < 0.44
      ? clamp((56 - sf.effectiveContrastGap) / 14, 0, 1) * 20
      : 0;
  let textureScore = Math.round(
    clamp(
      95 - macroBubPen - pitPen - smallBubPen - roughPen - haloPen - softEdgeTexPen - dryTexPen - stratTexPen - wateryTexPen,
      32,
      96
    )
  );
  if (options.foamFeel === 'thick') textureScore = Math.round(clamp(textureScore - 4, 32, 96));
  if (options.foamFeel === 'thin') textureScore = Math.round(clamp(textureScore - 5, 32, 96));

  // 5. Pattern Definition & Structural Fidelity (花型完整与边缘锐度)
  let defScore = 64 + sf.edgeSharpness * 32; // Crisp -> 92..96, soft/fuzzy -> 64..77
  const tailDefPen =
    pattern !== 'solid' ? sf.tailSeverity * 26 + (sf.hasDripDot ? 5 : 0) + (sf.topRimSmear ? 6 : 0) : 0;
  // Coarse bubbles visibly break foam boundaries & fracture lines (capped combined with tail so bubbly pours don't collapse to 30!)
  const bubDefPen = !isStratPinholes && sf.macroBubbleCount >= 3 ? Math.min(26, (sf.macroBubbleCount - 2) * 6.5) : 0;
  const defHaloScale = bubDefPen >= 16 ? 0.55 : 1.0;
  defScore -= Math.min(22, Math.max(0, sf.haloRatio - 0.20) * 55) * defHaloScale;
  if (!hasVisibleArt || sf.fillRatio < 0.05) defScore -= 38;
  else if (sf.fillRatio < 0.10) defScore -= (0.10 - sf.fillRatio) * 260;

  defScore -= Math.min(34, tailDefPen + bubDefPen);
  if (sf.effectiveContrastGap < 56 && sf.edgeSharpness < 0.42 && sf.cremaSatMedian < 0.44) {
    defScore -= clamp((56 - sf.effectiveContrastGap) / 16, 0, 1) * 14;
  }

  if (dryClumpScore >= 0.45) {
    defScore -= dryClumpScore * 32;
  }
  if (stratifiedScore >= 0.45) {
    defScore -= Math.max(0, stratifiedScore * 16 - tailDefPen * 0.55);
  }

  let anatomyPenalty = 0;
  if (sf.validFeat) {
    if (pattern === 'tulip') {
      const effLayers = Math.max(sf.pairedCoarseMin, Math.round(sf.meanInnerCoarse), sf.stackedCompCount);
      if (effLayers < 2) anatomyPenalty += 16;
      const isCleanStackedTop =
        sf.stackedCompCount >= 3 && sf.meanValleyDepthNorm >= 0.75 && sf.spineWhiteFrac <= 0.72;
      if (sf.collapsedTopFlame >= 0.55 && !isCleanStackedTop) {
        anatomyPenalty += (sf.collapsedTopFlame - 0.48) * 26;
      }
      if (sf.meanValleyDepthNorm < 0.45) anatomyPenalty += (0.45 - sf.meanValleyDepthNorm) * 38;
      if (sf.spineWhiteFrac > 0.78 && sf.meanValleyDepthNorm < 0.72) anatomyPenalty += 8;
    } else if (pattern === 'heart') {
      if (sf.topCleftDepth < 0.03) anatomyPenalty += 14;
      else if (sf.topCleftDepth < 0.055) anatomyPenalty += 5;
      else if (sf.topCleftDepth > 0.265) anatomyPenalty += Math.min(24, (sf.topCleftDepth - 0.265) * 210);
      if (sf.tipTaperRatio > 0.62) anatomyPenalty += 12;
      if (sf.radialRipple > 0.11) anatomyPenalty += (sf.radialRipple - 0.10) * 140;
      if (sf.upperLobeBalance != null && sf.upperLobeBalance < 0.90) anatomyPenalty += (0.90 - sf.upperLobeBalance) * 85;
    } else if (pattern === 'rosetta') {
      const minSide = Math.min(sf.maxFineL, sf.maxFineR);
      if (minSide < 5) anatomyPenalty += (5 - minSide) * 5.5;
      if (sf.vertStripeEnergy < 0.145) anatomyPenalty += (0.145 - sf.vertStripeEnergy) * 160;
      if (sf.meanValleyDepthNorm < 0.50) anatomyPenalty += (0.50 - sf.meanValleyDepthNorm) * 34;
    } else if (pattern === 'solid') {
      const isCleanMonk =
        sf.mainCircularity >= 0.72 && sf.radialRipple <= 0.035 && sf.solidity >= 0.68 && dryClumpScore < 0.45;
      if (isCleanMonk) {
        defScore = Math.max(defScore, 88 - Math.max(0, 0.45 - sf.edgeSharpness) * 24);
      } else {
        anatomyPenalty += 22 + Math.max(0, 0.70 - sf.mainCircularity) * 38 + Math.max(0, sf.radialRipple - 0.03) * 180;
      }
    }
  } else {
    anatomyPenalty += 28;
  }

  // Severely distorted/asymmetric shape also reduces pattern definition!
  if (symmetryScore < 65) anatomyPenalty += (65 - symmetryScore) * 0.60;
  defScore -= Math.max(0, 0.75 - sf.canvasCleanliness) * 18;
  defScore -= Math.max(0, anatomyPenalty);
  const definitionScore = Math.round(clamp(defScore, 30, 96));

  // Composite Raw Execution Score (5-dim WLAC/SCA weighted + weak-link anchor)
  const weightedAvg =
    definitionScore * 0.27 +
    symmetryScore * 0.21 +
    textureScore * 0.21 +
    contrastScore * 0.17 +
    centeringScore * 0.14;
  const minDim = Math.min(definitionScore, symmetryScore, textureScore, contrastScore, centeringScore);

  let severeDefectPen = 0;
  if (pattern !== 'solid' && sf.tailSeverity >= 0.50 && sf.macroBubbleCount < 4) severeDefectPen += sf.tailSeverity * 4.5;
  if (sf.macroBubbleCount >= 4) severeDefectPen += Math.min(7.5, 3.5 + (sf.macroBubbleCount - 4) * 1.1);
  if (sf.canvasCleanliness < 0.55) severeDefectPen += (0.55 - sf.canvasCleanliness) * 12;
  if (dryClumpScore >= 0.55) severeDefectPen += (dryClumpScore - 0.45) * 14;
  if (pattern === 'heart' && sf.topCleftDepth >= 0.29) severeDefectPen += Math.min(7, (sf.topCleftDepth - 0.27) * 60);

  // Mild floor lift for readable thin/watery pours (prevents quadruple-penalizing halo down to 44 when pattern is readable!)
  let rawExec = weightedAvg * 0.77 + minDim * 0.23 - severeDefectPen;
  if (
    pattern !== 'solid' &&
    sf.effectiveContrastGap < 62 &&
    sf.haloRatio >= 0.30 &&
    sf.macroBubbleCount <= 1 &&
    dryClumpScore < 0.35 &&
    sf.fillRatio >= 0.10
  ) {
    rawExec = Math.max(rawExec, 54 + clamp((symmetryScore - 45) / 50, 0, 1) * 7);
  }

  // --- DUAL-TRACK POSITIVE BARISTA MERIT INDICATORS (正向加分指标: 0..18 pts) ---
  // Avoiding defects alone only reaches the defect-free base ceiling (~79 = "无明显硬伤 · 稳步合格").
  // Reaching 80+ (业余高手) and 90+ (咖啡馆水准) must be actively earned via observable craft merits!
  const positiveMerits = [];

  // 1) Silky Gloss Microfoam (丝滑镜面微奶泡: 0..3.5 pts)
  let meritSilky = 0;
  if (
    sf.macroBubbleCount === 0 &&
    distinctTight <= 2 &&
    distinctSmall <= 4 &&
    sf.foamPitPct <= 0.65 &&
    sf.foamRoughness <= 9.2 &&
    sf.haloRatio <= 0.14 &&
    dryClumpScore < 0.25 &&
    stratifiedScore < 0.30
  ) {
    const smoothTerm = clamp((9.2 - sf.foamRoughness) / 1.8, 0.2, 1);
    const crispHaloTerm = clamp((0.14 - sf.haloRatio) / 0.08, 0.2, 1);
    meritSilky = 3.5 * (smoothTerm * 0.55 + crispHaloTerm * 0.45);
  } else if (
    sf.macroBubbleCount <= 1 &&
    distinctTight <= 2 &&
    distinctSmall <= 4 &&
    sf.foamPitPct <= 0.80 &&
    sf.foamRoughness <= 9.0 &&
    sf.haloRatio <= 0.12 &&
    dryClumpScore < 0.25 &&
    stratifiedScore < 0.30
  ) {
    meritSilky = 1.6 * clamp((9.0 - sf.foamRoughness) / 1.6, 0.25, 1);
  }
  if (meritSilky >= 2.1) {
    positiveMerits.push({ id: 'silky_gloss', label: '丝滑镜面奶泡', pts: Number(meritSilky.toFixed(1)) });
  }

  // 2) Razor-Sharp Foam-to-Crema Edge (轮廓边缘锐利: 0..3.5 pts)
  let meritEdge = 0;
  if (
    sf.edgeSharpness >= 0.52 &&
    sf.haloRatio <= 0.16 &&
    sf.effectiveContrastGap >= 60 &&
    sf.macroBubbleCount <= 1 &&
    sf.tailSeverity < 0.35
  ) {
    const shTerm = clamp((sf.edgeSharpness - 0.50) / 0.35, 0, 1);
    const hlTerm = clamp((0.16 - sf.haloRatio) / 0.10, 0.2, 1);
    meritEdge = 3.5 * (shTerm * 0.72 + hlTerm * 0.28);
  }
  if (meritEdge >= 2.1) {
    positiveMerits.push({ id: 'razor_edge', label: '轮廓边缘锐利', pts: Number(meritEdge.toFixed(1)) });
  }

  // 3) Rich High-Contrast Clean Crema Canvas (高反差焦糖底色: 0..3.0 pts)
  let meritCanvas = 0;
  if (
    sf.effectiveContrastGap >= 74 &&
    sf.cremaSatMedian >= 0.47 &&
    sf.canvasCleanliness >= 0.88 &&
    sf.paleSwirlRatio <= 0.052 &&
    effectiveOuterLeak <= 0.045
  ) {
    const gapTerm = clamp((sf.effectiveContrastGap - 72) / 22, 0.15, 1);
    const satTerm = clamp((sf.cremaSatMedian - 0.46) / 0.11, 0.2, 1);
    const cleanTerm = clamp((sf.canvasCleanliness - 0.85) / 0.13, 0.2, 1);
    meritCanvas = 3.0 * (gapTerm * 0.45 + satTerm * 0.30 + cleanTerm * 0.25);
  }
  if (meritCanvas >= 1.8) {
    positiveMerits.push({ id: 'rich_canvas', label: '高反差焦糖底', pts: Number(meritCanvas.toFixed(1)) });
  }

  // 4) Golden Centered & Symmetric Composition (黄金居中对称: 0..3.5 pts)
  let meritFrame = 0;
  if (sf.fillRatio >= 0.175 && sf.fillRatio <= 0.52 && sf.radialOffset <= 0.145 && symmetryScore >= 84) {
    const sizeOpt =
      sf.fillRatio < 0.20
        ? clamp((sf.fillRatio - 0.175) / 0.025, 0.2, 1)
        : sf.fillRatio > 0.44
        ? clamp((0.54 - sf.fillRatio) / 0.10, 0.35, 1)
        : 1.0;
    const ctrTerm = clamp((0.15 - sf.radialOffset) / 0.10, 0.2, 1);
    const symTerm = clamp((symmetryScore - 82) / 14, 0.2, 1);
    meritFrame = 3.5 * (sizeOpt * 0.30 + ctrTerm * 0.35 + symTerm * 0.35);
  }
  if (meritFrame >= 2.1) {
    positiveMerits.push({ id: 'golden_frame', label: '黄金居中对称', pts: Number(meritFrame.toFixed(1)) });
  }

  // 5) Pattern-Specific Advanced Barista Craftsmanship (高阶花型工艺: 0..4.5 pts)
  let meritCraft = 0;
  let craftLabel = '花型工艺扎实';
  if (sf.validFeat && hasVisibleArt && dryClumpScore < 0.40) {
    if (pattern === 'tulip') {
      const effLayers = Math.max(sf.pairedCoarseMin, Math.round(sf.meanInnerCoarse), sf.stackedCompCount);
      const sepTerm = clamp((sf.meanValleyDepthNorm - 0.48) / 0.28, 0, 1);
      const cleanTop =
        sf.collapsedTopFlame < 0.50 || (sf.stackedCompCount >= 3 && sf.meanValleyDepthNorm >= 0.72) ? 1 : 0.45;
      const tailClean = sf.tailSeverity < 0.30 ? 1 : 0.3;
      if (effLayers >= 4) {
        meritCraft = 4.5 * (0.55 + 0.45 * sepTerm) * cleanTop * tailClean;
        craftLabel = '多层立体郁金香';
      } else if (effLayers === 3) {
        meritCraft = 3.8 * (0.45 + 0.55 * sepTerm) * cleanTop * tailClean;
        craftLabel = '三层立体郁金香';
      } else if (effLayers === 2) {
        meritCraft = 2.0 * (0.50 + 0.50 * sepTerm) * cleanTop * tailClean;
        craftLabel = '双层清晰郁金香';
      }
    } else if (pattern === 'rosetta') {
      const minSide = Math.min(sf.maxFineL, sf.maxFineR);
      const ribTerm = clamp((minSide - 4) / 3.5, 0, 1);
      const energyTerm = clamp((sf.vertStripeEnergy - 0.145) / 0.055, 0, 1);
      const sepTerm = clamp((sf.meanValleyDepthNorm - 0.48) / 0.28, 0, 1);
      const tailClean = sf.tailSeverity < 0.30 ? 1 : 0.3;
      meritCraft = 4.5 * (ribTerm * 0.42 + energyTerm * 0.33 + sepTerm * 0.25) * tailClean;
      craftLabel = '细腻对称树叶纹';
    } else if (pattern === 'heart') {
      // Optimal classic heart cleft is 0.12..0.25; deeply torn/split tops (>0.265) cannot earn heart craft merit!
      const cleftTerm =
        sf.topCleftDepth > 0.26
          ? clamp((0.31 - sf.topCleftDepth) / 0.05, 0, 1)
          : clamp((sf.topCleftDepth - 0.055) / 0.065, 0, 1);
      const lobeTerm = sf.upperLobeBalance != null ? clamp((sf.upperLobeBalance - 0.90) / 0.07, 0, 1) : 0.6;
      const tipTerm = clamp((0.52 - sf.tipTaperRatio) / 0.24, 0.2, 1);
      const sizeTerm = clamp((sf.fillRatio - 0.18) / 0.10, 0.1, 1);
      const cleanContour = clamp((0.095 - sf.radialRipple) / 0.055, 0.25, 1);
      const tailClean = sf.tailSeverity < 0.30 ? 1 : 0.3;
      const intactTopScale = sf.topCleftDepth >= 0.29 ? 0.25 : 1.0;
      meritCraft =
        4.2 *
        (cleftTerm * 0.30 + lobeTerm * 0.22 + tipTerm * 0.18 + sizeTerm * 0.15 + cleanContour * 0.15) *
        tailClean *
        intactTopScale;
      craftLabel = '饱满精致心形';
    } else if (pattern === 'solid') {
      // Level-1 Monk's Head caps craft at +1.4 so a plain white circle earns ~84-87 (Strong Amateur), never 96!
      const isCleanMonk = sf.mainCircularity >= 0.72 && sf.radialRipple <= 0.035 && sf.solidity >= 0.68;
      if (isCleanMonk) {
        const roundTerm = clamp((sf.mainCircularity - 0.72) / 0.18, 0.3, 1);
        meritCraft = 1.4 * roundTerm;
        craftLabel = '圆满规整白心';
      }
    }
  }
  if (meritCraft >= (pattern === 'solid' ? 0.85 : 2.3)) {
    positiveMerits.push({ id: 'pattern_craft', label: craftLabel, pts: Number(meritCraft.toFixed(1)) });
  }

  // Defect gate: cups with genuine primary foam/tail/washout defects cannot earn full positive merit boosts!
  const hasSevereDefect =
    dryClumpScore >= 0.50 ||
    sf.macroBubbleCount >= 4 ||
    sf.foamPitPct >= 2.2 ||
    !hasVisibleArt ||
    sf.fillRatio < 0.08;
  const hasModerateFoamDefect =
    stratifiedScore >= 0.55 ||
    sf.macroBubbleCount >= 3 ||
    sf.haloRatio >= 0.32 ||
    (sf.effectiveContrastGap < 56 && sf.edgeSharpness < 0.42 && sf.cremaSatMedian < 0.44) ||
    (sf.effectiveContrastGap < 56 && sf.cremaMedian >= 156 && isPaleWashedCrema);
  const hasTornHeart = pattern === 'heart' && sf.topCleftDepth >= 0.29;
  const hasTailDefect = pattern !== 'solid' && sf.tailSeverity >= 0.45;
  const hasGeometryDefect =
    Math.abs(sf.offRightPattern) >= 0.12 ||
    Math.abs(sf.offDownPattern) >= 0.16 ||
    symmetryScore < 76 ||
    (contrastScore < 74 && (sf.canvasCleanliness < 0.84 || sf.paleSwirlRatio >= 0.10));

  let defectGate = 1.0;
  if (hasSevereDefect) defectGate = 0.0;
  else if (hasTornHeart) defectGate = 0.15;
  else if (hasModerateFoamDefect) defectGate = 0.22;
  else if (hasTailDefect) defectGate = 0.32;
  else if (hasGeometryDefect) defectGate = 0.62;

  const rawPositiveSum = meritSilky + meritEdge + meritCanvas + meritFrame + meritCraft;
  const positiveBonus = Number((rawPositiveSum * defectGate).toFixed(1));
  const filteredMerits =
    defectGate >= 0.55
      ? positiveMerits.map((pm) => ({ ...pm, pts: Number((pm.pts * defectGate).toFixed(1)) }))
      : [];

  // Piecewise base execution curve: preserves calibrated <66 defect scores verbatim,
  // and maps defect-free execution [66..96] into base [66..79] so 80+ / 90+ MUST be earned via positive merits!
  const baseScore = rawExec <= 66 ? rawExec : 66 + (rawExec - 66) * 0.433;
  const maxTotal = pattern === 'solid' ? 87 : 96;
  const totalScore = Math.round(clamp(baseScore + positiveBonus, 34, maxTotal));

  // Primary Barista Issue Decision Tree (calibrated with all 5 professional milk-foam states!)
  let issueId = 'great_next';
  if (dryClumpScore >= 0.55 && sf.macroBubbleCount <= 3) {
    issueId = 'dry_stiff';
  } else if (stratifiedScore >= 0.72 && sf.macroBubbleCount <= 3 && sf.foamPitPct < 1.5) {
    issueId = 'stratified';
  } else if (
    sf.macroBubbleCount >= 3 ||
    sf.foamPitPct >= 2.2 ||
    (sf.foamRoughness >= 13.5 && dryClumpScore < 0.50)
  ) {
    if (pattern !== 'solid' && sf.tailSeverity >= 0.72 && sf.macroBubbleCount <= 5) {
      issueId = 'heavy_tail';
    } else {
      issueId = 'coarse_bubbles';
    }
  } else if (stratifiedScore >= 0.55) {
    issueId = 'stratified';
  } else if (
    sf.haloRatio >= 0.35 ||
    (sf.edgeSharpness < 0.22 && sf.haloRatio >= 0.18) ||
    (sf.haloRatio >= 0.22 && sf.fillRatio < 0.12 && sf.foamRoughness >= 6.5) ||
    (sf.effectiveContrastGap < 54 && sf.edgeSharpness < 0.40 && sf.cremaSatMedian < 0.44 && sf.haloRatio >= 0.14)
  ) {
    issueId = 'thin_blurry';
  } else if (
    (sf.effectiveContrastGap < 56 && sf.cremaMedian >= 156 && isPaleWashedCrema) ||
    (effectiveOuterLeak >= 0.08 && sf.effectiveContrastGap < 64 && sf.haloRatio >= 0.20)
  ) {
    issueId = 'washed_out';
  } else if (!hasVisibleArt || sf.fillRatio < 0.08) {
    issueId = 'too_small';
  } else if (pattern !== 'solid' && sf.tailSeverity >= 0.45) {
    issueId = 'heavy_tail';
  } else if (contrastScore < 76 && (sf.canvasCleanliness < 0.64 || sf.paleSwirlRatio >= 0.14)) {
    issueId = 'dirty_canvas';
  } else if ((definitionScore < 68 && anatomyPenalty >= 12) || (hasTornHeart && definitionScore < 78)) {
    issueId = 'collapsed_shape';
  } else if (
    Math.abs(sf.offRightPattern) >= 0.12 &&
    Math.abs(sf.offRightPattern) >= Math.abs(sf.offDownPattern) * 0.85
  ) {
    issueId = sf.offRightPattern > 0 ? 'offset_right' : 'offset_left';
  } else if (Math.abs(sf.offDownPattern) >= 0.16) {
    issueId = sf.offDownPattern > 0 ? 'offset_low' : 'offset_high';
  } else if (symmetryScore < 74) {
    issueId = 'tilted';
  } else if (totalScore < 78 && minDim < 74) {
    const dims = [
      { id: dryClumpScore >= 0.45 ? 'dry_stiff' : 'collapsed_shape', v: definitionScore },
      { id: 'tilted', v: symmetryScore },
      { id: stratifiedScore >= 0.45 ? 'stratified' : 'coarse_bubbles', v: textureScore },
      { id: 'dirty_canvas', v: contrastScore },
      {
        id:
          Math.abs(sf.offRightPattern) >= Math.abs(sf.offDownPattern)
            ? sf.offRightPattern > 0
              ? 'offset_right'
              : 'offset_left'
            : sf.offDownPattern > 0
            ? 'offset_low'
            : 'offset_high',
        v: centeringScore
      }
    ].sort((a, b) => a.v - b.v);
    issueId = dims[0].id;
  }

  return {
    metrics: {
      total: totalScore,
      definition: definitionScore,
      symmetry: symmetryScore,
      centering: centeringScore,
      contrast: contrastScore,
      texture: textureScore,
      baseScore: Math.round(baseScore),
      positiveBonus
    },
    positiveMerits: filteredMerits,
    issueId
  };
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
  const hsvSats = new Float32Array(size * size);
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

  const foamThreshold = clamp(
    Math.max(cremaMedian + Math.max(28, dynamicRange * 0.35), p92 - dynamicRange * 0.34),
    165,
    226
  );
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

  // Continuous smoothed pattern luminance-contrast field:
  // On ultra-pale low-contrast milky cups, subtract a coarse local mean so cup-wide shadow gradients never hijack the spine!
  const patRaw = new Float32Array(size * size);
  const lumDenom = Math.max(30, p92 - cremaMedian);
  const isVeryPaleCup = lumGap < 58 && cremaSatMedian < 0.40;
  let localBg = null;
  if (isVeryPaleCup) {
    // Fast coarse 4x4 downsampled local baseline (subtracts cup-wide shadows while preserving faint tulip/rosetta petals!)
    const gN = 4;
    const cell = size / gN;
    const gSum = new Float32Array(gN * gN);
    const gCnt = new Float32Array(gN * gN);
    for (let y = 2; y < size - 2; y += 2) {
      const gy = Math.min(gN - 1, (y / cell) | 0);
      const row = y * size;
      for (let x = 2; x < size - 2; x += 2) {
        const p = row + x;
        if (!insideMask[p]) continue;
        const gx = Math.min(gN - 1, (x / cell) | 0);
        const gi = gy * gN + gx;
        gSum[gi] += lums[p];
        gCnt[gi] += 1;
      }
    }
    const gVal = new Float32Array(gN * gN);
    for (let i = 0; i < gN * gN; i++) gVal[i] = gCnt[i] > 2 ? gSum[i] / gCnt[i] : cremaMedian;
    localBg = new Float32Array(size * size);
    for (let y = 1; y < size - 1; y++) {
      const fyG = clamp(y / cell - 0.5, 0, gN - 1.001);
      const y0 = fyG | 0;
      const ty = fyG - y0;
      const row = y * size;
      for (let x = 1; x < size - 1; x++) {
        const fxG = clamp(x / cell - 0.5, 0, gN - 1.001);
        const x0 = fxG | 0;
        const tx = fxG - x0;
        const i00 = y0 * gN + x0;
        const v0 = gVal[i00] + (gVal[i00 + 1] - gVal[i00]) * tx;
        const v1 = gVal[i00 + gN] + (gVal[i00 + gN + 1] - gVal[i00 + gN]) * tx;
        localBg[row + x] = v0 + (v1 - v0) * ty;
      }
    }
  }

  const patFloor = cremaMedian + Math.max(12, lumDenom * 0.26);
  const patRange = Math.max(22, p92 - patFloor);
  const satDenom = Math.max(0.14, cremaSatMedian * 0.65);
  for (let y = 1; y < size - 1; y++) {
    const dy = y - half;
    const row = y * size;
    for (let x = 1; x < size - 1; x++) {
      const p = row + x;
      if (!insideMask[p]) continue;
      const distR = Math.hypot(x - half, dy) / innerR;
      if (distR > 0.89) continue;
      const edgeFade = distR > 0.84 ? clamp((0.89 - distR) / 0.05, 0, 1) : 1;
      if (isVeryPaleCup && localBg) {
        const locExcess = Math.max(0, lums[p] - (localBg[p] + 4));
        const globExcess = Math.max(0, lums[p] - (cremaMedian + 8));
        const satW = clamp((cremaSatMedian + 0.04 - hsvSats[p]) / Math.max(0.12, cremaSatMedian * 0.72), 0.20, 1.0);
        patRaw[p] = clamp((locExcess / Math.max(18, lumGap * 0.75)) * 0.70 + (globExcess / patRange) * 0.30, 0, 1) * satW * edgeFade;
      } else {
        const excess = Math.max(0, lums[p] - patFloor);
        const satW = clamp((cremaSatMedian + 0.05 - hsvSats[p]) / satDenom, 0.12, 1.0);
        patRaw[p] = clamp((excess / patRange) * satW, 0, 1) * edgeFade;
      }
    }
  }

  // Light 3-tap Gaussian [1, 2, 1]/4 -> smooths pixel aliasing while keeping sharp heart clefts & fine rosetta ribs intact!
  const patTmp = new Float32Array(size * size);
  const patSmooth = new Float32Array(size * size);
  for (let y = 2; y < size - 2; y++) {
    const row = y * size;
    for (let x = 2; x < size - 2; x++) {
      const p = row + x;
      if (!insideMask[p]) continue;
      patTmp[p] = (patRaw[p - 1] + patRaw[p] * 2 + patRaw[p + 1]) * 0.25;
    }
  }
  for (let y = 2; y < size - 2; y++) {
    const row = y * size;
    for (let x = 2; x < size - 2; x++) {
      const p = row + x;
      if (!insideMask[p]) continue;
      patSmooth[p] = (patTmp[p - size] + patTmp[p] * 2 + patTmp[p + size]) * 0.25;
    }
  }

  let softSumX = 0;
  let softSumY = 0;
  let softSumW = 0;
  for (let y = 2; y < size - 2; y += 2) {
    const row = y * size;
    for (let x = 2; x < size - 2; x += 2) {
      const v = patSmooth[row + x];
      if (v > 0.18) {
        const w = v * v;
        softSumX += x * w;
        softSumY += y * w;
        softSumW += w;
      }
    }
  }
  const fxSoft = softSumW > 8 ? softSumX / softSumW : fx;
  const fySoft = softSumW > 8 ? softSumY / softSumW : fy;

  let maxFoamDist = innerR * 0.44;
  for (let y = 2; y < size - 2; y += 2) {
    for (let x = 2; x < size - 2; x += 2) {
      const p = y * size + x;
      if (foamMask[p] || patSmooth[p] >= 0.34) {
        const d = Math.hypot(x - fxSoft, y - fySoft);
        if (d > maxFoamDist) maxFoamDist = d;
      }
    }
  }
  const symRoiR = Math.min(innerR * 0.90, maxFoamDist * 1.12);
  const symRoiR2 = symRoiR * symRoiR;

  const sampleBilinear = (arr, x, y) => {
    const x0 = x | 0;
    const y0 = y | 0;
    const tx = x - x0;
    const ty = y - y0;
    const i00 = y0 * size + x0;
    const v0 = arr[i00] + (arr[i00 + 1] - arr[i00]) * tx;
    const v1 = arr[i00 + size] + (arr[i00 + size + 1] - arr[i00 + size]) * tx;
    return v0 + (v1 - v0) * ty;
  };

  // --- Full 180-Degree Rotation-Invariant Continuous Bilateral Symmetry Spine Search (ZERO camera-angle bias!) ---
  const hardSymWeight = clamp((fillRatio - 0.14) / 0.10, 0, 1) * 0.36;
  const lumSymWeight = fillRatio < 0.15 ? 0.38 : 0.24;
  const softSymWeight = 1 - hardSymWeight - lumSymWeight;

  const evalSymmetryAt = (deg, lateralShift = 0, step = 3) => {
    const rad = (deg * Math.PI) / 180;
    const nx = Math.cos(rad);
    const ny = Math.sin(rad);
    const centerX = fxSoft + lateralShift * nx;
    const centerY = fySoft + lateralShift * ny;

    let patDiff = 0;
    let patSum = 0;
    let diffSum = 0;
    let pairW = 0;
    let foamOverlap = 0;
    let foamUnion = 0;

    const yMin = Math.max(2, Math.floor(centerY - symRoiR));
    const yMax = Math.min(size - 3, Math.ceil(centerY + symRoiR));
    const xMin = Math.max(2, Math.floor(centerX - symRoiR));
    const xMax = Math.min(size - 3, Math.ceil(centerX + symRoiR));

    for (let y = yMin; y < yMax; y += step) {
      const dy0 = y - centerY;
      const row = y * size;
      for (let x = xMin; x < xMax; x += step) {
        const dx0 = x - centerX;
        if (dx0 * dx0 + dy0 * dy0 > symRoiR2) continue;
        const p = row + x;
        if (!insideMask[p]) continue;
        const proj = dx0 * nx + dy0 * ny;
        if (proj <= 0) continue;

        const mxf = x - 2 * proj * nx;
        const myf = y - 2 * proj * ny;
        if (mxf < 2 || mxf >= size - 3 || myf < 2 || myf >= size - 3) continue;
        const mx = Math.round(mxf);
        const my = Math.round(myf);
        const mp = my * size + mx;
        if (!insideMask[mp]) continue;

        const pv = patSmooth[p];
        const mv = sampleBilinear(patSmooth, mxf, myf);
        const pTot = pv + mv;
        if (pTot > 0.14) {
          patDiff += Math.abs(pv - mv);
          patSum += pTot;
          const ml = sampleBilinear(lums, mxf, myf);
          const w = pTot * 0.5;
          diffSum += Math.abs(lums[p] - ml) * w;
          pairW += w;
        }
        if (hardSymWeight > 0 && (foamMask[p] || foamMask[mp])) {
          foamUnion++;
          if ((foamMask[p] && foamDilated[mp]) || (foamMask[mp] && foamDilated[p])) {
            foamOverlap++;
          }
        }
      }
    }

    const softDice = patSum > 6 ? clamp(1 - patDiff / patSum, 0, 1) : 0.5;
    const lumSym = pairW > 6 ? clamp(1 - diffSum / (pairW * Math.max(40, dynamicRange)), 0, 1) : 0.5;
    const maskIoU = foamUnion > 12 ? foamOverlap / foamUnion : softDice;
    const rawScore = softDice * softSymWeight + lumSym * lumSymWeight + maskIoU * hardSymWeight;
    const shiftReg = Math.abs(lateralShift) * 0.0008;
    return { score: rawScore - shiftReg, raw: rawScore, softDice };
  };

  // Bubble-proof, 100% rotation-invariant anatomical D1 polarity & stripe evaluator for any candidate axis (deg, axX, axY)
  const evalAxisStructure = (deg, axX, axY) => {
    const rad = (deg * Math.PI) / 180;
    const dX0 = -Math.sin(rad);
    const dY0 = Math.cos(rad);
    const rX0 = Math.cos(rad);
    const rY0 = Math.sin(rad);

    // Collect cleaned pattern points (ignore isolated 1-pixel specular bubble dots via 4-neighbor check!)
    const useSoft = fillRatio < 0.16;
    let minAl = 999, maxAl = -999, maxAc = 10;
    const pts = [];
    for (let y = 3; y < size - 3; y += 2) {
      const row = y * size;
      for (let x = 3; x < size - 3; x += 2) {
        const p = row + x;
        if (!insideMask[p]) continue;
        const isFoam =
          foamMask[p] && foamMask[p - 1] + foamMask[p + 1] + foamMask[p - size] + foamMask[p + size] >= 2;
        const isSoft = useSoft && patSmooth[p] >= 0.34;
        if (!isFoam && !isSoft) continue;
        const rFull = Math.hypot(x - half, y - half) / rect.radius;
        if (rFull > 0.88) continue;
        const along = (x - axX) * dX0 + (y - axY) * dY0;
        const across = (x - axX) * rX0 + (y - axY) * rY0;
        const absAc = Math.abs(across);
        if (along < minAl) minAl = along;
        if (along > maxAl) maxAl = along;
        if (absAc > maxAc) maxAc = absAc;
        pts.push({ along, across, absAc, rFull });
      }
    }

    if (pts.length < 30) {
      return { polUp: 0, polFlip: 0, polMag: 0, bestCleft: 0, stripeRatio: 1.0, flip: false };
    }

    // Robust trimmed bounds (3rd..97th percentile) so a single bubble near the rim NEVER distorts top/bottom!
    const alArr = pts.map((p) => p.along).sort((a, b) => a - b);
    const alLo = alArr[Math.floor(alArr.length * 0.025)];
    const alHi = alArr[Math.floor(alArr.length * 0.975)];
    const spanH = Math.max(18, alHi - alLo);
    const halfWP = Math.max(12, maxAc);

    const scoreDir = (sign) => {
      // sign = +1: top is alLo (negative along), bottom is alHi (positive along)
      // sign = -1: flipped 180°
      const lo = sign > 0 ? alLo : -alHi;
      const hi = sign > 0 ? alHi : -alLo;
      const topColMax = new Map();
      const botColMax = new Map();
      let topZoneW = 0, topZoneN = 0;
      let botZoneW = 0, botZoneN = 0;
      let botEndMaxAc = 0, topEndMaxAc = 0;
      let botTailHits = 0, topTailHits = 0;

      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        const al = pt.along * sign;
        const ac = pt.across * sign;
        const absAc = pt.absAc;
        const col = Math.round(ac * 0.5);

        if (al < lo + spanH * 0.48) {
          const reach = -al;
          const prev = topColMax.get(col);
          if (prev === undefined || reach > prev) topColMax.set(col, reach);
        }
        if (al > hi - spanH * 0.48) {
          const reach = al;
          const prev = botColMax.get(col);
          if (prev === undefined || reach > prev) botColMax.set(col, reach);
        }
        if (al >= lo + spanH * 0.10 && al <= lo + spanH * 0.36) {
          topZoneW += absAc;
          topZoneN++;
        }
        if (al >= hi - spanH * 0.20) {
          botZoneW += absAc;
          botZoneN++;
          if (absAc > botEndMaxAc) botEndMaxAc = absAc;
        }
        if (al <= lo + spanH * 0.20) {
          if (absAc > topEndMaxAc) topEndMaxAc = absAc;
        }
        if (absAc <= innerR * 0.13 && pt.rFull >= 0.72) {
          if (al > hi - spanH * 0.24) botTailHits++;
          if (al < lo + spanH * 0.24) topTailHits++;
        }
      }

      const topCtr = [], topShL = [], topShR = [];
      const ctrBinLimTop = Math.max(1, Math.round(halfWP * 0.08 * 0.5));
      const shBinLo = Math.max(2, Math.round(halfWP * 0.18 * 0.5));
      const shBinHi = Math.max(shBinLo + 1, Math.round(halfWP * 0.68 * 0.5));
      for (const [col, reach] of topColMax) {
        if (Math.abs(col) <= ctrBinLimTop) topCtr.push(reach);
        else if (col <= -shBinLo && col >= -shBinHi) topShL.push(reach);
        else if (col >= shBinLo && col <= shBinHi) topShR.push(reach);
      }
      let topCleft = 0;
      if (topShL.length >= 2 && topShR.length >= 2) {
        const cTop = topCtr.length >= 1 ? quantileOf(topCtr, 0.50, -lo - spanH * 0.45) : -lo - spanH * 0.45;
        const lTop = quantileOf(topShL, 0.75, cTop);
        const rTop = quantileOf(topShR, 0.75, cTop);
        const minLift = Math.min(lTop - cTop, rTop - cTop);
        const avgLift = 0.5 * (lTop + rTop) - cTop;
        topCleft = clamp((minLift > 0 ? avgLift : avgLift * 0.35) / spanH, -0.35, 0.35);
      }

      const botCtr = [], botShL = [], botShR = [];
      const ctrBinLimBot = Math.max(1, Math.round(halfWP * 0.10 * 0.5));
      for (const [col, reach] of botColMax) {
        if (Math.abs(col) <= ctrBinLimBot) botCtr.push(reach);
        else if (col <= -shBinLo && col >= -shBinHi) botShL.push(reach);
        else if (col >= shBinLo && col <= shBinHi) botShR.push(reach);
      }
      let botPoint = 0;
      if (botCtr.length >= 1 && botShL.length >= 2 && botShR.length >= 2) {
        const cBot = quantileOf(botCtr, 0.75, 0);
        const lBot = quantileOf(botShL, 0.70, cBot);
        const rBot = quantileOf(botShR, 0.70, cBot);
        const minTip = Math.min(cBot - lBot, cBot - rBot);
        const avgTip = cBot - 0.5 * (lBot + rBot);
        botPoint = clamp((minTip > 0 ? avgTip : avgTip * 0.35) / spanH, -0.35, 0.35);
      }

      const topW = topZoneW / Math.max(1, topZoneN);
      const botW = botZoneW / Math.max(1, botZoneN);
      const widthBias = clamp((topW - botW) / halfWP, -0.45, 0.45);
      // Only credit a rim-approaching tail if that end is genuinely narrow (stops wide upper-cup lobes flipping hearts!)
      const validBotTail = botEndMaxAc <= halfWP * 0.42 ? botTailHits : 0;
      const validTopTail = topEndMaxAc <= halfWP * 0.42 ? topTailHits : 0;
      const tailBias = clamp((validBotTail - validTopTail) / 14, -0.4, 0.8);
      const total = topCleft * 5.6 + botPoint * 4.2 + widthBias * 0.35 + tailBias * 0.85;
      return { total, topCleft, botPoint };
    };

    const up = scoreDir(1);
    const fl = scoreDir(-1);

    // Along-spine vs across-spine gradient oscillation ratio inside pattern (rosettas & tulips stack stripes along spine!)
    let alongGrad = 0;
    let acrossGrad = 0;
    let gradN = 0;
    for (let y = 6; y < size - 6; y += 3) {
      const row = y * size;
      for (let x = 6; x < size - 6; x += 3) {
        const p = row + x;
        if (!insideMask[p] || patSmooth[p] < 0.18) continue;
        const dx0 = x - axX;
        const dy0 = y - axY;
        if (dx0 * dx0 + dy0 * dy0 > symRoiR2) continue;
        const gx = lums[p + 2] - lums[p - 2];
        const gy = lums[p + 2 * size] - lums[p - 2 * size];
        alongGrad += Math.abs(gx * dX0 + gy * dY0);
        acrossGrad += Math.abs(gx * rX0 + gy * rY0);
        gradN++;
      }
    }
    const stripeRatio = gradN > 25 ? alongGrad / Math.max(1, acrossGrad) : 1.0;

    return {
      polUp: up.total,
      polFlip: fl.total,
      polMag: Math.abs(up.total - fl.total),
      bestCleft: Math.max(up.topCleft, fl.topCleft),
      stripeRatio,
      flip: fl.total > up.total + 0.08 || (Math.abs(fl.total - up.total) <= 0.08 && dY0 < 0)
    };
  };

  // Stage 1: Coarse 180° global scan (every 3°) with lateral shift [-4, 0, +4]
  const coarseBins = [];
  for (let deg = -90; deg < 90; deg += 3) {
    let bestBin = { deg, shift: 0, score: -1, raw: 0, softDice: 0.5 };
    for (const sh of [-4, 0, 4]) {
      const r = evalSymmetryAt(deg, sh, 3);
      if (r.score > bestBin.score) {
        bestBin = { deg, shift: sh, ...r };
      }
    }
    coarseBins.push(bestBin);
  }

  // Stage 2: Extract top circular local maxima PLUS explicit 90°-orthogonal companion so true D1 axis is ALWAYS tested!
  const normDeg180 = (d) => {
    let x = ((d + 90) % 180 + 180) % 180 - 90;
    if (x >= 90) x -= 180;
    return x;
  };
  const axisDiff180 = (a, b) => {
    let d = Math.abs(a - b) % 180;
    return d > 90 ? 180 - d : d;
  };

  const nBins = coarseBins.length;
  const maxCoarse = Math.max(...coarseBins.map((b) => b.score));
  const peaks = [];
  for (let i = 0; i < nBins; i++) {
    const cur = coarseBins[i];
    const prev = coarseBins[(i - 1 + nBins) % nBins];
    const next = coarseBins[(i + 1) % nBins];
    if (cur.score >= prev.score && cur.score >= next.score && cur.score >= maxCoarse - 0.14) {
      peaks.push(cur);
    }
  }
  peaks.sort((a, b) => b.score - a.score);
  const topCandidates = [];
  for (const pk of peaks) {
    if (!topCandidates.some((c) => axisDiff180(c.deg, pk.deg) < 15)) {
      topCandidates.push(pk);
      if (topCandidates.length >= 6) break;
    }
  }
  if (topCandidates.length === 0) {
    topCandidates.push(coarseBins.reduce((a, b) => (b.score > a.score ? b : a), coarseBins[0]));
  }
  const orthoDeg = normDeg180(topCandidates[0].deg + 90);
  if (!topCandidates.some((c) => axisDiff180(c.deg, orthoDeg) < 15)) {
    const orthoBin = coarseBins.reduce(
      (best, b) => (axisDiff180(b.deg, orthoDeg) < axisDiff180(best.deg, orthoDeg) ? b : best),
      coarseBins[0]
    );
    if (orthoBin.score >= maxCoarse - 0.14) {
      topCandidates.push(orthoBin);
    }
  }

  // Stage 3: Two-pass high-precision refinement + disciplined 100% rotation-invariant D1 disambiguation
  const refinedPeaks = [];
  let maxRefinedSym = -1;
  for (const cand of topCandidates) {
    let cur = { deg: cand.deg, shift: cand.shift, score: -1, raw: 0.5, softDice: 0.5 };
    for (let dd = -4; dd <= 4; dd += 1) {
      const d = normDeg180(cand.deg + dd);
      for (let ds = -4; ds <= 4; ds += 2) {
        const sh = clamp(cand.shift + ds, -9, 9);
        const r = evalSymmetryAt(d, sh, 2);
        if (r.score > cur.score) {
          cur = { deg: d, shift: sh, ...r };
        }
      }
    }
    const baseD = cur.deg;
    const baseS = cur.shift;
    for (const dd of [-0.5, 0, 0.5]) {
      const d = normDeg180(baseD + dd);
      for (const ds of [-1, 0, 1]) {
        const sh = clamp(baseS + ds, -10, 10);
        const r = evalSymmetryAt(d, sh, 2);
        if (r.score > cur.score) {
          cur = { deg: d, shift: sh, ...r };
        }
      }
    }
    if (cur.score > maxRefinedSym) maxRefinedSym = cur.score;
    const rRad = (cur.deg * Math.PI) / 180;
    const cAxX = fxSoft + cur.shift * Math.cos(rRad);
    const cAxY = fySoft + cur.shift * Math.sin(rRad);
    const st = evalAxisStructure(cur.deg, cAxX, cAxY);
    refinedPeaks.push({ ...cur, rRad, struct: st });
  }

  let bestPeak = { deg: 0, shift: 0, score: -1, raw: 0.5, softDice: 0.5, totalScore: -1, struct: null };
  for (const rp of refinedPeaks) {
    const st = rp.struct;
    // Only allow D1 bilateral structure (cleft/polarity/stripes) to disambiguate candidates close to top mirror symmetry!
    const nearBest = rp.score >= maxRefinedSym - 0.055;
    const d1Bonus = nearBest
      ? clamp((st.bestCleft - 0.025) / 0.12, 0, 1) * 0.045 +
        clamp(st.polMag / 1.6, 0, 1) * 0.022 +
        clamp((st.stripeRatio - 1.08) / 0.72, 0, 1) * 0.018
      : 0;
    const totalScore = rp.score + d1Bonus;

    const tieA = totalScore + 0.0015 * Math.cos(rp.rRad) ** 2;
    const tieB = bestPeak.totalScore + 0.0015 * Math.cos((bestPeak.deg * Math.PI) / 180) ** 2;
    if (totalScore > bestPeak.totalScore + 0.004 || (Math.abs(totalScore - bestPeak.totalScore) <= 0.004 && tieA > tieB)) {
      bestPeak = { ...rp, totalScore };
    }
  }

  let bestSpineDeg = Math.round(bestPeak.deg * 10) / 10;
  let bestIntrinsicSym = bestPeak.raw;
  const bestSoftDice = bestPeak.softDice;

  const spineRad = (bestSpineDeg * Math.PI) / 180;
  let downX = -Math.sin(spineRad);
  let downY = Math.cos(spineRad);
  const rightX = Math.cos(spineRad);
  const rightY = Math.sin(spineRad);
  const axisX = fxSoft + bestPeak.shift * rightX;
  const axisY = fySoft + bestPeak.shift * rightY;

  let uprightRad = spineRad;
  const shouldFlip = bestPeak.struct ? bestPeak.struct.flip : false;
  if (shouldFlip) {
    downX = -downX;
    downY = -downY;
    uprightRad = spineRad + Math.PI;
  }

  const offRightPattern = ux * Math.cos(uprightRad) + uy * Math.sin(uprightRad);
  const offDownPattern = ux * (-Math.sin(uprightRad)) + uy * Math.cos(uprightRad);

  const alignedLum = new Float32Array(size * size);
  const alignedRawLum = new Float32Array(size * size);
  const alignedSat = new Float32Array(size * size);
  const alignedPat = new Float32Array(size * size);
  const alignedMask = new Uint8Array(size * size);
  const alignedClean = new Uint8Array(size * size);
  const ca = Math.cos(uprightRad);
  const sa = Math.sin(uprightRad);
  const axisAlignedX = half + (axisX - half) * ca + (axisY - half) * sa;
  const innerR90Sq = (rect.radius * 0.91) * (rect.radius * 0.91);
  const innerR80Sq = (rect.radius * 0.81) * (rect.radius * 0.81);
  const useSoftMaskForShape = fillRatio >= 0.098 && fillRatio < 0.165 && haloRatio >= 0.34 && bestIntrinsicSym >= 0.62;

  for (let ay = 2; ay < size - 2; ay++) {
    const dy = ay - half;
    const aRow = ay * size;
    for (let ax = 2; ax < size - 2; ax++) {
      const dx = ax - half;
      const d2 = dx * dx + dy * dy;
      if (d2 > innerR90Sq) {
        alignedLum[aRow + ax] = cremaMedian;
        alignedRawLum[aRow + ax] = cremaMedian;
        alignedSat[aRow + ax] = cremaSatMedian;
        continue;
      }
      const rxf = half + dx * ca - dy * sa;
      const ryf = half + dx * sa + dy * ca;
      if (rxf >= 2 && rxf < size - 3 && ryf >= 2 && ryf < size - 3) {
        const ap = aRow + ax;
        const aLum = sampleBilinear(lums, rxf, ryf);
        const aRaw = sampleBilinear(rawLums, rxf, ryf);
        const aSat = sampleBilinear(hsvSats, rxf, ryf);
        const pv = sampleBilinear(patSmooth, rxf, ryf);
        alignedLum[ap] = aLum;
        alignedRawLum[ap] = aRaw;
        alignedSat[ap] = aSat;
        alignedPat[ap] = pv;
        const distR = Math.sqrt(d2) / innerR;
        const edgePen = distR > 0.87 ? 16 : 0;
        const isF = aLum > foamThreshold + edgePen && aSat <= foamSatMax ? 1 : 0;
        alignedMask[ap] = isF;
        const softMaskThresh = isVeryPaleCup ? 0.36 : 0.44;
        if (d2 <= innerR80Sq && (isF || (useSoftMaskForShape && pv >= softMaskThresh))) {
          alignedClean[ap] = 1;
        }
      }
    }
  }
  // Rotation-invariant 3-neighbor morphological cleanup on alignedClean (removes thin noisy smear filaments symmetrically!)
  const alignedCleanCopy = new Uint8Array(alignedClean);
  for (let ay = 3; ay < size - 3; ay++) {
    const aRow = ay * size;
    for (let ax = 3; ax < size - 3; ax++) {
      const ap = aRow + ax;
      if (
        alignedCleanCopy[ap] &&
        alignedCleanCopy[ap - 1] + alignedCleanCopy[ap + 1] + alignedCleanCopy[ap - size] + alignedCleanCopy[ap + size] < 3
      ) {
        alignedClean[ap] = 0;
      }
    }
  }

  let outerCount = 0;
  let outerWhite = 0;
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const p = y * size + x;
      const dx = x - half;
      const dy = y - half;
      const rFull = Math.hypot(dx, dy) / rect.radius;
      if (rFull < 0.72 || rFull > 0.86 || !insideMask[p]) continue;
      const dotDown = (dx * downX + dy * downY) / Math.max(1, Math.hypot(dx, dy));
      if (dotDown >= Math.cos((24 * Math.PI) / 180)) continue;
      outerCount++;
      if (rawLums[p] > Math.max(192, cremaMedian + 40) && hsvSats[p] <= foamSatMax) {
        outerWhite++;
      }
    }
  }
  const outerWhiteLeak = outerWhite / Math.max(1, outerCount);

  const obliqRatio = clamp(ellipse.ry / Math.max(1e-3, ellipse.rx), 0.32, 1.0);
  const bubbleRes = detectMacroBubblesAndRoughness(
    rawLums,
    hsvSats,
    foamMask,
    insideMask,
    size,
    half,
    innerR,
    cremaMedian,
    p92,
    foamThreshold,
    obliqRatio,
    Math.min(srcW, srcH)
  );
  const sharpCanvas = measureEdgeSharpnessAndCanvas(
    rawLums,
    lums,
    hsvSats,
    foamMask,
    bubbleRes.softFoam,
    insideMask,
    size,
    half,
    innerR,
    cremaMedian,
    cremaSatMedian,
    lumGap
  );
  const patFeat = extractSpineAlignedFeatures(
    alignedLum,
    alignedRawLum,
    alignedSat,
    alignedMask,
    alignedClean,
    size,
    half,
    rect.radius,
    cremaMedian,
    foamThreshold,
    lumGap,
    obliqRatio,
    axisAlignedX
  );
  const tailRes = detectDraggedTailCorridor(
    alignedRawLum,
    alignedSat,
    alignedMask,
    size,
    half,
    rect.radius,
    cremaMedian,
    foamThreshold,
    foamSatMax,
    patFeat.valid ? patFeat.exitXNorm : offRightPattern,
    offDownPattern
  );

  // Professional Milk-Foam State Metrics: Stratification (有分层·前淡后白) & Dry Stiff Clump (过于干硬)
  let stratDenseN = 0;
  let stratMidN = 0;
  const softPatLums = [];
  const softPatPts = [];
  const stratSatCap = Math.max(foamSatMax + 0.12, cremaSatMedian * 0.72);
  for (let y = 2; y < size - 2; y += 2) {
    const dy = y - half;
    const row = y * size;
    for (let x = 2; x < size - 2; x += 2) {
      const dx = x - half;
      if (Math.hypot(dx, dy) > innerR * 0.85) continue;
      const p = row + x;
      if (!insideMask[p]) continue;
      const lv = rawLums[p];
      const sv = hsvSats[p];
      if (lv > foamThreshold && sv <= foamSatMax) {
        stratDenseN++;
        softPatLums.push(lv);
        softPatPts.push({ d: Math.hypot(x - fx, y - fy), l: lv });
      } else if (lv > cremaMedian + 20 && lv <= foamThreshold + 6 && sv <= stratSatCap && sv < cremaSatMedian - 0.10) {
        stratMidN++;
        softPatLums.push(lv);
        softPatPts.push({ d: Math.hypot(x - fx, y - fy), l: lv });
      }
    }
  }
  const stratHalo = stratMidN / Math.max(1, stratDenseN + stratMidN);
  softPatLums.sort((a, b) => a - b);
  const softLumSpread =
    softPatLums.length >= 20
      ? softPatLums[Math.floor(softPatLums.length * 0.85)] - softPatLums[Math.floor(softPatLums.length * 0.25)]
      : 0;
  let coreOuterDrop = 0;
  if (softPatPts.length >= 24) {
    softPatPts.sort((a, b) => a.d - b.d);
    const kSplit = Math.max(1, Math.floor(softPatPts.length * 0.35));
    let inSum = 0;
    let outSum = 0;
    for (let i = 0; i < kSplit; i++) inSum += softPatPts[i].l;
    for (let i = softPatPts.length - kSplit; i < softPatPts.length; i++) outSum += softPatPts[i].l;
    coreOuterDrop = (inSum - outSum) / kSplit;
  }

  const autoDet = classifyPatternV2(patFeat, fillRatio, hasVisibleArt, {
    foamRoughness: bubbleRes.foamRoughness,
    haloRatio,
    macroBubbleCount: bubbleRes.macroBubbleCount,
    edgeSharpness: sharpCanvas.edgeSharpness
  });
  const isManualPattern = Boolean(options.pattern && options.pattern !== 'auto');
  const pattern = isManualPattern ? options.pattern : autoDet.pattern;

  // Dry Stiff Foam Clump Score (过于干硬: bulky opaque matte mound with 3D pillowy shading OR lumpy scalloped non-circular scoop!)
  // Strictly gated to unformed solid clumps so bubbly hearts never get double-penalized as dry_stiff!
  let dryClumpScore = 0;
  if (patFeat.valid && autoDet.pattern === 'solid' && fillRatio >= 0.27 && effectiveContrastGap >= 74) {
    const isExtremeMeringue = bubbleRes.foamRoughness >= 14.8 && fillRatio >= 0.30 && sharpCanvas.edgeSharpness <= 0.42;
    const isCompactClump =
      patFeat.solidity >= 0.52 &&
      patFeat.vertStripeEnergy < 0.095 &&
      patFeat.stackedCompCount <= 1 &&
      patFeat.meanValleyDepthNorm < 0.62 &&
      patFeat.mainCircularity < 0.70;
    if (isExtremeMeringue || isCompactClump) {
      const moundPart = clamp((bubbleRes.foamRoughness - 10.5) / 5.2, 0, 1) * 0.90;
      const scoopPart =
        isCompactClump && patFeat.mainCircularity < 0.70 && patFeat.vertStripeEnergy < 0.068
          ? clamp((fillRatio - 0.34) / 0.12, 0, 1) *
            clamp((0.72 - patFeat.mainCircularity) / 0.08, 0, 1) *
            clamp((patFeat.solidity - 0.62) / 0.12, 0, 1) *
            1.12
          : 0;
      dryClumpScore = Number(clamp(Math.max(moundPart, scoopPart), 0, 1).toFixed(3));
    }
  }

  // Stratified Foam Score (有分层 · 前淡后白: dense stark white core coexisting with watery translucent outer wash & uneven layers!)
  let stratifiedScore = 0;
  if (effectiveContrastGap >= 58 && p92 >= 208 && dryClumpScore < 0.50 && autoDet.pattern !== 'solid') {
    let stratA = 0;
    if (haloRatio >= 0.24 && bubbleRes.foamRoughness >= 9.5 && (coreOuterDrop >= 16 || softLumSpread >= 34)) {
      stratA =
        clamp((haloRatio - 0.20) / 0.16, 0, 1) * 0.52 +
        clamp((Math.max(coreOuterDrop, softLumSpread * 0.65) - 15) / 14, 0, 1) * 0.48;
    }
    let stratB = 0;
    if (
      stratHalo >= 0.27 &&
      effectiveContrastGap >= 75 &&
      patFeat.valid &&
      patFeat.internalMaskIoU < 0.78 &&
      (patFeat.radialRipple >= 0.095 || patFeat.collapsedTopFlame >= 0.55)
    ) {
      stratB =
        clamp((stratHalo - 0.23) / 0.11, 0, 1) * 0.48 +
        clamp((0.80 - patFeat.internalMaskIoU) / 0.16, 0, 1) * 0.48;
    }
    // Branch C: pale washed-out early-milk crema (low crema saturation < 0.46) + dense bright white late core + core->outer drop
    // Safe margin: all rich golden silky cups have cremaSatMedian >= 0.54!
    let stratC = 0;
    if (cremaSatMedian < 0.46 && cremaMedian >= 148 && coreOuterDrop >= 18 && haloRatio >= 0.15) {
      stratC =
        clamp((0.48 - cremaSatMedian) / 0.09, 0, 1) * 0.50 +
        clamp((coreOuterDrop - 15) / 10, 0, 1) * 0.50;
    }
    stratifiedScore = Number(clamp(Math.max(stratA, stratB, stratC), 0, 1).toFixed(3));
  }

  const scoreFeatures = {
    detectedPattern: autoDet.pattern,
    hasVisibleArt,
    validFeat: Boolean(patFeat.valid),
    fillRatio: Number(fillRatio.toFixed(4)),
    radialOffset: Number(radialOffset.toFixed(4)),
    offRightPattern: Number(offRightPattern.toFixed(4)),
    offDownPattern: Number(offDownPattern.toFixed(4)),
    tiltDeg: bestSpineDeg,
    bestIntrinsicSym: Number(bestIntrinsicSym.toFixed(4)),
    internalMaskIoU: patFeat.valid ? patFeat.internalMaskIoU : Number(bestIntrinsicSym.toFixed(4)),
    wiggleMaskIoU: patFeat.valid ? patFeat.wiggleMaskIoU : Number(bestIntrinsicSym.toFixed(4)),
    widthBalanceSym: patFeat.valid ? patFeat.widthBalanceSym : Number(bestIntrinsicSym.toFixed(4)),
    internalLumSym: patFeat.valid ? patFeat.internalLumSym : Number(bestIntrinsicSym.toFixed(4)),
    upperLobeBalance: patFeat.valid ? patFeat.upperLobeBalance : 0.9,
    cremaMedian: Number(cremaMedian.toFixed(1)),
    cremaSatMedian: Number(cremaSatMedian.toFixed(3)),
    effectiveContrastGap: Number(effectiveContrastGap.toFixed(1)),
    outerWhiteLeak: Number(outerWhiteLeak.toFixed(4)),
    haloRatio: Number(haloRatio.toFixed(4)),
    stratHalo: Number(stratHalo.toFixed(3)),
    coreOuterDrop: Number(coreOuterDrop.toFixed(1)),
    softLumSpread: Number(softLumSpread.toFixed(1)),
    dryClumpScore,
    stratifiedScore,
    edgeSharpness: sharpCanvas.edgeSharpness,
    canvasCleanliness: sharpCanvas.canvasCleanliness,
    canvasLumStd: sharpCanvas.canvasLumStd,
    paleSwirlRatio: sharpCanvas.paleSwirlRatio,
    macroBubbleCount: bubbleRes.macroBubbleCount,
    cremaSmallBubbleCount: bubbleRes.cremaSmallBubbleCount,
    cremaTightBubbleCount: bubbleRes.cremaTightBubbleCount,
    totalCremaSmallCount: bubbleRes.totalCremaSmallCount,
    foamPitPct: Number(bubbleRes.foamPitPct.toFixed(2)),
    foamRoughness: Number(bubbleRes.foamRoughness.toFixed(2)),
    tailSeverity: tailRes.tailSeverity,
    tailReach: tailRes.tailReach,
    hasDripDot: tailRes.hasDripDot,
    topRimSmear: tailRes.topRimSmear,
    pairedCoarseMin: patFeat.valid ? patFeat.pairedCoarseMin : 0,
    meanInnerCoarse: patFeat.valid ? patFeat.meanInnerCoarse : 0,
    stackedCompCount: patFeat.valid ? patFeat.stackedCompCount : 0,
    collapsedTopFlame: patFeat.valid ? patFeat.collapsedTopFlame : 0,
    meanValleyDepthNorm: patFeat.valid ? patFeat.meanValleyDepthNorm : 0,
    spineWhiteFrac: patFeat.valid ? patFeat.spineWhiteFrac : 0,
    topCleftDepth: patFeat.valid ? patFeat.topCleftDepth : 0,
    tipTaperRatio: patFeat.valid ? patFeat.tipTaperRatio : 0.7,
    radialRipple: patFeat.valid ? patFeat.radialRipple : 0,
    maxFineL: patFeat.valid ? patFeat.maxFineL : 0,
    maxFineR: patFeat.valid ? patFeat.maxFineR : 0,
    p75Fine: patFeat.valid ? patFeat.p75Fine : 0,
    vertStripeEnergy: patFeat.valid ? patFeat.vertStripeEnergy : 0,
    mainCircularity: patFeat.valid ? patFeat.mainCircularity : 0.5,
    solidity: patFeat.valid ? patFeat.solidity : 0.5
  };

  const { metrics, positiveMerits, issueId } = evaluateBaristaScoring(scoreFeatures, pattern, options);

  const cupCenterImg = canonicalToImage(0, 0, ellipse);
  const foamCenterImg = canonicalToImage(ux * 0.91, uy * 0.91, ellipse);
  const spinePerpOff = clamp(
    (((axisX - half) * rightX + (axisY - half) * rightY) / rect.radius),
    -0.32,
    0.32
  );
  const spineChordHalf = Math.sqrt(Math.max(0.16, 0.93 * 0.93 - spinePerpOff * spinePerpOff));
  const spineBaseU = spinePerpOff * rightX;
  const spineBaseV = spinePerpOff * rightY;
  const spineTopImg = canonicalToImage(
    spineBaseU - downX * spineChordHalf,
    spineBaseV - downY * spineChordHalf,
    ellipse
  );
  const spineBotImg = canonicalToImage(
    spineBaseU + downX * spineChordHalf,
    spineBaseV + downY * spineChordHalf,
    ellipse
  );

  const macroBubblePoints = bubbleRes.macroBubbles.slice(0, 8).map((b) => {
    const cu = (b.x - half) / rect.radius;
    const cv = (b.y - half) / rect.radius;
    const imgPt = canonicalToImage(cu, cv, ellipse);
    return {
      x: Number((imgPt.x / srcW).toFixed(4)),
      y: Number((imgPt.y / srcH).toFixed(4)),
      r: Number(((b.r / rect.radius) * (0.5 * (ellipse.rx + ellipse.ry) / Math.min(srcW, srcH))).toFixed(4))
    };
  });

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
    bubbleScore: Number(bubbleRes.bubbleScore.toFixed(2)),
    macroBubbleCount: bubbleRes.macroBubbleCount,
    cremaSmallBubbleCount: bubbleRes.cremaSmallBubbleCount,
    totalCremaSmallCount: bubbleRes.totalCremaSmallCount,
    macroBubblePoints,
    haloRatio: Number(haloRatio.toFixed(2)),
    dryClumpScore,
    stratifiedScore,
    edgeSharpness: sharpCanvas.edgeSharpness,
    canvasCleanliness: sharpCanvas.canvasCleanliness,
    paleSwirlRatio: sharpCanvas.paleSwirlRatio,
    outerWhiteLeak: Number(outerWhiteLeak.toFixed(3)),
    tailRatio: tailRes.tailRatio,
    tailSeverity: tailRes.tailSeverity,
    tailReach: tailRes.tailReach,
    hasDripDot: tailRes.hasDripDot,
    positiveMerits,
    issueId,
    detectedPattern: autoDet.pattern,
    detectedConfidence: autoDet.confidence,
    patternScores: autoDet.scores,
    hasVisibleArt,
    scoreFeatures,
    ...(options.debug ? { debugFeatures: patFeat } : {})
  };

  return {
    ellipse,
    rect,
    pattern,
    detectedPattern: autoDet.pattern,
    patternSource: isManualPattern ? 'manual' : 'auto',
    metrics,
    geometry
  };
}
