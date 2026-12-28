# 拉花教练 (Latte Art Coach) — Project Memory & Engineering Handoff

> **Last Updated**: 2026-12-28 (`v1.9` live at `https://alchemist-jc.github.io/latte-art-coach/`)  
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
  - **NEVER** commit user-uploaded personal coffee photos to the public GitHub repository (`alchemist-jc/latte-art-coach`). Keep all calibration/benchmark datasets and step reference guides strictly synthetic/AI-generated in `public/samples/` or `public/guides/`.

---

## 2. Current Live State (`v1.9`)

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
   - Enriched all 15 steps in `PATTERNS` (`src/core/constants.js`) with exact measured `audioSec`, `holdSecLive`, `guideImg`, `cupAngle`, `pitcherPos`, and `lookFor`.
4. **Offline PWA Precache (`public/sw.js`, `src/views/settingsView.js`)**:
   - Bumped `CACHE_NAME` to `latte-coach-v9`, precached all 15 `./guides/*.jpg` files for instant offline loading in China, and bumped version footer to `拉花教练 · v1.9`.

### What Upgraded in `v1.8` (Over `v1.7` `fd8dfc7`)
1. **Zero-Regression Cup Rim & Centerline Protection (`src/core/cupVision.js`, L1–1159)**:
   - `detectCupEllipse`, `canonicalToImage`, and `rectifyCupSurface` kept **100% untouched** (`Cup Rim Min IoU = 1.0000` vs `v1.7` across all 52 calibration + validation images).
2. **Spine-Aligned Multi-Feature Pattern Recognition Engine (`extractSpineAlignedFeatures` + `classifyPatternV2`)**:
   - **Fixed 180° Polarity Flip Bug**: Replaced naive `botWidth > topWidth * 1.32` with upright gravity prior + shoulder-vs-tip third-zone geometry (`along < -0.20R` vs `> 0.30R`) for sideways/90°-rolled pours.
   - **Solved Bridged-Stem / Collapsed-Top Tulip Collapse**: Samples bilateral off-spine vertical luminance profiles (`|x| ∈ [0.16, 0.42] halfW` inner + `[0.48, 0.68] halfW` outer) with prominent peak/valley counting, peak FWHM width (oblique-compensated), vertical stripe gradient energy, top symmetric V-cleft depth, top-bud width ratio, tip taper ratio, and circularity/solidity.
   - Accurately separates all 4 classes (`solid` / `heart` / `tulip` / `rosetta`) even when the central cut-through bridges all tulip tiers or the top heart collapses into a narrow flame, and stops defaulting unformed beginner white blobs (`solid`) to `heart`.
