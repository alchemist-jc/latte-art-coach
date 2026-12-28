import { generatePhotoCoaching, generateVideoCoaching } from './coach.js';

const ANALYSIS_SIZE = 320;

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

  const lums = new Float32Array(size * size);
  const sats = new Float32Array(size * size);
  const insideMask = new Uint8Array(size * size);
  const innerLums = [];
  const cremaLums = [];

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
      lums[p] = lum;
      sats[p] = hsl.s;

      if (dx * dx + dy * dy <= innerR2) {
        insideMask[p] = 1;
        innerLums.push(lum);
        // Warm golden-brown espresso crema signature
        if (hsl.h >= 15 && hsl.h <= 48 && hsl.s >= 0.25 && lum >= 55 && lum <= 198) {
          cremaLums.push(lum);
        }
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
    cremaLums.length > 100
      ? cremaLums.sort((a, b) => a - b)[Math.floor(cremaLums.length * 0.5)]
      : p45;

  // Adaptive threshold for bright milk foam art inside the cup
  const foamThreshold = clamp(
    Math.max(cremaMedian + Math.max(26, dynamicRange * 0.34), p92 - dynamicRange * 0.34),
    158,
    228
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

  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const p = y * size + x;
      if (!insideMask[p]) continue;
      const lum = lums[p];
      const sat = sats[p];
      // Exclude specular rim bleed right at 88..91% radius by tightening foam check near edge
      const distRatio = Math.hypot(x - cup.cx, y - cup.cy) / innerR;
      const edgePenalty = distRatio > 0.86 ? 18 : 0;

      if (lum > foamThreshold + edgePenalty && sat < 0.34) {
        foamMask[p] = 1;
        foamCount++;
        const w = (lum - foamThreshold + 12) / 60;
        sumX += x * w;
        sumY += y * w;
        sumWeight += w;
        foamLumSum += lum;
        if (x < minFx) minFx = x;
        if (x > maxFx) maxFx = x;
        if (y < minFy) minFy = y;
        if (y > maxFy) maxFy = y;
      }
    }
  }

  const fillRatio = foamCount / nInner;
  const hasVisibleArt = fillRatio >= 0.025;

  const fx = sumWeight > 0 ? sumX / sumWeight : cup.cx;
  const fy = sumWeight > 0 ? sumY / sumWeight : cup.cy;
  const offsetXNorm = (fx - cup.cx) / innerR; // + right, - left
  const offsetYNorm = (fy - cup.cy) / innerR; // + down, - up
  const radialOffset = Math.hypot(offsetXNorm, offsetYNorm);

  // 1. Centering & Proportion Score
  // Ideal fillRatio for heart/tulip/solid is around 0.16..0.46; radialOffset < 0.10 is great
  let sizePenalty = 0;
  if (fillRatio < 0.06) sizePenalty = 36;
  else if (fillRatio < 0.13) sizePenalty = (0.13 - fillRatio) * 185;
  else if (fillRatio > 0.56) sizePenalty = (fillRatio - 0.56) * 110;

  const offsetPenalty = Math.max(0, radialOffset - 0.045) * 115;
  const centeringScore = Math.round(clamp(96 - offsetPenalty - sizePenalty, 42, 97));

  // 2. Symmetry & Tilt Angle Detection (mirror correlation across tested angles)
  let bestAngle = 0;
  let bestIntrinsicSym = 0;
  let uprightCupSym = 0;

  const sampleStep = 3;
  for (let deg = -24; deg <= 24; deg += 3) {
    const rad = (deg * Math.PI) / 180;
    const nx = Math.cos(rad); // axis normal X (horizontal when deg=0)
    const ny = Math.sin(rad); // axis normal Y
    const pivotX = deg === 0 ? (cup.cx * 0.55 + fx * 0.45) : fx;
    const pivotY = deg === 0 ? (cup.cy * 0.55 + fy * 0.45) : fy;

    let diffSum = 0;
    let foamOverlap = 0;
    let foamUnion = 0;
    let pairCount = 0;

    for (let y = Math.max(2, Math.floor(cup.cy - innerR)); y < Math.min(size - 2, Math.ceil(cup.cy + innerR)); y += sampleStep) {
      for (let x = Math.max(2, Math.floor(cup.cx - innerR)); x < Math.min(size - 2, Math.ceil(cup.cx + innerR)); x += sampleStep) {
        const p = y * size + x;
        if (!insideMask[p]) continue;
        const rx = x - pivotX;
        const ry = y - pivotY;
        const proj = rx * nx + ry * ny;
        if (proj <= 0) continue; // only mirror one half onto the other

        const mx = Math.round(x - 2 * proj * nx);
        const my = Math.round(y - 2 * proj * ny);
        if (mx < 1 || mx >= size - 1 || my < 1 || my >= size - 1) continue;
        const mp = my * size + mx;
        if (!insideMask[mp]) continue;

        diffSum += Math.abs(lums[p] - lums[mp]);
        pairCount++;
        if (foamMask[p] || foamMask[mp]) {
          foamUnion++;
          if (foamMask[p] && foamMask[mp]) foamOverlap++;
        }
      }
    }

    const lumSym = pairCount > 30 ? 1 - diffSum / (pairCount * Math.max(48, dynamicRange)) : 0.5;
    const maskIoU = foamUnion > 15 ? foamOverlap / foamUnion : lumSym * 0.85;
    // Weight binary foam shape overlap higher so kitchen side-window sunlight doesn't unfairly penalize symmetry
    const combined = lumSym * 0.30 + maskIoU * 0.70;

    if (deg === 0) uprightCupSym = combined;
    if (combined > bestIntrinsicSym) {
      bestIntrinsicSym = combined;
      bestAngle = deg;
    }
  }

  // Also check horizontal shift effect on symmetry around cup center
  const shiftSymPenalty = Math.abs(offsetXNorm) * 44;
  const tiltPenalty = Math.max(0, Math.abs(bestAngle) - 3) * 0.85;
  const rawSym = (uprightCupSym * 0.62 + bestIntrinsicSym * 0.38) * 102 - shiftSymPenalty * 0.55 - tiltPenalty;
  const symmetryScore = Math.round(clamp(hasVisibleArt ? rawSym + 22 : 48, 44, 96));

  // 3. Contrast & Crema Fusion Score
  const meanFoamLum = foamCount > 20 ? foamLumSum / foamCount : p92;
  const lumGap = meanFoamLum - cremaMedian;
  const cremaRatio = cremaLums.length / nInner;
  const contrastRaw = 42 + (lumGap / 104) * 42 + clamp(cremaRatio, 0, 0.72) * 18;
  const contrastScore = Math.round(clamp(hasVisibleArt ? contrastRaw : contrastRaw - 18, 45, 95));

  // 4. Microfoam Silkiness & Edge Crispness
  let edgeGradSum = 0;
  let edgeCount = 0;
  let interiorRoughnessSum = 0;
  let interiorPinholes = 0;
  let interiorCount = 0;

  for (let y = 2; y < size - 2; y++) {
    for (let x = 2; x < size - 2; x++) {
      const p = y * size + x;
      if (!insideMask[p]) continue;
      if (foamMask[p]) {
        const neighborsWhite =
          foamMask[p - 1] + foamMask[p + 1] + foamMask[p - size] + foamMask[p + size];
        if (neighborsWhite < 4) {
          // Boundary pixel: compute Sobel magnitude
          const gx = lums[p + 1] - lums[p - 1];
          const gy = lums[p + size] - lums[p - size];
          edgeGradSum += Math.hypot(gx, gy);
          edgeCount++;
        } else {
          // Interior foam pixel: check smoothness & micro-bubble dark pits
          const avgN = (lums[p - 1] + lums[p + 1] + lums[p - size] + lums[p + size]) / 4;
          const lap = Math.abs(lums[p] - avgN);
          interiorRoughnessSum += lap;
          if (avgN - lums[p] > 10) interiorPinholes++;
          interiorCount++;
        }
      }
    }
  }

  // Also check dark pinhole speckles right around the foam boundary (visible microbubbles in crema/foam edge)
  let cremaBubbles = 0;
  let cremaCheckCount = 0;
  for (let y = 2; y < size - 2; y += 2) {
    for (let x = 2; x < size - 2; x += 2) {
      const p = y * size + x;
      if (!insideMask[p] || foamMask[p]) continue;
      cremaCheckCount++;
      const avgN = (lums[p - 2] + lums[p + 2] + lums[p - 2 * size] + lums[p + 2 * size]) / 4;
      if (avgN - lums[p] > 24) cremaBubbles++;
    }
  }

  const avgEdgeGrad = edgeCount > 10 ? edgeGradSum / edgeCount : 14;
  const avgInteriorRough = interiorCount > 30 ? interiorRoughnessSum / interiorCount : 4.5;
  const bubbleDensity = (interiorPinholes / Math.max(1, interiorCount)) * 120 + (cremaBubbles / Math.max(1, cremaCheckCount)) * 75;

  const crispBonus = clamp((avgEdgeGrad - 9) * 1.15, 0, 26);
  const roughPenalty = clamp((avgInteriorRough - 1.6) * 4.4, 0, 20) + clamp(bubbleDensity * 2.2, 0, 22);
  let textureScore = Math.round(clamp(81 + crispBonus - roughPenalty, 46, 95));

  // Softly incorporate optional user self-reported foam feel if provided
  if (options.foamFeel === 'thick') textureScore = Math.round(clamp(textureScore - 5, 45, 95));
  if (options.foamFeel === 'thin') textureScore = Math.round(clamp(textureScore - 6, 45, 95));

  // Total weighted score
  const totalScore = Math.round(
    symmetryScore * 0.30 +
      centeringScore * 0.25 +
      contrastScore * 0.23 +
      textureScore * 0.22
  );

  // Normalized geometry for overlay drawing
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
    bubbleRisk: Number(clamp(bubbleDensity, 0, 10).toFixed(1)),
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
    pattern: options.pattern || 'heart',
    foamFeel: options.foamFeel || 'unknown',
    metrics,
    geometry
  });

  return {
    type: 'photo',
    engine: 'local-cv',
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

    const coaching = generateVideoCoaching({
      pattern: options.pattern || 'heart',
      foamFeel: options.foamFeel || 'unknown',
      metrics,
      geometry: finalAnalysis.geometry,
      videoStats
    });

    return {
      type: 'video',
      engine: 'local-cv-video',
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

  // Draw crisp readable diagnostic pills at top
  const pills = [];
  const offX = geometry.offsetXNorm;
  const offY = geometry.offsetYNorm;
  const absX = Math.abs(offX);
  const absY = Math.abs(offY);

  if (absX > 0.11 || absY > 0.14) {
    if (absX >= absY * 0.85 && absX > 0.11) {
      pills.push({
        text: offX > 0 ? `落点偏右 ${Math.round(absX * 100)}%` : `落点偏左 ${Math.round(absX * 100)}%`,
        tone: 'warn'
      });
    } else {
      pills.push({
        text: offY > 0 ? `图案靠下 ${Math.round(absY * 100)}%` : `图案靠上 ${Math.round(absY * 100)}%`,
        tone: 'warn'
      });
    }
  } else {
    pills.push({ text: '✓ 居中位置很准', tone: 'good' });
  }

  if (Math.abs(geometry.tiltDeg) >= 6) {
    pills.push({
      text: `轴线偏斜约 ${Math.abs(geometry.tiltDeg)}°`,
      tone: 'warn'
    });
  } else {
    pills.push({ text: `✓ 对比度 ${metrics.contrast}分`, tone: 'good' });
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
