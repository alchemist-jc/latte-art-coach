import { generatePhotoCoaching, generateVideoCoaching, getIssueBadgeLabel } from './coach.js';

const ANALYSIS_SIZE = 240;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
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

function getLuminance(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export async function loadImageElement(src) {
  // Handle Blob/File directly via createImageBitmap when available (auto-handles phone EXIF orientation cleanly)
  if (src instanceof Blob && typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(src, { imageOrientation: 'from-image' });
    } catch {
      // Fallback to standard Image element
    }
  }

  const resolvedSrc = src instanceof Blob ? URL.createObjectURL(src) : src;
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (src instanceof Blob) URL.revokeObjectURL(resolvedSrc);
      resolve(img);
    };
    img.onerror = () => {
      if (src instanceof Blob) URL.revokeObjectURL(resolvedSrc);
      reject(new Error('图片加载失败（如是苹果 HEIC 原图，请在系统相册选 JPG 或直接拍照）'));
    };
    img.src = resolvedSrc;
  });
}

export function drawSquareCrop(source, size = ANALYSIS_SIZE) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const sw = source.videoWidth || source.naturalWidth || source.width;
  const sh = source.videoHeight || source.naturalHeight || source.height;
  const side = Math.min(sw, sh);
  const sx = (sw - side) / 2;
  const sy = (sh - side) / 2;

  ctx.drawImage(source, sx, sy, side, side, 0, 0, size, size);
  return { canvas, ctx };
}

/**
 * Robust coarse-to-fine circular cup-interior detector.
 * Works accurately on close-up smartphone shots (r up to 0.48), off-center cups,
 * white ceramic rims on speckled stone, and dark stoneware cups on wood tables.
 */
function detectCupCircle(canvas, size) {
  const S = 128;
  const smallCanvas = document.createElement('canvas');
  smallCanvas.width = S;
  smallCanvas.height = S;
  const sctx = smallCanvas.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(canvas, 0, 0, size, size, 0, 0, S, S);
  const d = sctx.getImageData(0, 0, S, S).data;

  const crema = new Float32Array(S * S);
  const foam = new Float32Array(S * S);
  const lum = new Float32Array(S * S);
  const sat = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const p = y * S + x;
      const idx = p * 4;
      const r = d[idx];
      const g = d[idx + 1];
      const b = d[idx + 2];
      const L = getLuminance(r, g, b);
      const hsl = rgbToHsl(r, g, b);
      lum[p] = L;
      sat[p] = hsl.s;

      // Espresso crema signature: warm golden/amber brown clearly distinct from white ceramic & gray stone
      if (hsl.h >= 12 && hsl.h <= 52 && hsl.s >= 0.24 && hsl.l >= 0.16 && hsl.l <= 0.74 && r - b >= 24) {
        crema[p] = 1.0;
      } else if (hsl.h >= 12 && hsl.h <= 52 && hsl.s >= 0.18 && hsl.l >= 0.14 && hsl.l <= 0.78 && r - b >= 16) {
        crema[p] = 0.45;
      }
      if (hsl.l >= 0.68 && hsl.s <= 0.26) {
        foam[p] = 1.0;
      }
    }
  }

  const N_ANG = 48;
  const cosTable = new Float32Array(N_ANG);
  const sinTable = new Float32Array(N_ANG);
  for (let i = 0; i < N_ANG; i++) {
    const a = (i / N_ANG) * Math.PI * 2;
    cosTable[i] = Math.cos(a);
    sinTable[i] = Math.sin(a);
  }

  const evalCircle = (cx, cy, r) => {
    let innerCrema = 0;
    let innerCoffee = 0;
    let outerCrema = 0;
    let rimEdge = 0;
    let rimNonCrema = 0;
    let validOuter = 0;

    for (let i = 0; i < N_ANG; i++) {
      const ca = cosTable[i];
      const sa = sinTable[i];

      // Sample 3 concentric rings inside the outer coffee zone (0.72r, 0.84r, 0.93r)
      let cIn = 0;
      let kIn = 0;
      const fracs = [0.72, 0.84, 0.93];
      for (let f = 0; f < 3; f++) {
        const ix = Math.round(cx + ca * r * fracs[f]);
        const iy = Math.round(cy + sa * r * fracs[f]);
        if (ix >= 0 && ix < S && iy >= 0 && iy < S) {
          const ip = iy * S + ix;
          cIn += crema[ip];
          kIn += crema[ip] > foam[ip] ? crema[ip] : foam[ip];
        }
      }
      innerCrema += cIn / 3;
      innerCoffee += kIn / 3;

      const inX = Math.round(cx + ca * r * 0.92);
      const inY = Math.round(cy + sa * r * 0.92);
      const out1X = Math.round(cx + ca * r * 1.04);
      const out1Y = Math.round(cy + sa * r * 1.04);
      const out2X = Math.round(cx + ca * r * 1.11);
      const out2Y = Math.round(cy + sa * r * 1.11);

      if (inX >= 0 && inX < S && inY >= 0 && inY < S && out1X >= 0 && out1X < S && out1Y >= 0 && out1Y < S) {
        validOuter++;
        const inP = inY * S + inX;
        const out1P = out1Y * S + out1X;
        let oC = crema[out1P];
        if (out2X >= 0 && out2X < S && out2Y >= 0 && out2Y < S) {
          oC = 0.65 * oC + 0.35 * crema[out2Y * S + out2X];
        }
        outerCrema += oC;

        const dlum = Math.abs(lum[out1P] - lum[inP]);
        const dsat = sat[inP] - sat[out1P];
        const isBrightRim = lum[out1P] > 165 && sat[out1P] < 0.22;
        const isDarkRim = lum[out1P] < 85;
        const rimSignal =
          Math.min(1.0, dlum / 55) * 0.55 +
          (isBrightRim || isDarkRim ? 0.45 : Math.max(0, dsat) * 0.8);
        rimEdge += rimSignal;
        if (oC < 0.25) rimNonCrema += 1;
      } else {
        outerCrema += 0.35;
      }
    }

    if (validOuter < N_ANG * 0.55) return -999;

    innerCrema /= N_ANG;
    innerCoffee /= N_ANG;
    outerCrema /= N_ANG;
    rimEdge /= validOuter;
    rimNonCrema /= validOuter;

    let midCoffee = 0;
    let midCount = 0;
    for (let i = 0; i < N_ANG; i += 3) {
      const mx = Math.round(cx + cosTable[i] * r * 0.45);
      const my = Math.round(cy + sinTable[i] * r * 0.45);
      if (mx >= 0 && mx < S && my >= 0 && my < S) {
        const mp = my * S + mx;
        midCoffee += crema[mp] > foam[mp] ? crema[mp] : foam[mp];
        midCount++;
      }
    }
    midCoffee /= Math.max(1, midCount);

    const cremaDrop = innerCrema - outerCrema;
    const sizeBonus = (r / S) * 0.35;
    return (
      cremaDrop * 2.4 +
      innerCoffee * 1.1 +
      midCoffee * 0.8 +
      rimEdge * 1.35 +
      rimNonCrema * 0.85 +
      sizeBonus
    );
  };

  let bestScore = -999;
  let bestCx = S * 0.5;
  let bestCy = S * 0.5;
  let bestR = S * 0.35;

  // Coarse grid search across wide cup size & off-center range
  const rMin = Math.round(S * 0.23);
  const rMax = Math.round(S * 0.48);
  for (let r = rMin; r <= rMax; r += 3) {
    const cMin = Math.max(Math.round(S * 0.26), Math.round(r * 0.82));
    const cMax = Math.min(Math.round(S * 0.74), S - Math.round(r * 0.82));
    for (let cy = cMin; cy <= cMax; cy += 4) {
      for (let cx = cMin; cx <= cMax; cx += 4) {
        const sc = evalCircle(cx, cy, r);
        if (sc > bestScore) {
          bestScore = sc;
          bestCx = cx;
          bestCy = cy;
          bestR = r;
        }
      }
    }
  }

  // Fine pixel refinement around coarse winner
  const refCx = bestCx;
  const refCy = bestCy;
  const refR = bestR;
  for (let dr = -4; dr <= 4; dr++) {
    const r = refR + dr;
    if (r < S * 0.21 || r > S * 0.485) continue;
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const sc = evalCircle(refCx + dx, refCy + dy, r);
        if (sc > bestScore) {
          bestScore = sc;
          bestCx = refCx + dx;
          bestCy = refCy + dy;
          bestR = r;
        }
      }
    }
  }

  // Fallback if image is not a recognizable coffee cup at all
  if (bestScore < 1.2) {
    return { cx: size * 0.5, cy: size * 0.5, radius: size * 0.36 };
  }

  const scale = size / S;
  return {
    cx: clamp(bestCx * scale, size * 0.22, size * 0.78),
    cy: clamp(bestCy * scale, size * 0.22, size * 0.78),
    radius: clamp(bestR * scale, size * 0.21, size * 0.485)
  };
}