3. **WLAC / SCA-Inspired Professional 5-Dimension Barista Scoring & Defect Detectors (`evaluateBaristaScoring`)**:
   - **Added 5th Featured Dimension — `花型完整` (`metrics.definition`)**: Combines foam-crema boundary Sobel edge sharpness, halo freedom, pattern-specific anatomical fidelity (tulip layer count/valley depth/collapsed top, heart cleft/lobe balance/taper, rosetta bilateral rib density/stripe energy, solid monk's head circularity), and dragged-tail penalties.
   - **Optical Macro-Bubble Crater Counter (`detectMacroBubblesAndRoughness`)**: Detects glossy specular-glint + dark-crescent domes AND compact dark pits in open crema strictly outside `majorFoam` (`area >= 45px`), so crisp rosettas and 4-layer tulips score `0` false bubbles while isolated surface craters (`macroBubbleCount`) are counted & circled in amber on the report canvas.
   - **Narrow Spine-Corridor Dragged Tail + Drip-Dot Detector (`detectDraggedTailCorridor`)**: Tracks pure-white milk foam (`sat <= foamSatMax`) flanked by dark golden crema along the bottom spine exit, catching thin dragged tails and dark-crema-separated drip beads (`hasDripDot`) while eliminating ceramic rim glare false positives.
   - **Crema Canvas Cleanliness (`measureEdgeSharpnessAndCanvas`)**: Measures desaturated milky washout & splashes outside an 8px `foamMask` envelope without penalizing rich warm golden espresso contours.
   - **Eliminated `+15` Symmetry Inflation**: Uses phase/wiggle-tolerant mirror IoU (`wiggleMaskIoU`) for ribbed/layered rosettas & tulips and strict contour/lobe balance for hearts & solid rounds.
   - **Live Pattern-Aware Re-Scoring (`reanalyzeForPattern`)**: Tapping `改图案` synchronously re-evaluates `metrics`, `geometry.issueId`, canvas badges, and coaching copy using cached `geometry.scoreFeatures` (with graceful backward compatibility for legacy `v1.7` saved records).
4. **Frontend UI, Coaching & Debug Calibration (`v1.8`)**:
   - **Report (`src/components/reportView.js`, `src/core/analyzer.js`, `src/styles/main.css`)**: Featured full-width `花型完整` bar above the 2×2 core bars; subtle amber bubble rings (`macroBubblePoints`) and rotation-aware spine tail highlight on `#report-cup-canvas`; live re-scoring on `改图案`; verdict tiers calibrated to `>= 88` 咖啡馆水准 / `78–87` 进步明显 / `66–77` 稳步上升 / `< 66` 找准手感 (warm Dad-friendly copy).
   - **Coaching (`src/core/coach.js`)**: Added `dirty_canvas` and `collapsed_shape` specs (mapped to valid bundled Xiaoxiao/Yunxi MP3 clips — zero 404s), concrete macro-bubble counts (`表面有 N 颗大泡`), and drip-dot tail badges (`收尾拖长尾带滴点`).
   - **Progress (`src/views/progressView.js`)**: Added `花型` (`definition`) to the trend line switcher (`总分 / 花型 / 对称 / 对比 / 奶泡`), verified single-row fit on `390×844` including Large Text mode.
   - **Debug Calibration Sample (`src/core/constants.js`)**: Added synthetic `public/samples/cal-failed-tulip.jpg` (`中轴粘连塌顶郁金香（防虚高）`) to the hidden 5-tap version debug panel.

---

## 3. Verified `v1.8` CV Benchmarks (Unchanged in `v1.9` — Zero CV Regression)

| Benchmark Suite | Metric | `v1.7` Baseline | `v1.8+` Release | Delta |
| :--- | :--- | :---: | :---: | :---: |
| **Calibration (32 cups)** | Pattern Top-1 Accuracy | 68.8% (22/32) | **96.9% (31/32)** | **+28.1%** |
| | Score Spearman ρ | 0.462 | **0.919** | **+0.457** |
| | Score MAE | 11.94 pts | **4.53 pts** | **-7.41 pts** |
| | Primary Issue Hit | 71.9% (23/32) | **90.6% (29/32)** | **+18.7%** |
| **Held-Out Validation (20 unseen cups)** | Pattern Top-1 Accuracy | 60.0% (12/20) | **90.0% (18/20)** | **+30.0%** |
| | Score Spearman ρ | 0.551 | **0.869** | **+0.318** |
| | Score MAE | 11.80 pts | **6.20 pts** | **-5.60 pts** |
| | In Target Range | 20.0% (4/20) | **70.0% (14/20)** | **+50.0%** |
| | Primary Issue Hit | 65.0% (13/20) | **80.0% (16/20)** | **+15.0%** |
| **48 Pitch/Roll Warps (`0..45°` pitch × `-30..90°` roll)** | Pattern Consistency | — | **100.0% (48/48)** | All 4 classes 12/12 |
| | Score Std (`heart` / `tulip` / `solid`) | — | **`±2.01` / `±2.01` / `±2.47`** | Stable across angles |
| **Cup Rim Regression Gate** | Ellipse Min IoU vs `v1.7` | 1.0000 | **1.0000** | Zero regression |
| **Failed Bridged-Stem Tulip Twin (`cal-failed-tulip`)** | Pattern / Score / Issue | `heart` / `86` / `great_next` | **`tulip` / `62` / `heavy_tail`** | Honest diagnosis |

---

## 4. Key Codebase Map
- `src/core/cupVision.js`: Pure typed-array CV engine (zero DOM deps — runs identically in Browser PWA and Node harness).
  - L1–1065: `detectCupEllipse` (STABLE — preserve!).
  - L1067–1159: `canonicalToImage` & `rectifyCupSurface` (STABLE — preserve!).
  - L1161–1825: 1D peak/valley helpers, `detectMacroBubblesAndRoughness`, `detectDraggedTailCorridor`, `measureEdgeSharpnessAndCanvas`.
  - L1827–2520: `extractSpineAlignedFeatures` & `classifyPatternV2`.
  - L2522–2720: Exported `evaluateBaristaScoring` (5-dim WLAC/SCA rubric + primary issue tree).
  - L2722–3320: `analyzeImagePixels` (illumination leveling, 180° spine search, upright polarity, feature fusion).
- `src/core/voice.js`: Offline Xiaoxiao/Yunxi MP3 playback engine (`playClips`, event-driven `playGuidedClip` with `onended` sync, real `pause()`/`resume()`, cancellation-safe `stop()`, token-safe fallback clock).
- `src/core/constants.js`: `PATTERNS` with exact measured `audioSec`, `holdSecLive`, `guideImg`, `cupAngle`, `pitcherPos`, `lookFor` for all 15 steps; `SAMPLE_GALLERY`.
- `src/views/voiceCoachView.js`: v1.9 dual-mode Voice & Visual Coach (`learn` / `live`), hero reference cup card + corner posture pills + mini SVG diagram + tap-to-zoom modal (`#guide-zoom-modal`) + clickable thumbnail timeline.
- `public/guides/`: 15 cohesive `640×640` step progression reference JPEGs (`solid-0..2`, `heart-0..3`, `tulip-0..3`, `rosetta-0..3`).
- `src/core/analyzer.js`: Full-aspect canvas draw, smart square crop + `macroBubblePoints` remap, `reanalyzeForPattern`, `renderAnnotatedOverlay`, video analyzer, `reanalyzeWithCustomCup`.
- `src/core/coach.js`: v1.8 verdict tiers (`>= 88` / `78–87` / `66–77` / `< 66`), `ISSUE_SPECS` (incl. `dirty_canvas`, `collapsed_shape`), `getIssueBadgeLabel`, coaching text & bundled MP3 audio queue builder.
- `src/components/reportView.js`: 5-bar report UI (`花型完整` featured), interactive two-finger pinch cup calibration, live `改图案` re-scoring, voice memo playback, share modal trigger.
- `src/views/progressView.js`, `src/views/settingsView.js` (`v1.9`), `src/components/shareModal.js`, `public/sw.js` (`latte-coach-v9`).

---

## 5. Future Iteration Ideas (Optional `v2.0+`)
- If the user attaches additional real-world failed or edge-case coffee photos (e.g., light-roast oat milk, dark ceramic cups under warm tungsten, swan/slowsetta pours), run them through the Node harness against the locked `Cup Rim Min IoU = 1.0000` gate before tuning.
- Consider optional dedicated neural TTS MP3 recordings for `fix_dirty_canvas.mp3`, `fix_collapsed_shape.mp3`, and shorter punchy 2.5s Live-Pour MP3 cues (currently using pitch-preserved `1.18x` native Xiaoxiao/Yunxi MP3 clips with `onended` sync for zero cutoffs).
- Investigate extreme compound `pitch=25°/45° + roll=90°` oblique rosetta spine lock (`std=5.35` on `cal_rosetta_tiers_classic` solely due to 25°/90° and 45°/90° oblique-sideways warps; all upright/±45° warps stay within `±2.5 pts`).


