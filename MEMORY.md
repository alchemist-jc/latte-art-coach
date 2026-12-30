# 拉花教练 (Latte Art Coach) — Project Memory & Engineering Handoff

> **Last Updated**: 2026-12-30 (`v2.0` live at `https://alchemist-jc.github.io/latte-art-coach/`)  
> **GitHub Repo**: `alchemist-jc/latte-art-coach` (branch `main`, auto-deploys via GitHub Actions Pages)  
> **Workspace Path**: `/home/antigravity/alchemist-jc/latte-art-coach`

---

## 1. Product Goal & Hard Constraints

- **Target User**: User's father (beginner learning espresso latte art at home).
- **UX Philosophy**:
  - Zero-typing, mobile-first Chinese PWA (`390×844` primary viewport, Large Text toggle in header).
  - Photo + Video + Real Human Voice readout + Offline Voice Memo playback.
  - Ultra-clean flow: Capture/Upload → Instant Auto-Save & Analysis Report → Observe Progress & 1-Tap Share Poster.
- **China-Direct & Zero-Login Requirements**:
  - Must work smoothly in Mainland China with **no VPN**, **no mandatory login**, and **offline persistent storage** (`IndexedDB` + `navigator.storage.persist()` + Service Worker PWA).
  - All core CV analysis, natural Chinese voice coaching, and step visual guides run **100% locally in-browser** (bundled neural MP3 voice packs: 温柔女教练「晓晓」& 阳光男教练「云希」+ precached `public/guides/*.jpg`).
- **Privacy Rule**:
  - **NEVER** commit user-uploaded personal coffee photos or screenshots to the public GitHub repository (`alchemist-jc/latte-art-coach`). Keep all calibration/benchmark datasets and step reference guides strictly synthetic/AI-generated in `public/samples/` or `public/guides/`.

---

## 2. Current Live State (`v2.0`)

### What Upgraded in `v2.0` (Professional Milk-Foam Calibration + 360° Rotation-Invariant Centerline Lock)
1. **Zero-Regression Cup Rim Guarantee (`src/core/cupVision.js`, L1–1159)**:
   - `detectCupEllipse`, `canonicalToImage`, and `rectifyCupSurface` kept **100% untouched** (`Cup Rim Min IoU = 1.0000` vs `v1.7/v1.8` across all 77 baseline calibration/validation/card images).
2. **True 360° Rotation-Invariant Pattern Centerline & Polarity (`src/core/cupVision.js`)**:
   - **Root-Caused & Eliminated Off-Axis Symmetry Collapse**: Removed the camera-vertical `uprightPref = 0.038 * cos²(deg)` bias, fixed-pivot centroid lock, camera-angle polarity heuristic (`Math.abs(bestSpineDeg) > 58`), and false camera-angle `'tilted'` trigger (`Math.abs(sf.tiltDeg) >= 13`).
   - Replaced with a continuous 3-tap smoothed contrast field (`patSmooth`, with coarse `4×4` local background normalization on ultra-pale cups), bilinear mirror sampling, lateral offset search `shift ∈ [-9..+9]`, explicit 90°-orthogonal companion candidate, and two-pass **100% rotation-invariant $D_1$ bilateral structure disambiguation** (per-column V-cleft/tip polarity with narrow-end tail guard + along-vs-across stripe oscillation ratio strictly within `0.055` of max mirror symmetry).
   - Passed the exact projected `axisAlignedX` into `extractSpineAlignedFeatures`, upgraded `alignedLum`/`alignedRawLum`/`alignedSat` to bilinear sampling with symmetric 3-neighbor despeckle, and projected `geometry.spineLine` as the exact cup-ellipse chord (`r = 0.93`) through `(axisX, axisY)`.
   - **Result**: Full **360° Rotation Stress Test (120 frames, every 15° across 5 cups)** jumped from `110/120 AxisOK, 99/120 PatAcc` to **`120/120 AxisOK` (max error `1°–2°`), `120/120 PatAcc`, `Sym std = ±0.0..±0.8`**; unseen angled/sideways/upside-down cups (`90°`, `-45°`, `+43°`, `155°` upside-down) lock cleanly with **`MAE = 2.8°–3.8°`** and `sym = 96`.
