# 拉花教练 (Latte Art Coach) — Project Memory & Engineering Handoff

> **Last Updated**: 2026-12-28 (v1.7 live at `https://alchemist-jc.github.io/latte-art-coach/`)  
> **GitHub Repo**: `alchemist-jc/latte-art-coach` (branch `main`, auto-deploys via GitHub Actions Pages)  
> **Workspace Path**: `/home/antigravity/latte-art-coach`

---

## 1. Product Goal & Hard Constraints

- **Target User**: User's father (beginner learning espresso latte art at home).
- **UX Philosophy**:
  - Zero-typing, mobile-first Chinese PWA (`390×844` primary viewport, Large Text toggle in header).
  - Photo + Video + Real Human Voice readout + Offline Voice Memo playback.
  - Ultra-clean flow: Capture/Upload → Instant Auto-Save & Analysis Report → Observe Progress & 1-Tap Share Poster.
- **China-Direct & Zero-Login Requirements**:
  - Must work smoothly in Mainland China with **no VPN**, **no mandatory login**, and **offline persistent storage** (`IndexedDB` + `navigator.storage.persist()` + Service Worker PWA).
  - All core CV analysis and natural Chinese voice coaching run **100% locally in-browser** (bundled neural MP3 voice packs: 温柔女教练「晓晓」& 阳光男教练「云希」).
- **Privacy Rule**:
  - **NEVER** commit user-uploaded personal coffee photos to the public GitHub repository (`alchemist-jc/latte-art-coach`). Keep all calibration/benchmark datasets strictly synthetic/AI-generated in `public/samples/` or ephemeral local scratch directories.

---

## 2. Current Live State (`v1.7` — Commit `fd8dfc7`)

### Implemented & Verified Features
1. **Home / Capture (`src/views/captureView.js`)**:
   - Streamlined capture UI: single big photo action button opening a mobile action sheet (Direct Camera vs Photo Album) + video upload/recording.
   - Removed confusing clutter (pre-pour foam feel, pre-shoot pattern picker, draft voice memo, demo strips).
2. **Perspective- & Rotation-Invariant Cup Rim + Centerline Detector (`src/core/cupVision.js`, `src/core/analyzer.js`) — STATUS: GOOD / STABLE**:
   - **Stage 1**: Aspect-ratio-safe downsampling (`targetMinDim = 136`, so `9:16` stays `126×225`) + 5-DOF coarse-to-fine ellipse search `(cx, cy, rx, ry, phi)` with scale-proportional thin-lip probing.
   - **Stage 2**: Full-resolution (`srcW × srcH`) tangent-smoothed bilinear sub-pixel radial snapping (`M = 72`, 3 rounds + Huber IRLS ellipse fitting) so thin foreshortened top ceramic rims stay locked 360° across `1:1`, `3:4`, `4:3`, `9:16`.
   - **Canonical Disk Rectifier**: Unwarps arbitrary pitch/roll oblique ellipses into an upright `240×240` disk (`rectifyCupSurface` / `canonicalToImage`) with exact `phi`-cancellation for circles.
   - **Benchmarks Verified**:
     - 48 exact 3D perspective-warped GT images (pitch `0°..55°`, roll `-35°..+90°`): Ellipse IoU **`0.92 ± 0.04`** (min `0.80`, max `0.97`).
     - Multi-framing wood-table stress test (`1:1`, `3:4`, `9:16`, `9:16-low`, `4:3`, close-up, wide shot): top-rim error `< 0.5%`, aspect-ratio consistency `std = 0.002`.
     - User confirmed: **"检测杯口和中线效果不错了"**.
3. **Interactive Analysis Report (`src/components/reportView.js`)**:
   - Auto-saves every analyzed cup immediately into `IndexedDB`.
   - **Two-Finger Pinch-to-Zoom Cup Rim**: Pinching directly on `#report-cup-canvas` auto-enters calibrate mode, scales the dashed white ellipse live, pans with 2-finger midpoint, supports 1-finger relative center drag + 4 cardinal edge handles + synced width/flatness sliders + `按新杯口重算评分`.
   - 1-tap manual pattern override (`改图案`), 2-tap safe delete confirm, pure offline `MediaRecorder` voice memo + Blob-URL history playback (`src/core/voice.js`).
   - 1-tap Share Poster (`src/components/shareModal.js`, `750×1040` PNG, single cup clean/overlay toggle + rolling 7-day / previous calendar week summary).
4. **Progress (`src/views/progressView.js`) & Settings (`src/views/settingsView.js`)**:
   - Clean 0-record empty state, removed 4-stage novice roadmap, added `分享进步总结`.
   - Settings keeps voice persona/speed, large text, weekly goal, JSON backup/restore; **5-tap on `拉花教练 · v1.7` footer** unlocks hidden `#debug-panel` (env self-check, China LLM config, PWA install tips, calibration sample launcher, clear all).
