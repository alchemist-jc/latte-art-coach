# 拉花教练 (Latte Art Coach) — Project Memory & Engineering Handoff

> **Last Updated**: 2026-12-31 (`v2.2` live at `https://alchemist-jc.github.io/latte-art-coach/`)  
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

## 2. Current Live State (`v2.2`)

### What Upgraded in `v2.2` (5 Real-World Scoring Blind-Spot Calibrations)
Triggered by a real-world beginner heart photo that was over-scored at `79` (`great_next`) despite a deeply torn top cleft, an isolated crater bubble right beneath the heart tip, pale milky crema swirls, low contrast, and small proportion:
1. **Heart Split-Cleft / Torn-Top Constraint (`src/core/cupVision.js`, `src/core/coach.js`)**:
   - Healthy classic/winged hearts across all 85 benchmarks have `topCleftDepth ∈ [0.13, 0.25]`. Added upper-bound split-cleft penalties (`topCleftDepth > 0.265` on `anatomyPenalty`, `tornHeartSymPen`, `severeDefectPen`, and `hasTornHeart` `defectGate = 0.15`), converted heart `meritCraft`'s `cleftTerm` from unbounded one-sided to bell-shaped, and added tailored `心形顶部裂口偏深` badge & coaching advice in `coach.js`.
2. **Boundary-Adjacent & Indoor-Lighting Isolated Burst Crater Detection (`detectMacroBubblesAndRoughness`)**:
   - Allowed compact Type B dark circular craters (`rad <= 4.0`, `patIn === 0`) sitting adjacent to foam boundaries (`outPat <= 2`) when all `>= 6` open-crema ring directions are brighter (`openDirDark === openDirCnt`, excluding inter-petal crevices), plus calibrated `8/8` solid dark pit strength for indoor-lit espresso (`drop >= 34`, `darkFrac >= 0.70`), catching isolated craters near heart tips with zero false hits on clean silky cups.
3. **Open-Crema Relative Milky Swirl Streak Detection (`measureEdgeSharpnessAndCanvas`)**:
   - Added `relSwirlRatio` strictly outside dilated `foamMask || softFoam` (so lacy rosetta leaves and tulip wraps never false-trigger), measuring beige/milky crema streaks (`rawLum > bgMedL + 9 && sat < bgP75S - 0.12 && sat < 0.43`) in diluted crema bases (`cremaSatMedian < 0.56`).
4. **Low-Contrast Edge Sharpness Normalization & `razor_edge` Contrast Floor**:
   - Raised `gradScale` floor in `measureEdgeSharpnessAndCanvas` from `45 → 66` (identical for every `85+` benchmark cup whose `effectiveContrastGap >= 66.8`, while preventing low-contrast `45–60` pours from saturating `edgeSharpness` to `1.0`) and required `effectiveContrastGap >= 60` for the `razor_edge` positive merit.
5. **Heart Fill Proportion Taper & Single-Bubble Secondary Tip**:
   - Added gentle proportion taper for small hearts (`fillRatio < 0.20`), surfaced secondary coaching tips starting at `macroBubbleCount >= 1`, and bumped footer to `拉花教练 · v2.2` (`src/views/settingsView.js`) and SW cache to `latte-coach-v12` (`public/sw.js`).

