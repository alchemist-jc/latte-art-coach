# 拉花教练 (Latte Art Coach) — Project Memory & Engineering Handoff

> **Last Updated**: 2026-12-31 (`v2.3` live at `https://alchemist-jc.github.io/latte-art-coach/`)  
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

## 2. Current Live State (`v2.3`)

### What Upgraded in `v2.3` (Open-Crema Circular-Bowl Small Bubble Detection & Texture Calibration)
Triggered by a real-world photo with 10+ clearly visible 1.5–3mm small bubbles across the crema where other sub-scores were accurate (`64 / 47 / 57 / 62`) but `奶泡细腻` inflated to **`89–90` (green)** because `foamPitPct` only scanned white foam cores and `macroBubbles` required `rad >= 2.5` + `strength >= 108`:
1. **Circular-Bowl Small/Medium Crema Bubble Detector (`detectMacroBubblesAndRoughness` Step 3c in `src/core/cupVision.js`)**:
   - Scans open crema strictly outside dilated `softFoam + 4px` for local dark `3×3` bowl cores enclosed by a **smooth uniform crema outer ring** (`r = 3.2, 4.5`, `std <= 11.5`, `max - min <= 30` — cleanly rejecting dark espresso tiger-stripe streaks!) where **all 8/8 compass directions** are brighter than the `3×3` bowl interior.
   - Promotes high-contrast circular craters (`std <= 9.5`, `m3Drop >= 40`, `cDrop >= 48`) into `macroBubbles` so they are circled directly on the photo overlay, and tracks non-overlapping `cremaSmallBubbleCount` / `cremaTightBubbleCount` (noise floor `tight <= 2`, `small <= 4` holds for **32/32** clean `84+` benchmark cups).
2. **`textureScore` Calibration, `silky_gloss` Gate & Small-Bubble Coaching Tip (`src/core/cupVision.js`, `src/core/coach.js`)**:
   - Added `smallBubPen` (`0..28` pts above the clean noise floor) into `textureScore` and gated `silky_gloss` positive merit behind `distinctTight <= 2 && distinctSmall <= 4`. On the user's bubbly cup, `奶泡细腻` drops from **`90 → 60`** (`9` small bubbles + `2` prominent craters detected & circled) while leaving all other sub-scores (`64 / 47 / 62 / 63`) completely intact!
   - Updated secondary bubble coaching tip in `coach.js` to explicitly call out scattered fine crema bubbles (`totalCremaSmallCount >= 6`), bumped footer to `拉花教练 · v2.3` (`src/views/settingsView.js`) and SW cache to `latte-coach-v13` (`public/sw.js`).

### What Upgraded in `v2.2` (5 Real-World Scoring Blind-Spot Calibrations)
- Added upper-bound split-cleft constraint (`topCleftDepth > 0.265`) & `心形顶部裂口偏深` advice, boundary-adjacent `8/8` dark crater bubble detection, open-crema `relSwirlRatio` milky-streak detection outside `softFoam`, `gradScale >= 66` edge sharpness floor & `razor_edge` contrast floor (`>= 60`), and small-heart proportion taper (`fillRatio < 0.20`).

### What Upgraded in `v2.1`, `v2.0`, `v1.9` & `v1.8`
- **`v2.1`**: Dual-track `Base Execution (defect-free max 79) + 5 Positive Merits × Defect Gate`, 4-tier verdict (`90+` 咖啡馆水准 / `80–89` 业余高手 / `70–79` 稳步合格 / `< 70` 找准手感), `#positive-merits-card` UI.
- **`v2.0`**: 100% untouched cup rim (`L1–1159`, `Min IoU = 1.0000`), true 360° rotation-invariant pattern centerline & per-column $D_1$ polarity (`120/120` AxisOK), 5-state professional milk-foam calibration.
- **`v1.9`**: Strict event-driven `audio.onended` voice sync, dual-mode Voice Coach (`📖 分步慢学` / `⏱️ 实战跟倒`), 15 step progression guides (`public/guides/`).
- **`v1.8`**: `花型完整` (`metrics.definition`), `classifyPatternV2`, optical macro-bubble rings, dragged tail + drip-dot detector, live `改图案` re-scoring.

---

## 3. Verified `v2.3` Benchmarks (Gemini Expert vs Local App CV + Zero-Regression Gates)