5. **PWA Auto-Update (`public/sw.js`, `src/main.js`)**:
   - `CACHE_NAME = 'latte-coach-v7'`, `fetch(request.url, { cache: 'no-store' })` on HTML navigations, `register('./sw.js', { updateViaCache: 'none' })`, auto-check on launch/visibility + one-shot `controllerchange` reload.

### Key Codebase Map
- `src/core/cupVision.js`: Pure typed-array CV engine (zero DOM deps — runs bit-for-bit identically in Browser PWA and Node benchmark harness).
  - Lines `1–1065`: `detectCupEllipse` (STABLE — preserve!).
  - Lines `1067–1159`: `canonicalToImage` & `rectifyCupSurface` (STABLE — preserve!).
  - Lines `1164–1564`: Illumination leveling, foam segmentation, symmetry spine, **polarity detection (BUGGY!)**, tail/outer-leak/bubble/roughness feature extraction (**NEEDS REDESIGN**).
  - Lines `1565–1744`: `classifyPatternAligned` (**NEEDS REDESIGN**).
  - Lines `1745–1864`: Dimension scoring, total score formula, primary `issueId` decision tree (**NEEDS REDESIGN**).
- `src/core/analyzer.js`: Full-aspect canvas draw, smart square crop (`desiredSide = max(rxO, ryO) * 2.72`), `renderAnnotatedOverlay`, video analyzer, `reanalyzeWithCustomCup`.
- `src/core/coach.js`: Verdict tiers (`>= 86` 咖啡馆水准, `78–85` 进步明显, `68–77` 稳步上升, `< 68` 找准手感), `ISSUE_SPECS`, coaching text & audio clip queue builder.
- `src/core/constants.js`: Pattern definitions (`solid`, `heart`, `tulip`, `rosetta`), voice personas, built-in & debug calibration samples.
- `public/samples/`: Built-in & debug calibration JPG/MP4 samples.
- `public/audio/{xiaoxiao,yunxi}/`: Bundled Chinese neural TTS MP3 clips.

---

## 3. Next Phase Focus (START HERE IN NEW THREAD!)

### User Feedback on v1.7
> "检测杯口和中线效果不错了 但是检测花型和打分不好 我附加了一个不好的拉花结果给了初始的爱心（我手动修改为郁金香）和87的高分。calibration和validation以及其他必要方法来提高这两个方面的检测与专业的打分效果"

### Exact Failure Analysis on the User's Real Failed-Tulip Case (Diagnosed in v1.7)
- **Visual Ground Truth of the Failed Cup**:
  - Attempted **2–3 layer tulip** in a dark-rimmed greenish ceramic cup (top-down view, good cup rim & `-2°` centerline detection).
  - **Obvious barista flaws**:
    1. Top heart collapsed into a narrow, torn, vertical white flame/smear (not a rounded heart).
    2. Middle stacked tiers smeared/merged together through the vertical cut-through stroke into one connected white mass.
    3. **Glaring long dragged white tail + drip dot** shooting straight down to the bottom cup rim.
    4. **2–3 visible coarse macro-bubbles** in the upper-left crema + uneven washed/swirled pale crema band along the upper-left edge.
  - **Fair barista score**: ~**58–66 分** (rough beginner attempt, clearly NOT 87 分「咖啡馆水准」!).
- **What v1.7 Actually Output**:
  - `detectedPattern: "heart"` (WRONG — user had to manually change to `三层郁金香`)
  - `metrics: { total: 87/88, symmetry: 86/88, centering: 96, contrast: 95, texture: 81/82 }` (MASSIVELY INFLATED!)
  - `issueId: "great_next"` (`咖啡馆水准` — COMPLETELY WRONG!)
  - Raw telemetry: `fillRatio=0.26, bubbleScore=0.37, haloRatio=0.04, outerWhiteLeak=0.007, tailRatio=0, spineLine.y1=0.907 -> y2=0.085`.

### 6 Root Causes Identified in `src/core/cupVision.js`
1. **Connected-Component Collapse Breaks Tulip/Rosetta Detection (`classifyPatternAligned`, L1566–1739)**:
   - Uses a single binary `foamMask` + 4-connected components (`comps`).
   - Whenever the cut-through stem bridges stacked tulip layers vertically (which happens on **most** real tulips, especially messy ones!), ALL layers merge into `majors.length === 1`, completely bypassing the tulip rule (`stackedLayers.length >= 2`) and falling back to default `'heart'`!
   - Fails to analyze **off-axis / bilateral vertical crema-band alternation** (to the left & right of the central cut-through stem!), **ridge/valley luminance profiles**, **petal width modulation along the spine**, **high-frequency lateral leaf ribbing** (rosetta), or **multi-class feature/template scoring** with confidence (including `'solid'` / `'abstract'` / beginner unformed shapes).
