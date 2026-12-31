# 拉花教练 (Latte Art Coach) — Project Memory & Engineering Handoff

> **Last Updated**: 2026-12-31 (`v2.1` live at `https://alchemist-jc.github.io/latte-art-coach/`)  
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

## 2. Current Live State (`v2.1`)

### What Upgraded in `v2.1` (Dual-Track Positive Barista Merit Scoring + 4-Tier Rating Rubric)
1. **Replaced Pure-Deduction Ceiling with Dual-Track `Base Craft + Positive Merits − Defects` (`src/core/cupVision.js`)**:
   - **Problem Solved**: Deduction-only rubrics starting at 95–96 let mediocre/no-major-defect pours (e.g., plain round Monk's Head white dot `96`, smudged amateur rosetta `88`, offset beginner heart `82`) overlap with true café-grade 4-layer tulips & 9-leaf rosettas.
   - **Piecewise Base Execution Curve**: Preserves calibrated defect scores (`<= 66`) verbatim while mapping defect-free execution (`66..96`) smoothly onto a **defect-free base ceiling of `79`（无明显硬伤 · 稳步合格）**.
   - **5 Observable Positive Barista Merit Indicators (`positiveMerits`, up to `+18` pts)** — 80+ and 90+ must now be actively **earned**:
     1. `silky_gloss` (**丝滑镜面奶泡**, `0..3.5` pts): `macroBubbleCount === 0`, low roughness, minimal halo, zero dry/stratified defects.
     2. `razor_edge` (**轮廓边缘锐利**, `0..3.5` pts): crisp foam-crema gradient (`edgeSharpness >= 0.52`), minimal halo, clean tail.
     3. `rich_canvas` (**高反差焦糖底**, `0..3.0` pts): deep saturated espresso crema (`cremaSatMedian >= 0.47`), high contrast gap, spotless canvas.
     4. `golden_frame` (**黄金居中对称**, `0..3.5` pts): optimal fill proportion (`0.175..0.52`), centered (`radialOffset <= 0.145`), strong symmetry (`>= 84`).
     5. `pattern_craft` (**高阶花型工艺**, `0..4.5` pts): pattern-aware craftsmanship (3–4+ separated tulip tiers, dense alternating rosetta ribs, full symmetric cleft+tip heart; Level-1 `solid` Monk's Head caps craft at `+1.4` and total score at **`87`**, cleanly distinguishing foundation white circles from 90+ multi-layer café pours).
   - **Defect Gate**: Active foam/tail/offset defects smoothly gate positive bonus (`0.0` severe, `0.22` moderate foam, `0.32` heavy tail, `0.62` offset/symmetry), stopping stratified/washed/offset cups from inflating above 80.
2. **4-Tier Verdict Rubric & Transparent Positive Merit UI (`src/core/coach.js`, `src/components/reportView.js`, `src/styles/main.css`, `src/core/analyzer.js`)**:
   - Aligned verdict bands to **`90+` 咖啡馆水准 / `80–89` 业余高手 / `70–79` 稳步合格 / `< 70` 找准手感**.
   - Added **「✨ 正向工艺加分」** card (`#positive-merits-card`) showing `基础执行 XX 分 + 正向工艺 +Y.Y 分` and emerald merit pills (`✦ 丝滑镜面奶泡 +3.5`, etc.), dynamically updating on `改图案` via `reanalyzeForPattern`.
   - Enhanced defect-free `< 90` coaching advice to pinpoint the exact missing positive merit to unlock `90+`.
   - Bumped `src/views/settingsView.js` footer to `拉花教练 · v2.1` and `public/sw.js` `CACHE_NAME` to `latte-coach-v11`.

### What Upgraded in `v2.0` (Professional Milk-Foam Calibration + 360° Rotation-Invariant Centerline Lock)
1. **Zero-Regression Cup Rim Guarantee (`src/core/cupVision.js`, L1–1159)**:
   - `detectCupEllipse`, `canonicalToImage`, and `rectifyCupSurface` kept **100% untouched** (`Cup Rim Min IoU = 1.0000` vs `v1.7/v1.8` across all 77 baseline images).
2. **True 360° Rotation-Invariant Pattern Centerline & Polarity (`src/core/cupVision.js`)**:
   - Eliminated camera-vertical `uprightPref`, fixed-pivot centroid lock, and camera-angle polarity/tilted heuristics; replaced with 3-tap `patSmooth`, bilinear mirror search with lateral shift, 90°-orthogonal companion, and per-column $D_1$ polarity with narrow-tail guard (`120/120` 360° AxisOK, max error `1°–2°`).
3. **5-State Professional Barista Milk-Foam Calibration**:
   - Calibrated `dry_stiff` (`dryClumpScore`), `stratified` (`stratifiedScore`), `coarse_bubbles` (clustered crema Type A/B + enclosed foam Type C), `silky`, and `thin_blurry`, plus updated `ISSUE_SPECS` in `src/core/coach.js` and `onFallbackDemo` in `src/views/captureView.js`.

### What Upgraded in `v1.9` & `v1.8`
- **`v1.9`**: Strict event-driven `audio.onended` voice sync (`src/core/voice.js`), dual-mode Voice Coach (`📖 分步慢学` / `⏱️ 实战跟倒`), 15 photorealistic `640×640` step progression guides (`public/guides/`), fullscreen zoom modal.
- **`v1.8`**: 5th featured dimension `花型完整` (`metrics.definition`), spine-aligned bilateral peak/valley classifier (`extractSpineAlignedFeatures` + `classifyPatternV2`), optical macro-bubble rings, dragged tail + drip-dot detector, live `改图案` re-scoring, hidden 5-tap version debug panel.

---

## 3. Verified `v2.1` Benchmarks (Gemini Expert vs Local App CV + Zero-Regression Gates)

| Benchmark Suite | Metric | `v1.9` Baseline | `v2.0` (Deduction) | `v2.1` (+Positive Merits) |
| :--- | :--- | :---: | :---: | :---: |
| **Professional Foam Ref Cards (5 cups)** | Score MAE vs Gemini | 15.20 pts | 7.20 pts | **5.60 pts** (-9.60!) |
| | Pattern / Diag / In Range | 5/5 / 1/5 / 2/5 | 5/5 / 4/5 / 4/5 | **5/5 / 4/5 / 4/5** |
| **`v2.0` Calibration (12 cups)** | Score MAE vs Gemini / ρ | 7.58 / 0.729 | 4.08 / 0.912 | **3.75 pts / 0.907** |
| | In Range / Diag Hit | 8/12 / 9/12 | 11/12 / 12/12 | **11/12 (91.7%) / 12/12 (100%)** |
| **`v2.0` Dev Audit (8 cups)** | Score MAE vs Gemini / ρ | 7.50 / 0.867 | 8.38 / 0.994 | **6.63 pts / 0.994** |
| | Pattern / Diag / Axis MAE | 8/8 / 6/8 / 7.2° | 8/8 / 8/8 / 3.8° | **8/8 / 8/8 / 3.8°** |
| **`v2.0` 100% Unseen Blind Val (8 cups)** | Score MAE vs Gemini / ρ | — | 7.25 / 0.946 | **6.88 pts / 0.910** |
| | Non-Bubbly Angled Axis MAE | — | 2.8° (Max 5.0°) | **2.8° (Max 5.0°)** |
| **`v1.8` Calibration (32 cups)** | Spearman ρ / MAE / Issue Hit | — | 0.873 / 6.00 / 90.6% | **0.911 / 5.63 / 93.8%** |
| **`v1.8` Held-Out Validation (20 cups)** | Spearman ρ / MAE / In Range | — | 0.863 / 7.35 / 55% | **0.921 / 5.90 pts / 60%** |
| **Full 360° Rotation (120 frames)** | AxisOK / PatAcc | 110/120 / 99/120 | 120/120 / 120/120 | **120/120 / 120/120 (Max 2°)** |
| **48 Pitch/Roll Warps** | Pattern Consistency | 48/48 | 48/48 | **48/48 (100%)** |
| **Cup Rim Zero-Regression Gate (77 cups)** | Ellipse Min IoU vs `v1.7` | 1.0000 | 1.0000 | **1.0000 (Zero regression)** |

---

## 4. Key Codebase Map
- `src/core/cupVision.js`: Pure typed-array CV engine (zero DOM deps — runs identically in Browser PWA and Node harness).
  - L1–1159: `detectCupEllipse`, `canonicalToImage`, `rectifyCupSurface` (STABLE — preserve!).
  - L1161–1920: 1D peak/valley helpers, `detectMacroBubblesAndRoughness`, `detectDraggedTailCorridor`, `measureEdgeSharpnessAndCanvas`.
  - L1922–2660: `extractSpineAlignedFeatures` & `classifyPatternV2`.
  - L2663–3075: Exported `evaluateBaristaScoring` (dual-track `baseScore` + 5 `positiveMerits` + `defectGate` + 14-issue tree).
  - L3080–4176: `analyzeImagePixels` (illumination leveling, `4×4` pale-cup bg, 360° bilateral spine search, per-column $D_1$ polarity, `dryClumpScore`, `stratifiedScore`).
- `src/core/coach.js`: 4-tier verdict (`90+` 咖啡馆水准 / `80–89` 业余高手 / `70–79` 稳步合格 / `< 70` 找准手感), `ISSUE_SPECS`, missing-merit coaching advice, zero-404 bundled MP3 clip queue.
- `src/components/reportView.js`: 5-bar report UI + `#positive-merits-card` (`基础执行 + 正向工艺` + merit pills), interactive two-finger pinch cup calibration, live `改图案` re-scoring, voice memo playback.
- `src/core/analyzer.js`, `src/core/voice.js`, `src/core/constants.js`, `src/views/voiceCoachView.js`, `src/views/captureView.js`, `src/views/progressView.js`, `src/views/settingsView.js` (`v2.1`), `public/sw.js` (`latte-coach-v11`).

---

## 5. Future Iteration Ideas (Optional `v2.1+`)
- Dedicated neural TTS MP3 clips for `fix_dry_stiff.mp3`, `fix_stratified.mp3`, `fix_dirty_canvas.mp3`, and `fix_collapsed_shape.mp3` (currently mapped to bundled `fix_coarse_bubbles.mp3`, `fix_thin_blurry.mp3`, `fix_washed_out.mp3`, `fix_tilted.mp3` with zero 404s).
- If additional real-world failed or edge-case coffee photos (e.g., light-roast oat milk, swan/slowsetta, rim-touching drip dots) are provided, benchmark them against the locked `Cup Rim Min IoU = 1.0000` and `120/120` 360° rotation gates before tuning.


