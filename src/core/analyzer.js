import { generatePhotoCoaching, generateVideoCoaching, getIssueBadgeLabel } from './coach.js';
import { analyzeImagePixels, clamp, evaluateBaristaScoring, getLuminance } from './cupVision.js';

const FULL_ANALYSIS_MAX_DIM = 640;
const DISPLAY_SIZE = 640;
const THUMB_SIZE = 240;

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

export function drawSquareCrop(source, size = DISPLAY_SIZE, cropRect = null) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const sw = source.videoWidth || source.naturalWidth || source.width;
  const sh = source.videoHeight || source.naturalHeight || source.height;
  let sx;
  let sy;
  let side;
  if (cropRect) {
    sx = cropRect.sx;
    sy = cropRect.sy;
    side = cropRect.side;
  } else {
    side = Math.min(sw, sh);
    sx = (sw - side) / 2;
    sy = (sh - side) / 2;
  }

  ctx.drawImage(source, sx, sy, side, side, 0, 0, size, size);
  return { canvas, ctx };
}

/**
 * Draw full source image preserving aspect ratio (max dimension <= maxDim) so off-center
 * or wide-angle oblique cups are NEVER clipped prior to ellipse rim detection.
 */
function drawFullAspect(source, maxDim = FULL_ANALYSIS_MAX_DIM) {
  const sw = source.videoWidth || source.naturalWidth || source.width;
  const sh = source.videoHeight || source.naturalHeight || source.height;
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const aw = Math.max(64, Math.round(sw * scale));
  const ah = Math.max(64, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = aw;
  canvas.height = ah;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, sw, sh, 0, 0, aw, ah);
  return { canvas, ctx, aw, ah, sw, sh };
}

/**
 * Compute a cup-centered square crop rect in original (sw, sh) pixel space and remap
 * normalized geometry coordinates cleanly into the 1:1 square display frame.
 */
function buildSmartCropAndRemap(geometry, ellipse, aw, ah, sw, sh) {
  const invX = sw / aw;
  const invY = sh / ah;
  const avgInv = 0.5 * (invX + invY);

  const cxO = ellipse.cx * invX;
  const cyO = ellipse.cy * invY;
  const rxO = ellipse.rx * avgInv;
  const ryO = ellipse.ry * avgInv;

  const minOrig = Math.min(sw, sh);
  const desiredSide = Math.max(rxO, ryO) * 2.72;
  const side = clamp(desiredSide, minOrig * 0.76, minOrig);
  const sx = clamp(cxO - side * 0.5, 0, Math.max(0, sw - side));
  const sy = clamp(cyO - side * 0.5, 0, Math.max(0, sh - side));

  const mapX = (nx) => (nx * sw - sx) / side;
  const mapY = (ny) => (ny * sh - sy) / side;

  const rxCrop = rxO / side;
  const ryCrop = ryO / side;
  const bubRadiusScale = minOrig / side;

  const remapped = {
    ...geometry,
    imageWidth: DISPLAY_SIZE,
    imageHeight: DISPLAY_SIZE,
    cup: {
      ...geometry.cup,
      cx: mapX(geometry.cup.cx),
      cy: mapY(geometry.cup.cy),
      r: 0.5 * (rxCrop + ryCrop),
      rx: rxCrop,
      ry: ryCrop,
      phi: geometry.cup.phi || 0,
      aspectRatio: Number((ryCrop / Math.max(1e-3, rxCrop)).toFixed(3))
    },
    cupCenterProj: geometry.cupCenterProj
      ? {
          x: mapX(geometry.cupCenterProj.x),
          y: mapY(geometry.cupCenterProj.y)
        }
      : {
          x: mapX(geometry.cup.cx),
          y: mapY(geometry.cup.cy)
        },
    foamCenter: {
      x: mapX(geometry.foamCenter.x),
      y: mapY(geometry.foamCenter.y)
    },
    spineLine: geometry.spineLine
      ? {
          ...geometry.spineLine,
          x1: mapX(geometry.spineLine.x1),
          y1: mapY(geometry.spineLine.y1),
          x2: mapX(geometry.spineLine.x2),
          y2: mapY(geometry.spineLine.y2)
        }
      : null,
    macroBubblePoints: Array.isArray(geometry.macroBubblePoints)
      ? geometry.macroBubblePoints.map((pt) => ({
          x: Number(mapX(pt.x).toFixed(4)),
          y: Number(mapY(pt.y).toFixed(4)),
          r: Number((pt.r * bubRadiusScale).toFixed(4))
        }))
      : []
  };

  return {
    cropRect: { sx, sy, side },
    geometry: remapped
  };
}