2. **180° Spine Polarity Flip (`L1468–1472`) Killed Tail Detection (`tailRatio = 0`)**:
   - `if (botWidth > topWidth * 1.32)` assumed top is always wider than bottom (only true for an ideal heart!).
   - On a tulip with a wide wrapping base and a narrow/collapsed top lobe, `botWidth > topWidth * 1.32` **flipped the pattern upside down**, causing `tailZone` to look at the TOP of the cup instead of the BOTTOM and report `tailRatio = 0` despite a huge bottom dragged tail + drip dot!
3. **Hardcoded `+15` Symmetry Grade Inflation (`L1757`) & Background Dilution**:
   - `symRaw + 15` plus evaluating `lumSym` over large uniform brown crema regions artificially pushes almost any centered white blob to `82–90` symmetry!
   - Ignores **lobe-level / contour-level symmetry**, **vertical shape distortion**, and **local edge asymmetry**.
4. **Missing Core Barista Dimension: Pattern Definition / Structural Fidelity (`花型完整度 / 清晰度`)**:
   - Current 4 metrics (`symmetry`, `centering`, `contrast`, `texture`) NEVER measure whether the white foam actually forms a **well-formed, clean, crisp latte art pattern**!
   - A collapsed narrow flame + smeared fused layers still gets `centering=96, contrast=95, symmetry=86 → total=87`!
5. **Blindness to Local Macro-Defects (Dragged Thin Tail, Isolated Coarse Bubbles, Dirty Swirled Crema Canvas, Feathered Edges)**:
   - `tailRatio >= 0.08` over a wide 64° rim sector misses a thin long stem/tail reaching the bottom rim (`< 3%` of sector area!). Needs **radial stem-to-rim reach + narrow spine-corridor tail detector** (checking BOTH ends of the spine if polarity is uncertain, and detecting drip dots!).
   - `bubbleScore = bubHits / bubTotal` averages over all ~10,000 cup pixels, diluting 3 glaring dark-ringed craters to `0.37`! Needs **connected dark-ring crater / specular-pit counting** (`macroBubbleCount`).
   - `contrastScore = 95` ignores **edge sharpness gradient** (crisp razor boundary vs fuzzy smeared milk-crema bleed) and **crema canvas uniformity** (clean golden ring vs patchy pale swirls/streaks).
6. **Compressed, Over-Generous Score Calibration Curve**:
   - Almost all mediocre/bad pours cluster in `76–90`, making scores meaningless for tracking real skill improvement.
   - Needs a professionally grounded barista scoring rubric (inspired by WLAC / SCA Latte Art Grading System) where **bad/messy pours honestly score `45–65`**, **decent beginner/intermediate pours score `66–79`**, **clean solid pours score `80–87`**, and **true café-quality crisp symmetric pours earn `88–96`** — while keeping coaching copy warm and encouraging for Dad!

---

## 4. Recommended Methodology for the New Thread

1. **Keep Cup Rim & Centerline (`detectCupEllipse` + `rectifyCupSurface`) Locked & Protected**:
   - Do **NOT** regress `detectCupEllipse` (keep Track A IoU `>= 0.91` and portrait/oblique wood-cup alignment intact as a regression gate!).