### What Upgraded in `v2.1` (Dual-Track Positive Barista Merit Scoring + 4-Tier Rating Rubric)
1. **Replaced Pure-Deduction Ceiling with Dual-Track `Base Craft + Positive Merits − Defects` (`src/core/cupVision.js`)**:
   - Piecewise base curve preserves `< 66` defect scores verbatim and caps defect-free base at **`79`（稳步合格）**; 80+ (`业余高手`) and 90+ (`咖啡馆水准`) must be earned via 5 observable positive merits (`silky_gloss`, `razor_edge`, `rich_canvas`, `golden_frame`, `pattern_craft`, up to `+18` pts; Level-1 `solid` Monk's Head caps total at `87`) gated by `defectGate`.
2. **4-Tier Verdict Rubric & Transparent Positive Merit UI (`src/core/coach.js`, `src/components/reportView.js`, `src/styles/main.css`, `src/core/analyzer.js`)**:
   - `#positive-merits-card` (`基础执行 XX 分 + 正向工艺 +Y.Y 分` + emerald merit pills), synced dynamically on `改图案`.

### What Upgraded in `v2.0`, `v1.9` & `v1.8`
- **`v2.0`**: 100% untouched cup rim (`L1–1159`, `Min IoU = 1.0000`), true 360° rotation-invariant pattern centerline & per-column $D_1$ polarity (`120/120` AxisOK), 5-state professional milk-foam calibration (`dry_stiff`, `stratified`, `coarse_bubbles`, `silky`, `thin_blurry`).
- **`v1.9`**: Strict event-driven `audio.onended` voice sync (`src/core/voice.js`), dual-mode Voice Coach (`📖 分步慢学` / `⏱️ 实战跟倒`), 15 photorealistic `640×640` step progression guides (`public/guides/`), fullscreen zoom modal.
- **`v1.8`**: 5th featured dimension `花型完整` (`metrics.definition`), spine-aligned bilateral peak/valley classifier (`extractSpineAlignedFeatures` + `classifyPatternV2`), optical macro-bubble rings, dragged tail + drip-dot detector, live `改图案` re-scoring, hidden 5-tap version debug panel.

---

## 3. Verified `v2.2` Benchmarks (Gemini Expert vs Local App CV + Zero-Regression Gates)

| Benchmark Suite | Metric | `v2.0` (Deduction) | `v2.1` (+Positive Merits) | `v2.2` (5 Blind-Spot Fixes) |
| :--- | :--- | :---: | :---: | :---: |
| **Professional Foam Ref Cards (5 cups)** | Score MAE vs Gemini / In Range | 7.20 / 4/5 | 5.60 / 4/5 | **6.00 / 4/5 (80%)** |
| **`v2.0` Calibration (12 cups)** | Score MAE vs Gemini / Diag Hit | 4.08 / 12/12 | 3.75 / 12/12 | **4.33 / 12/12 (100%)** |
| **`v2.0` Dev Audit (8 cups)** | Score MAE vs Gemini / ρ | 8.38 / 0.994 | 6.63 / 0.994 | **6.38 pts / 0.994** |
| | Pattern / Diag / Axis MAE | 8/8 / 8/8 / 3.8° | 8/8 / 8/8 / 3.8° | **8/8 / 8/8 / 3.8°** |
| **`v2.0` 100% Unseen Blind Val (8 cups)** | Score MAE vs Gemini / In Range | 7.25 / 5/8 | 6.88 / 5/8 | **6.25 pts / 6/8 (75%)** |
| **`v1.8` Calibration (32 cups)** | Spearman ρ / MAE / In Range | 0.873 / 6.00 / — | 0.911 / 5.63 / 65.6% | **0.927 / 5.47 / 71.9%** |
| | Primary Issue Hit | 90.6% | 93.8% | **93.8% (30/32)** |
| **`v1.8` Held-Out Validation (20 cups)** | Spearman ρ / MAE / In Range | 0.863 / 7.35 / 55% | 0.921 / 5.90 / 60% | **0.921 / 6.05 / 60%** |
| **Full 360° Rotation (120 frames)** | AxisOK / PatAcc | 120/120 / 120/120 | 120/120 / 120/120 | **120/120 / 120/120** |
| **48 Pitch/Roll Warps** | Pattern Consistency | 48/48 | 48/48 | **48/48 (100%)** |
| **Cup Rim Zero-Regression Gate (77 cups)** | Ellipse Min IoU vs `v1.7` | 1.0000 | 1.0000 | **1.0000 (Zero regression)** |

---

## 4. Key Codebase Map
- `src/core/cupVision.js`: Pure typed-array CV engine (zero DOM deps — runs identically in Browser PWA and Node harness).
  - L1–1159: `detectCupEllipse`, `canonicalToImage`, `rectifyCupSurface` (STABLE — preserve!).
  - L1161–1985: 1D peak/valley helpers, `detectMacroBubblesAndRoughness` (Type A/B/C + boundary-adjacent solid dark craters), `detectDraggedTailCorridor`, `measureEdgeSharpnessAndCanvas` (`gradScale >= 66` + open-crema `relSwirlRatio`).
  - L1987–2730: `extractSpineAlignedFeatures` & `classifyPatternV2`.
  - L2732–3160: Exported `evaluateBaristaScoring` (dual-track `baseScore` + 5 `positiveMerits` + `defectGate` + torn-heart / 14-issue tree).
  - L3162–4284: `analyzeImagePixels` (illumination leveling, `4×4` pale-cup bg, 360° bilateral spine search, per-column $D_1$ polarity, `dryClumpScore`, `stratifiedScore`).
- `src/core/coach.js`: 4-tier verdict (`90+` 咖啡馆水准 / `80–89` 业余高手 / `70–79` 稳步合格 / `< 70` 找准手感), `ISSUE_SPECS`, split-heart / single-bubble / missing-merit advice, zero-404 bundled MP3 clip queue.
- `src/components/reportView.js`: 5-bar report UI + `#positive-merits-card` (`基础执行 + 正向工艺` + merit pills), interactive two-finger pinch cup calibration, live `改图案` re-scoring, voice memo playback.
- `src/core/analyzer.js`, `src/core/voice.js`, `src/core/constants.js`, `src/views/voiceCoachView.js`, `src/views/captureView.js`, `src/views/progressView.js`, `src/views/settingsView.js` (`v2.2`), `public/sw.js` (`latte-coach-v12`).

---

## 5. Future Iteration Ideas (Optional `v2.1+`)
- Dedicated neural TTS MP3 clips for `fix_dry_stiff.mp3`, `fix_stratified.mp3`, `fix_dirty_canvas.mp3`, and `fix_collapsed_shape.mp3` (currently mapped to bundled `fix_coarse_bubbles.mp3`, `fix_thin_blurry.mp3`, `fix_washed_out.mp3`, `fix_tilted.mp3` with zero 404s).
- If additional real-world failed or edge-case coffee photos (e.g., light-roast oat milk, swan/slowsetta, rim-touching drip dots) are provided, benchmark them against the locked `Cup Rim Min IoU = 1.0000` and `120/120` 360° rotation gates before tuning.