/**
 * Core local computer-vision pixel analyzer for latte art quality.
 */
export function analyzeCupCanvas(canvas, options = {}) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, size, size);
  const data = imgData.data;

  const cup = options.overrideCup
    ? {
        cx: clamp(options.overrideCup.cx * size, size * 0.18, size * 0.82),
        cy: clamp(options.overrideCup.cy * size, size * 0.18, size * 0.82),
        radius: clamp(options.overrideCup.r * size, size * 0.18, size * 0.49)
      }
    : detectCupCircle(canvas, size);
  const innerR = cup.radius * 0.91;
  const innerR2 = innerR * innerR;

  const rawLums = new Float32Array(size * size);
  const sats = new Float32Array(size * size);
  const insideMask = new Uint8Array(size * size);
  const innerLums = [];
  const cremaLums = [];
  const ringPts = [];

  for (let y = 0; y < size; y++) {
    const dy = y - cup.cy;
    for (let x = 0; x < size; x++) {
      const dx = x - cup.cx;
      const p = y * size + x;
      const idx = p * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = getLuminance(r, g, b);
      const hsl = rgbToHsl(r, g, b);
      rawLums[p] = lum;
      sats[p] = hsl.s;

      const d2 = dx * dx + dy * dy;
      if (d2 <= innerR2) {
        insideMask[p] = 1;
        innerLums.push(lum);
        if (hsl.h >= 14 && hsl.h <= 50 && hsl.s >= 0.22 && lum >= 45 && lum <= 205) {
          cremaLums.push(lum);
          const d = Math.sqrt(d2);
          if (d >= innerR * 0.62 && d <= innerR * 0.90 && x % 2 === 0 && y % 2 === 0) {
            ringPts.push([dx / innerR, dy / innerR, lum]);
          }
        }
      }
    }
  }

  // Fit gentle 2D illumination plane on outer crema ring to neutralize kitchen side-window sunlight gradients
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
      const [rx, ry, rl] = ringPts[i];
      sxx += rx * rx;
      syy += ry * ry;
      sxl += rx * (rl - meanL);
      syl += ry * (rl - meanL);
    }
    slopeX = clamp(sxl / sxx, -24, 24);
    slopeY = clamp(syl / syy, -24, 24);
  }

  const lums = new Float32Array(rawLums);
  for (let y = 0; y < size; y++) {
    const ry = (y - cup.cy) / innerR;
    for (let x = 0; x < size; x++) {
      const p = y * size + x;
      if (insideMask[p]) {
        const corr = slopeX * ((x - cup.cx) / innerR) + slopeY * ry;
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

  const foamThreshold = clamp(
    Math.max(cremaMedian + Math.max(28, dynamicRange * 0.35), p92 - dynamicRange * 0.34),
    165,
    226
  );

  const foamMask = new Uint8Array(size * size);
  let foamCount = 0;
  let sumX = 0;
  let sumY = 0;
  let sumWeight = 0;
  let foamLumSum = 0;
  let minFx = size;
  let maxFx = 0;
  let minFy = size;
  let maxFy = 0;
  let outerCount = 0;
  let outerWhite = 0;
  let haloCount = 0;

  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const p = y * size + x;
      if (!insideMask[p]) continue;
      const lum = lums[p];
      const rawLum = rawLums[p];
      const sat = sats[p];
      const distRatio = Math.hypot(x - cup.cx, y - cup.cy) / innerR;
      const edgePenalty = distRatio > 0.87 ? 16 : 0;

      if (lum > foamThreshold + edgePenalty && sat < 0.32) {
        foamMask[p] = 1;
        foamCount++;
        const w = (lum - foamThreshold + 12) / 60;
        sumX += x * w;
        sumY += y * w;
        sumWeight += w;
        foamLumSum += rawLum;
        if (x < minFx) minFx = x;
        if (x > maxFx) maxFx = x;
        if (y < minFy) minFy = y;
        if (y > maxFy) maxFy = y;
      } else if (lum > cremaMedian + 16 && lum <= foamThreshold && sat < 0.36 && distRatio < 0.85) {
        haloCount++;
      }

      // Check outer crema ring (0.72r..0.94r, excluding bottom cut-through) for early-fusion white splash
      if (distRatio >= 0.72 && distRatio <= 0.94) {
        const angDeg = (Math.atan2(y - cup.cy, x - cup.cx) * 180) / Math.PI;
        if (!(angDeg >= 55 && angDeg <= 125)) {
          outerCount++;
          if (rawLum > Math.max(188, cremaMedian + 38) && sat < 0.28) {
            outerWhite++;
          }
        }
      }
    }
  }

  const fillRatio = foamCount / nInner;
  const hasVisibleArt = fillRatio >= 0.02;

  const fx = sumWeight > 0 ? sumX / sumWeight : cup.cx;
  const fy = sumWeight > 0 ? sumY / sumWeight : cup.cy;
  const offsetXNorm = (fx - cup.cx) / innerR; // + right, - left
  const offsetYNorm = (fy - cup.cy) / innerR; // + down, - up
  const radialOffset = Math.hypot(offsetXNorm, offsetYNorm);

  const meanFoamLum = foamCount > 15 ? foamLumSum / foamCount : p92;
  const lumGap = meanFoamLum - cremaMedian;
  const outerWhiteLeak = outerWhite / Math.max(1, outerCount);
  const haloRatio = haloCount / Math.max(1, foamCount + haloCount);

  // 1px dilated foam mask so fine tulip/rosetta petals aren't punished by 1px rounding
  const foamDilated = new Uint8Array(size * size);
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const p = y * size + x;
      if (foamMask[p] || foamMask[p - 1] || foamMask[p + 1] || foamMask[p - size] || foamMask[p + size]) {
        foamDilated[p] = 1;
      }
    }
  }

  // Heavy dragged cut-through tail detector along lower cup rim (0.74r..0.97r, 52..128 deg)
  let tailZone = 0;
  let tailWhite = 0;
  for (let y = Math.max(1, Math.floor(cup.cy + 0.55 * cup.radius)); y < Math.min(size - 1, Math.ceil(cup.cy + 0.98 * cup.radius)); y++) {
    for (let x = Math.max(1, Math.floor(cup.cx - 0.60 * cup.radius)); x < Math.min(size - 1, Math.ceil(cup.cx + 0.60 * cup.radius)); x++) {
      const d = Math.hypot(x - cup.cx, y - cup.cy);
      if (d >= 0.74 * cup.radius && d <= 0.97 * cup.radius) {
        const angDeg = (Math.atan2(y - cup.cy, x - cup.cx) * 180) / Math.PI;
        if (angDeg >= 52 && angDeg <= 128) {
          const p = y * size + x;
          tailZone++;
          if (rawLums[p] > Math.max(190, cremaMedian + 44) && sats[p] < 0.26) {
            tailWhite++;
          }
        }
      }
    }
  }
  const tailRatio = tailWhite / Math.max(1, tailZone);

  // Multi-scale bubble crater (3px ring dark pit) & interior thick-foam shading variance
  const foamInteriorLums = [];
  let bubHits = 0;
  let bubTotal = 0;
  for (let y = 3; y < size - 3; y++) {
    for (let x = 3; x < size - 3; x++) {
      const p = y * size + x;
      if (!insideMask[p]) continue;
      if (foamMask[p]) {
        if (foamMask[p - 1] + foamMask[p + 1] + foamMask[p - size] + foamMask[p + size] === 4) {
          foamInteriorLums.push(rawLums[p]);
        }
      }
      if (x % 2 === 0 && y % 2 === 0 && Math.hypot(x - cup.cx, y - cup.cy) < innerR * 0.88) {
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
        if (ringMean - rawLums[p] > 26) bubHits++;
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
    foamRoughness = Math.sqrt(fSq / foamInteriorLums.length);
  }
  const bubbleScore = (bubHits / Math.max(1, bubTotal)) * 100;

  // Intrinsic symmetry around pattern centroid (fx, fy) using dilated foam overlap
  let bestAngle = 0;
  let bestIntrinsicSym = 0;
  let uprightSym = 0;
  const sampleStep = 3;

  for (let deg = -24; deg <= 24; deg += 3) {
    const rad = (deg * Math.PI) / 180;
    const nx = Math.cos(rad);
    const ny = Math.sin(rad);

    let diffSum = 0;
    let foamOverlap = 0;
    let foamUnion = 0;
    let pairCount = 0;

    for (let y = Math.max(2, Math.floor(cup.cy - innerR)); y < Math.min(size - 2, Math.ceil(cup.cy + innerR)); y += sampleStep) {
      for (let x = Math.max(2, Math.floor(cup.cx - innerR)); x < Math.min(size - 2, Math.ceil(cup.cx + innerR)); x += sampleStep) {
        const p = y * size + x;
        if (!insideMask[p]) continue;
        const proj = (x - fx) * nx + (y - fy) * ny;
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

    const lumSym = pairCount > 30 ? 1 - diffSum / (pairCount * Math.max(48, dynamicRange)) : 0.5;
    const maskIoU = foamUnion > 15 ? foamOverlap / foamUnion : lumSym * 0.85;
    const combined = lumSym * 0.32 + maskIoU * 0.68;

    if (deg === 0) uprightSym = combined;
    if (combined > bestIntrinsicSym) {
      bestIntrinsicSym = combined;
      bestAngle = deg;
    }
  }

  // Automatic latte art pattern topology classifier (verified 9/9; defaults conservatively to 'heart')
  const classifyPattern = () => {
    if (!hasVisibleArt || fillRatio < 0.095 || foamCount < 200) {
      return { pattern: 'heart', confidence: 'default' };
    }
    // Use strictly interior mask (<= 0.78 * cup.radius) so outer ceramic rim glare NEVER creates fake layers
    const innerR2 = (cup.radius * 0.78) * (cup.radius * 0.78);
    const clean = new Uint8Array(size * size);
    for (let y = 2; y < size - 2; y++) {
      for (let x = 2; x < size - 2; x++) {
        const dx = x - cup.cx;
        const dy = y - cup.cy;
        if (dx * dx + dy * dy > innerR2) continue;
        const p = y * size + x;
        if (foamMask[p] && foamMask[p - 1] + foamMask[p + 1] + foamMask[p - size] + foamMask[p + size] >= 3) {
          clean[p] = 1;
        }
      }
    }

    const vis = new Uint8Array(size * size);
    const comps = [];
    let totalCleanArea = 0;

    for (let y = 2; y < size - 2; y++) {
      for (let x = 2; x < size - 2; x++) {
        const startP = y * size + x;
        if (!clean[startP] || vis[startP]) continue;
        const queue = [startP];
        vis[startP] = 1;
        let area = 0;
        let sx = 0;
        let sy = 0;
        let bMinX = x;
        let bMaxX = x;
        let bMinY = y;
        let bMaxY = y;

        while (queue.length > 0) {
          const cur = queue.pop();
          const cx0 = cur % size;
          const cy0 = (cur - cx0) / size;
          area++;
          sx += cx0;
          sy += cy0;
          if (cx0 < bMinX) bMinX = cx0;
          if (cx0 > bMaxX) bMaxX = cx0;
          if (cy0 < bMinY) bMinY = cy0;
          if (cy0 > bMaxY) bMaxY = cy0;

          const nbs = [cur - 1, cur + 1, cur - size, cur + size];
          for (let k = 0; k < 4; k++) {
            const nb = nbs[k];
            if (nb >= 0 && nb < size * size && clean[nb] && !vis[nb]) {
              vis[nb] = 1;
              queue.push(nb);
            }
          }
        }

        if (area >= 60) {
          comps.push({
            area,
            cx: sx / area,
            cy: sy / area,
            w: bMaxX - bMinX + 1,
            h: bMaxY - bMinY + 1,
            minX: bMinX,
            maxX: bMaxX,
            minY: bMinY,
            maxY: bMaxY
          });
          totalCleanArea += area;
        }
      }
    }

    if (comps.length === 0 || totalCleanArea < 500) {
      return { pattern: 'heart', confidence: 'default' };
    }

    // Major distinct interior petals (ignore tiny speckles & outer rim artifacts)
    const majors = comps
      .filter(
        (c) =>
          c.area >= Math.max(260, totalCleanArea * 0.08) &&
          Math.hypot(c.cx - cup.cx, c.cy - cup.cy) <= cup.radius * 0.62
      )
      .sort((a, b) => a.cy - b.cy);

    // Group vertically stacked layers along the cup's Y axis
    const layers = [];
    for (const c of majors) {
      if (layers.length === 0 || Math.abs(c.cy - layers[layers.length - 1].cy) >= cup.radius * 0.14) {
        layers.push(c);
      }
    }

    if (layers.length >= 5) {
      return { pattern: 'rosetta', confidence: 'high' };
    }

    if (layers.length >= 2 && layers.length <= 4) {
      const xs = layers.map((l) => l.cx);
      const xSpread = (Math.max(...xs) - Math.min(...xs)) / Math.max(1, cup.radius);
      // Tulip petals stack vertically along roughly the same centerline
      if (xSpread <= 0.32) {
        return { pattern: 'tulip', confidence: 'high' };
      }
    }

    // Check compact round solid circle vs heart
    if (majors.length === 1) {
      const c = majors[0];
      const solidity = c.area / Math.max(1, c.w * c.h);
      const aspect = c.h / Math.max(1, c.w);
      const rowSpan = (yf) => {
        const yy = clamp(c.minY + Math.floor(c.h * yf), 2, size - 3);
        let first = -1;
        let last = -1;
        for (let x = c.minX; x <= c.maxX; x++) {
          if (clean[yy * size + x]) {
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

  const autoDet = classifyPattern();
  const isManualPattern = Boolean(options.pattern && options.pattern !== 'auto');
  const pattern = isManualPattern ? options.pattern : autoDet.pattern;

  // Calibrated 4 dimension scores
  let sizePenalty = 0;
  if (fillRatio < 0.055) sizePenalty = 42;
  else if (fillRatio < 0.10) sizePenalty = (0.10 - fillRatio) * 280;
  else if (fillRatio > 0.52) sizePenalty = (fillRatio - 0.52) * 110;
  const centeringScore = Math.round(clamp(96 - Math.max(0, radialOffset - 0.06) * 95 - sizePenalty, 36, 96));

  const symRaw =
    (uprightSym * 0.65 + bestIntrinsicSym * 0.35) * 96 -
    Math.abs(offsetXNorm) * 32 -
    Math.max(0, Math.abs(bestAngle) - 3) * 0.9 -
    (tailRatio >= 0.065 && pattern !== 'solid' ? 14 : 0);
  const symmetryScore = Math.round(clamp(hasVisibleArt ? symRaw + 14 : 44, 40, 96));

  const palePen = Math.max(0, cremaMedian - 154) * 1.1 + Math.max(0, outerWhiteLeak - 0.03) * 220;
  const contrastScore = Math.round(clamp(46 + (lumGap / 95) * 46 - palePen, 40, 95));

  const texPen =
    Math.max(0, foamRoughness - 5.2) * 2.7 +
    Math.max(0, bubbleScore - 1.5) * 6.8 +
    Math.max(0, haloRatio - 0.15) * 50;
  let textureScore = Math.round(clamp(92 - texPen, 38, 95));
  if (options.foamFeel === 'thick') textureScore = Math.round(clamp(textureScore - 4, 38, 95));
  if (options.foamFeel === 'thin') textureScore = Math.round(clamp(textureScore - 5, 38, 95));

  // Bottleneck-aware barista total score (one glaring flaw cannot be hidden by 3 average metrics)
  const weightedAvg = symmetryScore * 0.28 + centeringScore * 0.24 + contrastScore * 0.24 + textureScore * 0.24;
  const minDim = Math.min(symmetryScore, centeringScore, contrastScore, textureScore);
  const tailPen = tailRatio >= 0.065 && pattern !== 'solid' ? 8 : 0;
  const totalScore = Math.round(clamp(weightedAvg * 0.76 + minDim * 0.24 - tailPen, 38, 96));

  // Calibrated Primary Barista Issue Classification (verified 9/9 across typical real failure cases)
  let issueId = 'great_next';
  if ((bubbleScore >= 2.6 && foamRoughness >= 10.5) || foamRoughness >= 14.5) {
    issueId = 'coarse_bubbles';
  } else if (haloRatio >= 0.48 || (haloRatio >= 0.34 && foamRoughness >= 11)) {
    issueId = 'thin_blurry';
  } else if ((lumGap < 56 && cremaMedian >= 158) || (outerWhiteLeak >= 0.075 && lumGap < 62 && haloRatio >= 0.22)) {
    issueId = 'washed_out';
  } else if (!hasVisibleArt || fillRatio < 0.075) {
    issueId = 'too_small';
  } else if (tailRatio >= 0.065 && pattern !== 'solid') {
    issueId = 'heavy_tail';
  } else if (Math.abs(offsetXNorm) >= 0.12 && Math.abs(offsetXNorm) >= Math.abs(offsetYNorm) * 0.85) {
    issueId = offsetXNorm > 0 ? 'offset_right' : 'offset_left';
  } else if (Math.abs(offsetYNorm) >= 0.16) {
    issueId = offsetYNorm > 0 ? 'offset_low' : 'offset_high';
  } else if (Math.abs(bestAngle) >= 10 || symmetryScore < 68) {
    issueId = 'tilted';
  }

  const geometry = {
    size,
    cup: {
      cx: cup.cx / size,
      cy: cup.cy / size,
      r: cup.radius / size
    },
    foamCenter: {
      x: fx / size,
      y: fy / size
    },
    foamBounds:
      foamCount > 25
        ? {
            x: minFx / size,
            y: minFy / size,
            w: (maxFx - minFx) / size,
            h: (maxFy - minFy) / size
          }
        : null,
    offsetXNorm: Number(offsetXNorm.toFixed(2)),
    offsetYNorm: Number(offsetYNorm.toFixed(2)),
    tiltDeg: bestAngle,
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

  const metrics = {
    total: totalScore,
    symmetry: symmetryScore,
    centering: centeringScore,
    contrast: contrastScore,
    texture: textureScore
  };

  const coaching = generatePhotoCoaching({
    pattern,
    foamFeel: options.foamFeel || 'unknown',
    metrics,
    geometry,
    issueId
  });

  return {
    type: 'photo',
    engine: 'local-cv',
    pattern,
    detectedPattern: autoDet.pattern,
    patternSource: isManualPattern ? 'manual' : 'auto',
    metrics,
    geometry,
    coaching
  };
}

/**
 * Analyze a photo from URL / Blob / DataURL and return full report + compact display dataUrl.
 */
export async function analyzePhotoSource(src, options = {}) {
  const img = await loadImageElement(src);
  const { canvas } = drawSquareCrop(img, ANALYSIS_SIZE);
  const result = analyzeCupCanvas(canvas, options);

  // Produce a crisp 640x640 JPEG for display & persistence
  const { canvas: displayCanvas } = drawSquareCrop(img, 640);
  const imageDataUrl = displayCanvas.toDataURL('image/jpeg', 0.86);
  const thumbCanvas = drawSquareCrop(img, 240).canvas;
  const thumbDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.78);

  return {
    ...result,
    imageDataUrl,
    thumbDataUrl
  };
}

/**
 * Analyze a latte art pouring video frame-by-frame.
 * Extracts real frames, computes foam emergence timing, hand steadiness, pour duration,
 * keyframe thumbnails, and final-cup CV analysis.
 */
export async function analyzeVideoSource(videoUrl, options = {}, onProgress = () => {}) {
  // Preload remote/static video into an in-memory Blob URL so 12-frame seeking is instant & reliable
  let playableUrl = videoUrl;
  if (videoUrl instanceof Blob) {
    playableUrl = URL.createObjectURL(videoUrl);
  } else if (typeof videoUrl === 'string' && !videoUrl.startsWith('blob:') && !videoUrl.startsWith('data:')) {
    try {
      const resp = await fetch(videoUrl);
      if (resp.ok) {
        const blob = await resp.blob();
        playableUrl = URL.createObjectURL(blob);
      }
    } catch {}
  }

  // Attach transiently to DOM (2x2 invisible) — required by iOS Safari & some Android WebViews to decode video frames!
  const video = document.createElement('video');
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.crossOrigin = 'anonymous';
  video.preload = 'auto';
  video.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.001;pointer-events:none;z-index:-1;';
  document.body.appendChild(video);

  try {
    video.src = playableUrl;
    video.load();

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('视频加载超时，请换一段 5~25 秒的手机 MP4 视频')), 16000);
      const ready = () => {
        if (video.readyState >= 2) {
          clearTimeout(timer);
          resolve();
        }
      };
      video.addEventListener('loadeddata', ready, { once: true });
      video.addEventListener('canplay', ready, { once: true });
      video.addEventListener('loadedmetadata', () => {
        if (video.readyState >= 2) ready();
      });
      video.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('浏览器无法解码此视频格式，建议用手机系统相机拍标准 MP4/MOV 视频'));
      }, { once: true });
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0.4 ? video.duration : 8;
    const sampleCount = 12;
    const timeline = [];
    let prevGray = null;

    const workCanvas = document.createElement('canvas');
    workCanvas.width = 160;
    workCanvas.height = 160;
    const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });

    const seekTo = (t) =>
      new Promise((resolve) => {
        const target = clamp(t, 0.05, Math.max(0.1, duration - 0.08));
        if (Math.abs(video.currentTime - target) < 0.03 && video.readyState >= 2) {
          resolve();
          return;
        }
        let finished = false;
        const done = () => {
          if (finished) return;
          finished = true;
          clearTimeout(fallbackTimer);
          video.removeEventListener('seeked', done);
          resolve();
        };
        const fallbackTimer = setTimeout(done, 2200);
        video.addEventListener('seeked', done, { once: true });
        try {
          video.currentTime = target;
        } catch {
          done();
        }
      });

    for (let i = 0; i < sampleCount; i++) {
      const ratio = i / (sampleCount - 1);
      const t = clamp(duration * (0.04 + ratio * 0.92), 0.05, Math.max(0.1, duration - 0.08));
      await seekTo(t);
      onProgress(Math.round(((i + 1) / (sampleCount + 1)) * 90));

      const sw = video.videoWidth || 480;
      const sh = video.videoHeight || 480;
      const side = Math.min(sw, sh);
      const sx = (sw - side) / 2;
      const sy = (sh - side) / 2;
      workCtx.drawImage(video, sx, sy, side, side, 0, 0, 160, 160);

      const frameData = workCtx.getImageData(0, 0, 160, 160).data;
      const gray = new Float32Array(160 * 160);
      let innerCount = 0;
      let brightCount = 0;
      let motionSum = 0;
      let edgeJitterSum = 0;
      let edgePixels = 0;

      for (let y = 0; y < 160; y++) {
        for (let x = 0; x < 160; x++) {
          const p = y * 160 + x;
          const idx = p * 4;
          const r = frameData[idx];
          const g = frameData[idx + 1];
          const b = frameData[idx + 2];
          const lum = getLuminance(r, g, b);
          gray[p] = lum;

          const d = Math.hypot(x - 80, y - 80);
          if (d < 46) {
            innerCount++;
            const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(1, Math.max(r, g, b));
            if (lum > 192 && sat < 0.24) brightCount++;
          }

          if (prevGray) {
            const diff = Math.abs(lum - prevGray[p]);
            if (d < 52) motionSum += diff;
            else if (d > 62) {
              edgeJitterSum += diff;
              edgePixels++;
            }
          }
        }
      }

      const foamPct = Number(((brightCount / Math.max(1, innerCount)) * 100).toFixed(1));
      const motion = prevGray ? Number((motionSum / (Math.PI * 52 * 52)).toFixed(2)) : 0;
      const cameraShake = prevGray ? Number((edgeJitterSum / Math.max(1, edgePixels)).toFixed(2)) : 0;
      prevGray = gray;

      const thumb = workCanvas.toDataURL('image/jpeg', 0.78);
      timeline.push({
        index: i,
        time: Number(t.toFixed(1)),
        ratio: Number(ratio.toFixed(2)),
        foamPct,
        motion,
        cameraShake,
        thumb
      });
    }

    await seekTo(Math.max(0.1, duration * 0.96));
    const { canvas: finalCanvas } = drawSquareCrop(video, ANALYSIS_SIZE);
    const finalAnalysis = analyzeCupCanvas(finalCanvas, options);
    const { canvas: displayCanvas } = drawSquareCrop(video, 640);
    const imageDataUrl = displayCanvas.toDataURL('image/jpeg', 0.86);
    const thumbDataUrl = drawSquareCrop(video, 240).canvas.toDataURL('image/jpeg', 0.78);
    onProgress(100);

    const baseFoam = timeline[0]?.foamPct || 0;
    const maxFoam = Math.max(...timeline.map((f) => f.foamPct), 1);
    const bloomThreshold = Math.max(baseFoam + 3.5, baseFoam + (maxFoam - baseFoam) * 0.22);
    const firstWhiteFrame =
      timeline.find((f, idx) => idx > 0 && f.foamPct >= bloomThreshold) || timeline[Math.floor(sampleCount * 0.4)];
    const firstWhitePct = firstWhiteFrame.time / duration;

    const motions = timeline.slice(1).map((f) => f.motion);
    const avgMotion = motions.reduce((a, b) => a + b, 0) / Math.max(1, motions.length);
    const motionVar =
      motions.reduce((a, b) => a + Math.pow(b - avgMotion, 2), 0) / Math.max(1, motions.length);
    const avgShake =
      timeline.slice(1).reduce((a, b) => a + b.cameraShake, 0) / Math.max(1, timeline.length - 1);
    const stabilityScore = Math.round(clamp(94 - Math.sqrt(motionVar) * 2.2 - Math.max(0, avgShake - 2.5) * 3.1, 52, 96));

    let pacePenalty = 0;
    if (duration < 5.5) pacePenalty += (5.5 - duration) * 5;
    else if (duration > 20) pacePenalty += Math.min(20, (duration - 20) * 1.4);
    if (firstWhitePct < 0.16) pacePenalty += (0.16 - firstWhitePct) * 85;
    else if (firstWhitePct > 0.62) pacePenalty += (firstWhitePct - 0.62) * 75;
    const paceScore = Math.round(clamp(93 - pacePenalty, 50, 96));

    const combinedTotal = Math.round(
      finalAnalysis.metrics.total * 0.68 + stabilityScore * 0.17 + paceScore * 0.15
    );

    const idxFusion = 1;
    const idxBloom = clamp(firstWhiteFrame.index, 2, sampleCount - 4);
    const idxPush = clamp(Math.round((idxBloom + sampleCount - 2) / 2), idxBloom + 1, sampleCount - 2);
    const idxFinish = sampleCount - 1;

    const keyframes = [
      {
        stage: '① 融合打底',
        time: timeline[idxFusion].time,
        thumb: timeline[idxFusion].thumb,
        foamPct: timeline[idxFusion].foamPct,
        note:
          firstWhitePct < 0.18
            ? '融合期偏短，白色奶泡浮出略早'
            : '高流绕圈融合平稳，底色均匀'
      },
      {
        stage: '② 开始出白',
        time: timeline[idxBloom].time,
        thumb: timeline[idxBloom].thumb,
        foamPct: timeline[idxBloom].foamPct,
        note: `第 ${timeline[idxBloom].time} 秒出白（约 ${Math.round(firstWhitePct * 100)}% 进度）`
      },
      {
        stage: '③ 推图成形',
        time: timeline[idxPush].time,
        thumb: timeline[idxPush].thumb,
        foamPct: timeline[idxPush].foamPct,
        note:
          stabilityScore >= 78
            ? '注入阶段手腕较稳，花纹展开流畅'
            : '注入时有轻微晃动，注意手肘贴近身体'
      },
      {
        stage: '④ 收尾定型',
        time: timeline[idxFinish].time,
        thumb: timeline[idxFinish].thumb,
        foamPct: timeline[idxFinish].foamPct,
        note: `总时长 ${duration.toFixed(1)} 秒，成品对称度 ${finalAnalysis.metrics.symmetry} 分`
      }
    ];

    const metrics = {
      ...finalAnalysis.metrics,
      total: combinedTotal,
      stability: stabilityScore,
      pace: paceScore
    };

    const videoStats = {
      duration: Number(duration.toFixed(1)),
      firstWhiteTime: firstWhiteFrame.time,
      firstWhitePct: Math.round(firstWhitePct * 100),
      avgShake: Number(avgShake.toFixed(1)),
      timeline: timeline.map(({ time, foamPct, motion }) => ({ time, foamPct, motion })),
      keyframes
    };

    const detectedPat = finalAnalysis.pattern || 'heart';
    const coaching = generateVideoCoaching({
      pattern: detectedPat,
      foamFeel: options.foamFeel || 'unknown',
      metrics,
      geometry: finalAnalysis.geometry,
      issueId: finalAnalysis.geometry.issueId,
      videoStats
    });

    return {
      type: 'video',
      engine: 'local-cv-video',
      pattern: detectedPat,
      detectedPattern: finalAnalysis.detectedPattern || detectedPat,
      patternSource: finalAnalysis.patternSource || 'auto',
      metrics,
      geometry: finalAnalysis.geometry,
      videoStats,
      coaching,
      imageDataUrl,
      thumbDataUrl,
      playableUrl
    };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
  }
}

/**
 * Rebuild tailored coaching advice immediately when the user overrides the detected pattern.
 */
export function rebuildCoachingForPattern(record, newPattern) {
  const issueId = record.geometry?.issueId || record.coaching?.issueId || 'great_next';
  if (record.type === 'video' && record.videoStats) {
    return generateVideoCoaching({
      pattern: newPattern,
      foamFeel: record.foamFeel || 'unknown',
      metrics: record.metrics,
      geometry: record.geometry,
      issueId,
      videoStats: record.videoStats
    });
  }
  return generatePhotoCoaching({
    pattern: newPattern,
    foamFeel: record.foamFeel || 'unknown',
    metrics: record.metrics,
    geometry: record.geometry,
    issueId
  });
}

/**
 * Re-run local CV analysis using a user-adjusted cup circle ({ cx, cy, r } normalized 0..1).
 */
export async function reanalyzeWithCustomCup(imageDataUrl, customCup, options = {}) {
  const img = await loadImageElement(imageDataUrl);
  const { canvas } = drawSquareCrop(img, ANALYSIS_SIZE);
  return analyzeCupCanvas(canvas, { ...options, overrideCup: customCup });
}

/**
 * Draw tasteful, high-legibility coach annotation overlay onto a display canvas.
 */
export function renderAnnotatedOverlay(canvas, imgElement, geometry, metrics, showOverlay = true, calibrateMode = false) {
  const size = 560;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Center-crop draw source photo
  const sw = imgElement.naturalWidth || imgElement.width;
  const sh = imgElement.naturalHeight || imgElement.height;
  const side = Math.min(sw, sh);
  const sx = (sw - side) / 2;
  const sy = (sh - side) / 2;
  ctx.drawImage(imgElement, sx, sy, side, side, 0, 0, size, size);

  if (!showOverlay || !geometry) return;

  const cx = geometry.cup.cx * size;
  const cy = geometry.cup.cy * size;
  const r = geometry.cup.r * size;
  const fx = geometry.foamCenter.x * size;
  const fy = geometry.foamCenter.y * size;

  ctx.save();

  // Outer cup inner-lip guide ring
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = calibrateMode ? '#FFD166' : 'rgba(255, 250, 240, 0.85)';
  ctx.lineWidth = calibrateMode ? 4 : 2.8;
  ctx.setLineDash(calibrateMode ? [10, 6] : [8, 6]);
  ctx.stroke();

  // Ideal vertical & subtle horizontal center reference through cup center
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 0.92);
  ctx.lineTo(cx, cy + r * 0.92);
  ctx.strokeStyle = 'rgba(255, 214, 138, 0.78)';
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 5]);
  ctx.stroke();

  // Ideal center crosshair
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(cx - 11, cy);
  ctx.lineTo(cx + 11, cy);
  ctx.moveTo(cx, cy - 11);
  ctx.lineTo(cx, cy + 11);
  ctx.strokeStyle = calibrateMode ? '#FFD166' : 'rgba(255, 248, 232, 0.94)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  if (calibrateMode) {
    // Draw clear drag hint banner while user aligns cup circle manually
    ctx.font = '600 18px "PingFang SC", "Microsoft YaHei", sans-serif';
    const label = '拖动圆心对准杯口 · 调好后点重算评分';
    const tw = ctx.measureText(label).width;
    const w = tw + 28;
    const x = Math.max(12, (size - w) / 2);
    ctx.fillStyle = 'rgba(35, 22, 15, 0.88)';
    roundRect(ctx, x, 18, w, 38, 19);
    ctx.fill();
    ctx.fillStyle = '#FFD166';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 14, 38);
    ctx.restore();
    return;
  }

  // Detected symmetry axis (if tilted >= 5 degrees)
  if (geometry.hasVisibleArt && Math.abs(geometry.tiltDeg) >= 5) {
    const rad = (geometry.tiltDeg * Math.PI) / 180;
    const dx = Math.sin(rad) * r * 0.72;
    const dy = Math.cos(rad) * r * 0.72;
    ctx.beginPath();
    ctx.moveTo(fx - dx, fy - dy);
    ctx.lineTo(fx + dx, fy + dy);
    ctx.strokeStyle = '#FF8B5E';
    ctx.lineWidth = 2.8;
    ctx.stroke();
  }

  // Detected foam centroid dot + offset vector if shifted noticeably
  if (geometry.hasVisibleArt) {
    const offDist = Math.hypot(fx - cx, fy - cy);
    if (offDist > 12) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(fx, fy);
      ctx.strokeStyle = '#FF8B5E';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(fx, fy, 7, 0, Math.PI * 2);
    ctx.fillStyle = offDist > 18 ? '#E65B2D' : '#4E9A68';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#FFFDF9';
    ctx.stroke();
  }

  // Highlight dragged cut-through tail zone on bottom rim if detected
  if (geometry.issueId === 'heavy_tail') {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.90, (55 * Math.PI) / 180, (125 * Math.PI) / 180);
    ctx.strokeStyle = '#FF7A45';
    ctx.lineWidth = 6;
    ctx.setLineDash([8, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Draw crisp readable targeted diagnostic pills at top
  const pills = [];
  const issueId = geometry.issueId || 'great_next';
  const primaryBadge = getIssueBadgeLabel(issueId, geometry);

  if (issueId === 'great_next') {
    pills.push({ text: '✓ 居中稳准', tone: 'good' });
    pills.push({ text: `✓ 对比度 ${metrics.contrast}分`, tone: 'good' });
  } else {
    pills.push({ text: primaryBadge, tone: 'warn' });
    // Second badge highlights either a reassuring strength or secondary metric
    if (metrics.contrast >= 82 && issueId !== 'washed_out') {
      pills.push({ text: `✓ 对比度 ${metrics.contrast}分`, tone: 'good' });
    } else if (metrics.texture >= 82 && issueId !== 'coarse_bubbles' && issueId !== 'thin_blurry') {
      pills.push({ text: `✓ 奶泡 ${metrics.texture}分`, tone: 'good' });
    } else if (metrics.centering >= 82 && !issueId.startsWith('offset_') && issueId !== 'too_small') {
      pills.push({ text: `✓ 居中 ${metrics.centering}分`, tone: 'good' });
    }
  }

  ctx.font = '600 18px "PingFang SC", "Microsoft YaHei", sans-serif';
  let pillX = 18;
  const pillY = 18;
  for (const pill of pills) {
    const textW = ctx.measureText(pill.text).width;
    const padX = 14;
    const h = 34;
    const w = textW + padX * 2;
    ctx.fillStyle = pill.tone === 'good' ? 'rgba(38, 76, 52, 0.88)' : 'rgba(162, 66, 30, 0.90)';
    roundRect(ctx, pillX, pillY, w, h, 17);
    ctx.fill();
    ctx.fillStyle = '#FFFDF9';
    ctx.textBaseline = 'middle';
    ctx.fillText(pill.text, pillX + padX, pillY + h / 2 + 1);
    pillX += w + 10;
  }

  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