3. **5-State Professional Barista Milk-Foam Calibration (`src/core/cupVision.js`, `src/core/coach.js`, `src/core/analyzer.js`)**:
   - Calibrated against 5 professional barista milk-foam diagnosis archetypes (**过于干硬 `dry_stiff`**, **有分层前淡后白 `stratified`**, **有粗糙大气泡 `coarse_bubbles`**, **刚好细腻如丝 `silky`**, **太薄发虚 `thin_blurry`**) and cross-validated against Gemini expert barista grading on 28 generated cups (12 Calibration + 8 Dev Audit + 8 strictly 100% unseen Blind Validation):
     - **`dry_stiff` (`dryClumpScore`)**: Detects bulky matte-white clumpy mounds (`3D meringue roughness` OR oversized scalloped non-circular scoop), preventing dry clumps from scoring `82` (`great_next`) and accurately scoring them `43–53` (`dry_stiff`).
     - **`stratified` (`stratifiedScore`)**: Detects **前淡后白** foam separation across 3 physical pathways (dense bright white core + watery translucent outer halo/radial brightness drop, choppy stratified wrap, and pale washed early-milk crema + stark bright late core — with wide `cremaSatMedian >= 0.54` safety margin on silky cups).
     - **`coarse_bubbles` (`detectMacroBubblesAndRoughness`)**: Upgraded open-crema Type A/B detection to `0.88 innerR` with trimmed upper-6 outer-ring statistics for densely clustered frothy crema + strict 2-ring enclosed Type C craters (`rad ∈ [3.5, 5.5, 7.5]`) + foam-boundary fragmentation penalty on `definitionScore`, keeping `0` false bubbles on silky cups.
     - **`silky` & `thin_blurry` calibration**: Protected cleanly separated multi-tier silky tulips from false `collapsedTopFlame` and false inter-petal `hasDripDot` triggers (`detectDraggedTailCorridor` resets `gapRows` on any non-bead white petal row); penalized low-contrast blurry watery foam (`wateryTexPen`/`wateryDefPen`) without quadruple-collapsing readable thin pours.
4. **Frontend Coaching, Camera Fallback & PWA (`v2.0`)**:
   - Added `dry_stiff` (`奶泡过于干硬`) and `stratified` (`奶泡分层前淡后白`) to `ISSUE_SPECS` in `src/core/coach.js` (mapped to existing bundled Xiaoxiao/Yunxi MP3 clips — zero 404s) and enriched `coarse_bubbles`/`thin_blurry` barista action cues.
   - Updated `renderAnnotatedOverlay` (`src/core/analyzer.js`) pill guards to prevent contradictory positive foam/pattern pills on `dry_stiff`/`stratified`.
   - Wired `onFallbackDemo` in `src/views/captureView.js` so the camera fallback demo button runs the built-in tulip sample cleanly.
   - Bumped `src/views/settingsView.js` footer to `拉花教练 · v2.0` and `public/sw.js` `CACHE_NAME` to `latte-coach-v10`.

### What Upgraded in `v1.9` (Voice & Visual Coach Redesign)
1. **Strict Event-Driven Audio Sync (`src/core/voice.js`)**:
   - **Fixed Premature Cutoff Bug**: Old hardcoded step timers (`2–3s` per step, `3s` prep) routinely cut off `4.9–7.1s` Xiaoxiao/Yunxi MP3 clips mid-sentence.
   - Added `voiceCoach.playGuidedClip(clipId, { rate, persona, fallbackText, estimatedSec, onStart, onDuration, onProgress, onEnd })`, plus real `pause()` / `resume()`, cancellation-safe `stop()`, and `unlockAudio()` race guard (`el.src === SILENT_WAV && !this.speaking`).
   - Resolves strictly on `audio.onended` (never truncates speech), streams real playback progress cleanly to the DOM without re-rendering images, and includes a token-safe, pause-aware fallback clock when browser `speechSynthesis` is used.
2. **Dual-Mode Dad-Friendly Voice Coach (`src/views/voiceCoachView.js`, `src/styles/main.css`)**:
   - **`📖 分步慢学` (Default)**: Plays the complete Xiaoxiao/Yunxi voice clip at `1.0x` until `onended`, then **auto-pauses on that step** (`✓ 本步讲完 · 对照好杯面点「下一步」`) with a big primary CTA (`下一步 →`), sub-controls (`← 上一步` / `↻ 重听本步` / `下一步 →`), and clickable step thumbnail timeline cards so Dad can compare visually for as long as he wants.
   - **`⏱️ 实战跟倒` (Hands-Free Live Pour)**: Skips the 8s prep essay in favor of crisp `3-2-1` chimes (`850ms` each), plays native Xiaoxiao/Yunxi MP3 clips at pitch-preserved `1.18x` (`clamp(speechRate * 1.18, 1.08, 1.32)`), strictly awaits `audio.onended`, then runs a pause-aware post-speech practice buffer (`holdSecLive`: `0.9–1.3s`) before advancing — total ~18–24s with zero mid-sentence cutoffs.