| Benchmark Suite | Metric | `v2.1` | `v2.2` | `v2.3` (+Small Crema Bubbles) |
| :--- | :--- | :---: | :---: | :---: |
| **Professional Foam Ref Cards (5 cups)** | Score MAE vs Gemini / In Range / Diag | 5.60 / 4/5 / 4/5 | 6.00 / 4/5 / 4/5 | **6.40 / 4/5 / 4/5 (80%)** |
| **`v2.0` Calibration (12 cups)** | Score MAE vs Gemini / Diag Hit | 3.75 / 12/12 | 4.33 / 12/12 | **4.17 pts / 12/12 (100%)** |
| **`v2.0` Dev Audit (8 cups)** | Score MAE vs Gemini / ρ / Diag | 6.63 / 0.994 / 8/8 | 6.38 / 0.994 / 8/8 | **6.38 pts / 0.994 / 8/8** |
| **`v2.0` 100% Unseen Blind Val (8 cups)** | Score MAE vs Gemini / In Range | 6.88 / 5/8 | 6.25 / 6/8 | **5.88 pts / 6/8 (75%)** |
| **`v1.8` Calibration (32 cups)** | Spearman ρ / MAE / Issue Hit | 0.911 / 5.63 / 93.8% | 0.927 / 5.47 / 93.8% | **0.918 / 5.47 / 93.8%** |
| **`v1.8` Held-Out Validation (20 cups)** | MAE / In Range / Issue Hit | 5.90 / 60% / 80% | 6.05 / 60% / 80% | **5.85 pts / 65% / 85%** |
| **Full 360° Rotation (120 frames)** | AxisOK / PatAcc | 120/120 / 120/120 | 120/120 / 120/120 | **120/120 / 120/120** |
| **48 Pitch/Roll Warps** | Pattern Consistency | 48/48 | 48/48 | **48/48 (100%)** |
| **Cup Rim Zero-Regression Gate (77 cups)** | Ellipse Min IoU vs `v1.7` | 1.0000 | 1.0000 | **1.0000 (Zero regression)** |

---

## 4. Key Codebase Map
- `src/core/cupVision.js`: Pure typed-array CV engine (zero DOM deps — runs identically in Browser PWA and Node harness).
  - L1–1159: `detectCupEllipse`, `canonicalToImage`, `rectifyCupSurface` (STABLE — preserve!).
  - L1161–2120: 1D peak/valley helpers, `detectMacroBubblesAndRoughness` (Type A/B/C + Step 3c circular-bowl small crema bubbles), `detectDraggedTailCorridor`, `measureEdgeSharpnessAndCanvas` (`gradScale >= 66` + open-crema `relSwirlRatio`).
  - L2122–2870: `extractSpineAlignedFeatures` & `classifyPatternV2`.
  - L2872–3315: Exported `evaluateBaristaScoring` (dual-track `baseScore` + 5 `positiveMerits` + `smallBubPen` + `defectGate` + torn-heart / 14-issue tree).
  - L3317–4435: `analyzeImagePixels` (illumination leveling, `4×4` pale-cup bg, 360° bilateral spine search, per-column $D_1$ polarity, `dryClumpScore`, `stratifiedScore`).
- `src/core/coach.js`: 4-tier verdict, `ISSUE_SPECS`, split-heart / scattered-small-bubble / missing-merit advice, zero-404 bundled MP3 clip queue.
- `src/components/reportView.js`: 5-bar report UI + `#positive-merits-card` (`基础执行 + 正向工艺` + merit pills), interactive two-finger pinch cup calibration, live `改图案` re-scoring, voice memo playback.
- `src/core/analyzer.js`, `src/core/voice.js`, `src/core/constants.js`, `src/views/voiceCoachView.js`, `src/views/captureView.js`, `src/views/progressView.js`, `src/views/settingsView.js` (`v2.3`), `public/sw.js` (`latte-coach-v13`).

---

## 5. Future Iteration Ideas (Optional `v2.1+`)
- Dedicated neural TTS MP3 clips for `fix_dry_stiff.mp3`, `fix_stratified.mp3`, `fix_dirty_canvas.mp3`, and `fix_collapsed_shape.mp3` (currently mapped to bundled `fix_coarse_bubbles.mp3`, `fix_thin_blurry.mp3`, `fix_washed_out.mp3`, `fix_tilted.mp3` with zero 404s).
- If additional real-world failed or edge-case coffee photos (e.g., light-roast oat milk, swan/slowsetta, rim-touching drip dots) are provided, benchmark them against the locked `Cup Rim Min IoU = 1.0000` and `120/120` 360° rotation gates before tuning.