/**
 * Core local computer-vision analyzer on an arbitrary canvas (works for square crops,
 * custom manual recalibration, and video final frames).
 */
export function analyzeCupCanvas(canvas, options = {}) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, w, h);

  const core = analyzeImagePixels(imgData.data, w, h, options);
  const coaching = generatePhotoCoaching({
    pattern: core.pattern,
    foamFeel: options.foamFeel || 'unknown',
    metrics: core.metrics,
    geometry: core.geometry,
    issueId: core.geometry.issueId
  });

  return {
    type: 'photo',
    engine: 'local-cv',
    pattern: core.pattern,
    detectedPattern: core.detectedPattern,
    patternSource: core.patternSource,
    metrics: core.metrics,
    geometry: core.geometry,
    ellipse: core.ellipse,
    coaching
  };
}

/**
 * Analyze a photo from URL / Blob / DataURL on the FULL aspect-preserved image first
 * (zero rim clipping on 4:3 / 3:4 / 16:9 oblique phone shots!), then generate a smart
 * cup-centered 640x640 display JPEG & 240x240 thumbnail with remapped ellipse geometry.
 */
export async function analyzePhotoSource(src, options = {}) {
  const img = await loadImageElement(src);
  const { canvas: fullCanvas, aw, ah, sw, sh } = drawFullAspect(img, FULL_ANALYSIS_MAX_DIM);
  const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
  const fullData = fullCtx.getImageData(0, 0, aw, ah).data;

  const core = analyzeImagePixels(fullData, aw, ah, options);
  const { cropRect, geometry } = buildSmartCropAndRemap(core.geometry, core.ellipse, aw, ah, sw, sh);

  const coaching = generatePhotoCoaching({
    pattern: core.pattern,
    foamFeel: options.foamFeel || 'unknown',
    metrics: core.metrics,
    geometry,
    issueId: geometry.issueId
  });

  const { canvas: displayCanvas } = drawSquareCrop(img, DISPLAY_SIZE, cropRect);
  const imageDataUrl = displayCanvas.toDataURL('image/jpeg', 0.86);
  const { canvas: thumbCanvas } = drawSquareCrop(img, THUMB_SIZE, cropRect);
  const thumbDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.78);

  return {
    type: 'photo',
    engine: 'local-cv',
    pattern: core.pattern,
    detectedPattern: core.detectedPattern,
    patternSource: core.patternSource,
    metrics: core.metrics,
    geometry,
    coaching,
    imageDataUrl,
    thumbDataUrl
  };
}

/**
 * Analyze a latte art pouring video frame-by-frame.
 * Extracts real frames, computes foam emergence timing, hand steadiness, pour duration,
 * keyframe thumbnails, and final-cup perspective-invariant CV analysis.
 */