3. **15 Photorealistic Step Reference Cup Photos + Posture Overlay (`public/guides/`, `src/core/constants.js`)**:
   - Generated & audited 15 cohesive, pixel-locked `640×640` top-down latte cup progression photos (`solid-0..2`, `heart-0..3`, `tulip-0..3`, `rosetta-0..3`; ~1.05 MB total; identical white ceramic cup without saucer, handle at 3 o'clock, wooden café table).
   - Replaced the old 224px circular dial with a mobile-first 1:1 Hero Reference Photo card featuring clean HTML/SVG overlays: top posture pills (`杯倾 45°`, `抬高 4cm · 细流绕圈`), compact bottom-right side-view SVG posture diagram, `👀 对照要点` checklist strip, and tap-to-zoom Fullscreen Modal (`#guide-zoom-modal`, auto-pauses active playback on tap).

### What Upgraded in `v1.8` (Over `v1.7` `fd8dfc7`)
1. **Zero-Regression Cup Rim & Centerline Protection (`src/core/cupVision.js`, L1–1159)**:
   - `detectCupEllipse`, `canonicalToImage`, and `rectifyCupSurface` kept **100% untouched** (`Cup Rim Min IoU = 1.0000`).
2. **Spine-Aligned Multi-Feature Pattern Recognition Engine (`extractSpineAlignedFeatures` + `classifyPatternV2`)**:
   - Bilateral off-spine vertical luminance profiles with prominent peak/valley counting, FWHM width, vertical stripe gradient energy, top symmetric V-cleft depth, top-bud width ratio, tip taper ratio, and circularity/solidity.
3. **WLAC / SCA-Inspired 5-Dimension Barista Scoring (`evaluateBaristaScoring`) & Report/Progress UI**:
   - Featured `花型完整` (`metrics.definition`) bar, optical macro-bubble rings on `#report-cup-canvas`, narrow spine-corridor dragged tail + drip-dot detector, crema canvas cleanliness, live pattern-aware re-scoring on `改图案`, `花型` trend tab in Progress, and hidden 5-tap version debug panel.

---

## 3. Verified `v2.0` Benchmarks (Gemini Expert vs Local App CV + Zero-Regression Gates)

| Benchmark Suite | Metric | `v1.9` Baseline | `v2.0` Release | Delta |
| :--- | :--- | :---: | :---: | :---: |
| **Professional Foam Reference Cards (5 cups)** | Pattern Top-1 Acc | 100% (5/5) | **100% (5/5)** | Held |
| | Score Spearman ρ vs Gemini | -0.600 | **+0.700** | **+1.300** |
| | Score MAE vs Gemini | 15.20 pts | **7.20 pts** | **-8.00 pts** |
| | In Gemini Target Range / Diag Hit | 2/5 / 1/5 | **4/5 (80%) / 4/5 (80%)** | **+3 diag hits** |
| | Centerline Axis Error | — | **MAE 3.6° (Max 9.5°)** | Locked |
| **`v2.0` Calibration (12 cups)** | Pattern Top-1 Acc | 66.7% (8/12) | **83.3% (10/12)** | **+16.6%** |
| | Score Spearman ρ vs Gemini | 0.729 | **0.912** | **+0.183** |
| | Score MAE vs Gemini | 7.58 pts | **4.08 pts** | **-3.50 pts** |
| | In Gemini Range / Diag Hit | 8/12 / 9/12 | **11/12 (91.7%) / 12/12 (100%)** | **100% diag** |
| **`v2.0` Dev Audit (8 cups)** | Pattern / Diag Hit / Spearman ρ | 8/8 / 6/8 / 0.867 | **8/8 (100%) / 8/8 (100%) / 0.994** | **+0.127 ρ** |
| | Centerline Axis Error | MAE 7.2° (Max 12°) | **MAE 3.8° (Max 7.5°)** | **-3.4° MAE** |
| **`v2.0` 100% Unseen Blind Val (8 fresh cups)** | Score Spearman ρ vs Gemini | — | **0.946** | Strong gen. |
| | Score MAE vs Gemini | — | **7.25 pts** | Within ~7 pts |
| | In Gemini Range / Diag Hit | — | **5/8 (62.5%) / 6/8 (75.0%)** | Unseen blind |
| | Non-Bubbly Angled Axis Error (6 cups) | — | **MAE 2.8° (Max 5.0°)** | 60°/155°/-45° |
| **Full 360° Rotation Stress Test (120 frames, every 15°)** | Axis Lock (`Err <= 10°`) | 110/120 (91.7%) | **120/120 (100.0%, Max `1°–2°`)** | **+10/120** |
| | Pattern Consistency | 99/120 (82.5%) | **120/120 (100.0%)** | **+21/120** |
| **`v1.8` Held-Out Validation (20 cups)** | Pattern / Diag Hit / Spearman ρ | — | **17/20 (85%) / 16/20 (80%) / 0.863** | Preserved |
| **48 Pitch/Roll Warps (`0..45°` × `-30..90°`)** | Pattern Consistency | 48/48 | **48/48 (100.0%)** | Zero regression |
| **Cup Rim Zero-Regression Gate (77 cups)** | Ellipse Min IoU vs `v1.7/v1.8` | 1.0000 | **1.0000** | Zero regression |

---

## 4. Key Codebase Map
- `src/core/cupVision.js`: Pure typed-array CV engine (zero DOM deps — runs identically in Browser PWA and Node harness).
  - L1–1065: `detectCupEllipse` (STABLE — preserve!).
  - L1067–1159: `canonicalToImage` & `rectifyCupSurface` (STABLE — preserve!).
  - L1161–1905: 1D peak/valley helpers, `detectMacroBubblesAndRoughness` (Type A/B clustered crema + Type C in-foam craters), `detectDraggedTailCorridor` (contiguous dark-crema gap drip-dot + sustained corridor tail), `measureEdgeSharpnessAndCanvas`.
  - L1907–2660: `extractSpineAlignedFeatures` (projected `axisAlignedX`) & `classifyPatternV2` (extreme 3D meringue solid guard).
  - L2662–2920: Exported `evaluateBaristaScoring` (5-dim WLAC/SCA rubric + 5 professional milk-foam states: `dry_stiff`, `stratified`, `coarse_bubbles`, `thin_blurry`, `silky`).
  - L2922–4010: `analyzeImagePixels` (illumination leveling, `4×4` pale-cup local bg, 3-tap `patSmooth`, full 180° + lateral-shift continuous bilateral spine search, per-column rotation-invariant $D_1$ polarity, `dryClumpScore`, `stratifiedScore`).
- `src/core/voice.js`: Offline Xiaoxiao/Yunxi MP3 playback engine (`playClips`, event-driven `playGuidedClip` with `onended` sync, real `pause()`/`resume()`, cancellation-safe `stop()`, token-safe fallback clock).
- `src/core/constants.js`: `PATTERNS` with exact measured `audioSec`, `holdSecLive`, `guideImg`, `cupAngle`, `pitcherPos`, `lookFor` for all 15 steps; `SAMPLE_GALLERY`.
- `src/views/voiceCoachView.js`: Dual-mode Voice & Visual Coach (`learn` / `live`), hero reference cup card + corner posture pills + mini SVG diagram + tap-to-zoom modal (`#guide-zoom-modal`) + clickable thumbnail timeline.
- `src/views/captureView.js`: Clean consumer capture home + action sheet + live camera modal (`onFallbackDemo` wired to `./samples/three-tulip.jpg`).
- `public/guides/`: 15 cohesive `640×640` step progression reference JPEGs (`solid-0..2`, `heart-0..3`, `tulip-0..3`, `rosetta-0..3`).
- `src/core/analyzer.js`: Full-aspect canvas draw, smart square crop + `macroBubblePoints` remap, `reanalyzeForPattern`, `renderAnnotatedOverlay` (`dry_stiff`/`stratified` pill guards), video analyzer, `reanalyzeWithCustomCup`.
- `src/core/coach.js`: Verdict tiers (`>= 88` / `78–87` / `66–77` / `< 66`), `ISSUE_SPECS` (incl. `dry_stiff`, `stratified`, `dirty_canvas`, `collapsed_shape`, zero-404 bundled MP3 clip mappings), `getIssueBadgeLabel`, coaching text & bundled MP3 audio queue builder.
- `src/components/reportView.js`: 5-bar report UI (`花型完整` featured), interactive two-finger pinch cup calibration, live `改图案` re-scoring, voice memo playback, share modal trigger.
- `src/views/progressView.js`, `src/views/settingsView.js` (`v2.0`), `src/components/shareModal.js`, `public/sw.js` (`latte-coach-v10`).

---

## 5. Future Iteration Ideas (Optional `v2.1+`)
- Dedicated neural TTS MP3 clips for `fix_dry_stiff.mp3`, `fix_stratified.mp3`, `fix_dirty_canvas.mp3`, and `fix_collapsed_shape.mp3` (currently mapped to bundled `fix_coarse_bubbles.mp3`, `fix_thin_blurry.mp3`, `fix_washed_out.mp3`, `fix_tilted.mp3` with zero 404s).
- If additional real-world failed or edge-case coffee photos (e.g., light-roast oat milk, swan/slowsetta, rim-touching drip dots) are provided, benchmark them against the locked `Cup Rim Min IoU = 1.0000` and `120/120` 360° rotation gates before tuning.