2. **Build a Comprehensive Multi-Pattern & Multi-Quality Calibration + Validation Dataset First**:
   - Generate / curate a rich, diverse local benchmark (in scratch, never committing private user photos; optionally adding synthetic calibration icons/samples to debug menu) covering:
     - **Pattern classes (balanced, clean + imperfect variations)**:
       - `solid` (monk's head / simple white blob / beginner unformed pour)
       - `heart` (classic heart, winged heart, off-center heart, messy/blobby heart)
       - `tulip` (2-layer, 3-layer, 4-layer, **bridged-stem fused tulip**, **collapsed-top flawed tulip**, asymmetric tulip)
       - `rosetta` (classic leaf, slowsetta, smudged/muddy rosetta)
     - **Quality tiers (with human/barista target score bands & primary defect labels)**:
       - Tier S (`88–95`): Competition / Café crisp symmetry, zero bubbles, clean crema ring, razor contrast, clean cut-through.
       - Tier A (`78–87`): Clean recognizable pattern with minor imperfection (slight offset, slight asymmetry, slightly soft edge).
       - Tier B (`65–77`): Recognizable pattern with clear technical flaw (heavy tail, slight washout, small size, noticeable tilt/offset, merged middle layers).
       - Tier C (`50–64`): Visibly flawed / beginner pour (collapsed top lobe, smeared layers, long dragged tail + drip dot, coarse bubbles, dirty swirled crema — like the user's attached tulip!).
       - Tier D (`< 50`): Unformed blob / severely washed-out / cratered foam / almost no pattern.
   - Split explicitly into **Calibration Set** (for feature tuning & regression/weight fitting) and **Held-Out Validation Set** (unseen images to prevent overfitting!).
3. **Upgrade Pattern Classification (Spine-Aligned Multi-Feature Classifier)**:
   - Fix **top-vs-bottom polarity** robustly (use cut-through tail convergence, lower wrapping crescent curvature, top notch/cleft geometry, and weak camera-gravity prior instead of naive `botWidth > topWidth * 1.32`!).
   - Extract rich **polar + bilateral-strip + ridge/valley features** in the rectified spine-aligned `240×240` disk (insensitive to central cut-through bridges!):
     - Left/right lateral off-spine vertical crema-gap counts & prominence (separates 1-lobe heart vs 2–4 layer tulip vs 5+ leaf rosetta even when the center stem fuses all layers!).
     - Horizontal intensity/crema-valley profile along the spine & bilateral strips (`|x| ∈ [0.12R, 0.48R]`).
     - Radial/angular contour descriptors: top cleft depth, outer silhouette convexity/solidity, wrapping base arc angle, lateral leaf serration frequency (FFT / zero-crossings of contour radius `r(θ)`!).
     - Multi-class probabilistic scorer (or lightweight calibrated logistic/MLP weights in pure JS — zero external deps, 100% offline!).
   - Also consider whether to show pattern confidence or an honest **"初学白心 / 未成型"** / `solid` classification when a pour has no clear heart/tulip/rosetta structure.
4. **Upgrade Professional Barista Scoring Engine**:
   - Incorporate **WLAC / SCA-aligned sub-metrics** (can either refine the 4 bars + add a 5th `花型完整` bar, or fold `花型完整度` cleanly into the composite & UI — discuss UX trade-off cleanly with Dad-friendly simplicity!):
     - **花型完整 / 清晰度 (Pattern Definition & Edge Crispness)**: Sharp gradient magnitude along the foam-crema boundary (penalize muddy smear), structural fidelity to detected/selected pattern (clean layers for tulip, clean lobes & cleft for heart, clear leaves for rosetta), and **dragged-tail / drip-dot penalty** (narrow radial corridor to rim!).
     - **左右对称 (True Pattern Symmetry)**: Remove `+15` inflation; measure mirror IoU + contour-width balance strictly on the foam structure & internal crema lines (NOT empty background crema!).
     - **奶泡细腻 & 底色干净 (Microfoam & Canvas Quality)**: Detect isolated **macro-bubbles** (`macroBubbleCount` via local circular crater detector, not diluted global average!) + **crema canvas cleanliness** (variance/streaking of non-pattern crema outside the art!).
     - **黑白对比 (True Contrast & Crispness)**: Combine luminance/chroma separation WITH boundary sharpness & dirty-halo penalty.
     - **居中占比 (Composition & Proportion)**: Centroid offset + bounding-box margin balance + fill proportion.
   - **Important**: When user manually overrides pattern (`改图案`, e.g., heart → tulip), consider re-evaluating pattern-specific structural score (`reanalyzeWithCustomCup` / pattern-aware scoring) so the score & coaching genuinely reflect tulip anatomy (layer separation, top heart rounding, cut-through)!
   - **Calibrate Scoring Rubric** with strict validation targets:
     - Pattern Top-1 accuracy `>= 90%` on held-out validation set (including bridged-stem & imperfect tulips!).
     - Spearman rank correlation `ρ >= 0.88` and MAE `<= 5.5` points against barista ground-truth score tiers across Tier S → Tier D!
     - User's flawed tulip case MUST classify as `tulip` (or clearly detect merged layers + collapsed top + dragged tail + bubbles) and score honestly in **`~58–66 分`** (NEVER `87` / `咖啡馆水准`!).
     - Maintain angle-invariance (pitch `0°..55°`, roll `-35°..+90°`) with score std `<= 2.0` points.
5. **Note on New Thread Setup**:
   - Because each new conversation starts a fresh VM that clones `alchemist-jc/latte-art-coach`, this `MEMORY.md` will be immediately readable on disk.
   - User's personal photos from previous threads are NOT in git (privacy rule) — user should re-attach the failed tulip screenshot/original cup photo in the new thread if they want direct regression testing on it.