export async function analyzeVideoSource(videoUrl, options = {}, onProgress = () => {}) {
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
      video.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new Error('浏览器无法解码此视频格式，建议用手机系统相机拍标准 MP4/MOV 视频'));
        },
        { once: true }
      );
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
    const { canvas: fullCanvas, aw, ah, sw, sh } = drawFullAspect(video, FULL_ANALYSIS_MAX_DIM);
    const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
    const fullData = fullCtx.getImageData(0, 0, aw, ah).data;
    const core = analyzeImagePixels(fullData, aw, ah, options);
    const { cropRect, geometry: finalGeometry } = buildSmartCropAndRemap(core.geometry, core.ellipse, aw, ah, sw, sh);

    const { canvas: displayCanvas } = drawSquareCrop(video, DISPLAY_SIZE, cropRect);
    const imageDataUrl = displayCanvas.toDataURL('image/jpeg', 0.86);
    const thumbDataUrl = drawSquareCrop(video, THUMB_SIZE, cropRect).canvas.toDataURL('image/jpeg', 0.78);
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
      core.metrics.total * 0.68 + stabilityScore * 0.17 + paceScore * 0.15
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
        note: `总时长 ${duration.toFixed(1)} 秒，成品对称度 ${core.metrics.symmetry} 分`
      }
    ];

    const metrics = {
      ...core.metrics,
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

    const detectedPat = core.pattern || 'heart';
    const coaching = generateVideoCoaching({
      pattern: detectedPat,
      foamFeel: options.foamFeel || 'unknown',
      metrics,
      geometry: finalGeometry,
      issueId: finalGeometry.issueId,
      videoStats
    });

    return {
      type: 'video',
      engine: 'local-cv-video',
      pattern: detectedPat,
      detectedPattern: core.detectedPattern || detectedPat,
      patternSource: core.patternSource || 'auto',
      metrics,
      geometry: finalGeometry,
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
 * Re-evaluate pattern-aware barista scoring + coaching immediately when the user overrides the detected pattern.
 * Uses cached `geometry.scoreFeatures` for synchronous re-scoring, with graceful fallback for legacy v1.7 records.
 */
export function reanalyzeForPattern(record, newPattern) {
  const sf = record.geometry?.scoreFeatures;
  let metrics = record.metrics;
  let geometry = record.geometry;
  let issueId = record.geometry?.issueId || record.coaching?.issueId || 'great_next';

  if (sf) {
    const scored = evaluateBaristaScoring(sf, newPattern, {
      foamFeel: record.foamFeel || 'unknown'
    });
    issueId = scored.issueId;
    geometry = { ...record.geometry, issueId, positiveMerits: scored.positiveMerits || [] };
    if (record.type === 'video' && record.metrics?.stability != null && record.metrics?.pace != null) {
      const combinedTotal = Math.round(
        scored.metrics.total * 0.68 + record.metrics.stability * 0.17 + record.metrics.pace * 0.15
      );
      metrics = {
        ...scored.metrics,
        stability: record.metrics.stability,
        pace: record.metrics.pace,
        total: combinedTotal
      };
    } else {
      metrics = scored.metrics;
    }
  }

  const coaching =
    record.type === 'video' && record.videoStats
      ? generateVideoCoaching({
          pattern: newPattern,
          foamFeel: record.foamFeel || 'unknown',
          metrics,
          geometry,
          issueId,
          videoStats: record.videoStats
        })
      : generatePhotoCoaching({
          pattern: newPattern,
          foamFeel: record.foamFeel || 'unknown',
          metrics,
          geometry,
          issueId
        });

  return { metrics, geometry, coaching };
}

/**
 * Rebuild tailored coaching advice immediately when the user overrides the detected pattern.
 */
export function rebuildCoachingForPattern(record, newPattern) {
  return reanalyzeForPattern(record, newPattern).coaching;
}

/**
 * Re-run perspective-invariant CV analysis using a user-adjusted cup ellipse
 * ({ cx, cy, rx, ry, phi } or legacy { cx, cy, r }, normalized 0..1 on the square display image).
 */
export async function reanalyzeWithCustomCup(imageDataUrl, customCup, options = {}) {
  const img = await loadImageElement(imageDataUrl);
  const { canvas } = drawSquareCrop(img, DISPLAY_SIZE);
  const overrideEllipse = {
    cx: customCup.cx,
    cy: customCup.cy,
    rx: customCup.rx ?? customCup.r ?? 0.36,
    ry: customCup.ry ?? customCup.r ?? 0.36,
    phi: customCup.phi || 0
  };
  return analyzeCupCanvas(canvas, { ...options, overrideEllipse });
}

/**
 * Draw tasteful, high-legibility perspective-aware coach annotation overlay onto a display canvas.
 * Supports true oblique ellipses (cx, cy, rx, ry, phi), projected pattern symmetry spine line,
 * detected isolated macro-bubble rings, and spine-aligned tail markers.
 */
export function renderAnnotatedOverlay(canvas, imgElement, geometry, metrics, showOverlay = true, calibrateMode = false) {
  const size = 560;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Center-crop draw source photo (for 640x640 display crops, sw === sh so this draws 1:1 with zero cropping)
  const sw = imgElement.naturalWidth || imgElement.width;
  const sh = imgElement.naturalHeight || imgElement.height;
  const side = Math.min(sw, sh);
  const sx = (sw - side) / 2;
  const sy = (sh - side) / 2;
  ctx.drawImage(imgElement, sx, sy, side, side, 0, 0, size, size);

  if (!showOverlay || !geometry || !geometry.cup) return;

  const cup = geometry.cup;
  const cx = cup.cx * size;
  const cy = cup.cy * size;
  const rx = (cup.rx ?? cup.r ?? 0.36) * size;
  const ry = (cup.ry ?? cup.r ?? 0.36) * size;
  const phi = cup.phi || 0;

  const centerX = geometry.cupCenterProj ? geometry.cupCenterProj.x * size : cx;
  const centerY = geometry.cupCenterProj ? geometry.cupCenterProj.y * size : cy;
  const fx = geometry.foamCenter ? geometry.foamCenter.x * size : centerX;
  const fy = geometry.foamCenter ? geometry.foamCenter.y * size : centerY;

  ctx.save();

  // 1. Outer cup inner-lip ELLIPSE guide ring (hugs true coffee rim at any pitch/roll angle!)
  if (calibrateMode) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(8, rx), Math.max(8, ry), phi, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(26, 16, 10, 0.52)';
    ctx.lineWidth = 6.5;
    ctx.setLineDash([]);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(8, rx), Math.max(8, ry), phi, 0, Math.PI * 2);
  ctx.strokeStyle = calibrateMode ? '#FFFDF7' : 'rgba(255, 250, 240, 0.90)';
  ctx.lineWidth = calibrateMode ? 3.8 : 3;
  ctx.setLineDash(calibrateMode ? [10, 6] : [8, 6]);
  ctx.stroke();

  // 2. Projected pattern symmetry centerline (or cup vertical reference in calibrate mode)
  ctx.beginPath();
  if (!calibrateMode && geometry.spineLine) {
    ctx.moveTo(geometry.spineLine.x1 * size, geometry.spineLine.y1 * size);
    ctx.lineTo(geometry.spineLine.x2 * size, geometry.spineLine.y2 * size);
  } else {
    const sphi = Math.sin(phi);
    const cphi = Math.cos(phi);
    ctx.moveTo(cx + ry * 0.92 * sphi, cy - ry * 0.92 * cphi);
    ctx.lineTo(cx - ry * 0.92 * sphi, cy + ry * 0.92 * cphi);
  }
  ctx.strokeStyle = 'rgba(255, 214, 138, 0.86)';
  ctx.lineWidth = 2.4;
  ctx.setLineDash([6, 5]);
  ctx.stroke();

  // 3. Ideal cup center crosshair
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(centerX - 10, centerY);
  ctx.lineTo(centerX + 10, centerY);
  ctx.moveTo(centerX, centerY - 10);
  ctx.lineTo(centerX, centerY + 10);
  ctx.strokeStyle = calibrateMode ? '#FFD166' : 'rgba(255, 248, 232, 0.95)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  if (calibrateMode) {
    const cphi = Math.cos(phi);
    const sphi = Math.sin(phi);
    const handles = [
      { x: cx + rx * cphi, y: cy + rx * sphi },
      { x: cx - rx * cphi, y: cy - rx * sphi },
      { x: cx - ry * sphi, y: cy + ry * cphi },
      { x: cx + ry * sphi, y: cy - ry * cphi }
    ];
    for (const h of handles) {
      ctx.beginPath();
      ctx.arc(h.x, h.y, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFDF7';
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#A84B28';
      ctx.stroke();
    }

    ctx.font = '600 17px "PingFang SC", "Microsoft YaHei", sans-serif';
    const label = '双指捏合缩放圆环 · 单指拖圆心或四边圆点';
    const tw = ctx.measureText(label).width;
    const w = tw + 26;
    const x = Math.max(10, (size - w) / 2);
    ctx.fillStyle = 'rgba(35, 22, 15, 0.88)';
    roundRect(ctx, x, 16, w, 38, 19);
    ctx.fill();
    ctx.fillStyle = '#FFD166';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 13, 36);
    ctx.restore();
    return;
  }

  // 4. Detected foam centroid dot + offset vector if noticeably off-center in cup coordinates
  if (geometry.hasVisibleArt) {
    const offDist = Math.hypot(fx - centerX, fy - centerY);
    const offNorm = Math.hypot(geometry.offsetXNorm || 0, geometry.offsetYNorm || 0);
    if (offNorm >= 0.11 && offDist > 12) {
      ctx.beginPath();
      ctx.moveTo(centerX, centerY);
      ctx.lineTo(fx, fy);
      ctx.strokeStyle = '#FF8B5E';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(fx, fy, 7, 0, Math.PI * 2);
    ctx.fillStyle = offNorm >= 0.12 ? '#E65B2D' : '#4E9A68';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#FFFDF9';
    ctx.stroke();
  }

  // 5a. Subtle amber rings around detected macro-bubbles when clearly present (>= 2 or coarse_bubbles issue)
  const bubPts = Array.isArray(geometry.macroBubblePoints) ? geometry.macroBubblePoints : [];
  if (bubPts.length > 0 && ((geometry.macroBubbleCount || 0) >= 2 || geometry.issueId === 'coarse_bubbles')) {
    ctx.save();
    for (const bp of bubPts.slice(0, 6)) {
      const bx = bp.x * size;
      const by = bp.y * size;
      const br = clamp((bp.r || 0.018) * size + 6, 10, 22);
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(26, 16, 10, 0.45)';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.strokeStyle = '#FFB74D';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5b. Highlight dragged cut-through tail zone along the actual bottom spine exit (rotation-aware!)
  if (geometry.issueId === 'heavy_tail') {
    if (geometry.spineLine) {
      const tx1 = geometry.spineLine.x1 * size;
      const ty1 = geometry.spineLine.y1 * size;
      const tx2 = geometry.spineLine.x2 * size;
      const ty2 = geometry.spineLine.y2 * size;
      const tailStartX = tx1 + (tx2 - tx1) * 0.78;
      const tailStartY = ty1 + (ty2 - ty1) * 0.78;
      const tailEndX = tx1 + (tx2 - tx1) * 0.98;
      const tailEndY = ty1 + (ty2 - ty1) * 0.98;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(tailStartX, tailStartY);
      ctx.lineTo(tailEndX, tailEndY);
      ctx.strokeStyle = 'rgba(255, 122, 69, 0.92)';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.setLineDash([7, 6]);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(tailEndX, tailEndY, 13, 0, Math.PI * 2);
      ctx.strokeStyle = '#FF7A45';
      ctx.lineWidth = 3;
      ctx.setLineDash([]);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.91, ry * 0.91, phi, (55 * Math.PI) / 180, (125 * Math.PI) / 180);
      ctx.strokeStyle = '#FF7A45';
      ctx.lineWidth = 6;
      ctx.setLineDash([8, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // 6. Crisp readable targeted diagnostic pills at top
  const pills = [];
  const issueId = geometry.issueId || 'great_next';
  const primaryBadge = getIssueBadgeLabel(issueId, geometry);

  if (issueId === 'great_next') {
    pills.push({ text: '✓ 居中稳准', tone: 'good' });
    if (metrics.definition != null && metrics.definition >= 84) {
      pills.push({ text: `✓ 花型 ${metrics.definition}分`, tone: 'good' });
    } else {
      pills.push({ text: `✓ 对比度 ${metrics.contrast}分`, tone: 'good' });
    }
  } else {
    pills.push({ text: primaryBadge, tone: 'warn' });
    if (
      metrics.definition != null &&
      metrics.definition >= 84 &&
      issueId !== 'collapsed_shape' &&
      issueId !== 'heavy_tail' &&
      issueId !== 'dry_stiff'
    ) {
      pills.push({ text: `✓ 花型 ${metrics.definition}分`, tone: 'good' });
    } else if (metrics.contrast >= 84 && issueId !== 'washed_out' && issueId !== 'dirty_canvas') {
      pills.push({ text: `✓ 对比度 ${metrics.contrast}分`, tone: 'good' });
    } else if (
      metrics.texture >= 84 &&
      issueId !== 'coarse_bubbles' &&
      issueId !== 'thin_blurry' &&
      issueId !== 'dry_stiff' &&
      issueId !== 'stratified'
    ) {
      pills.push({ text: `✓ 奶泡 ${metrics.texture}分`, tone: 'good' });
    } else if (metrics.centering >= 84 && !issueId.startsWith('offset_') && issueId !== 'too_small') {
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
