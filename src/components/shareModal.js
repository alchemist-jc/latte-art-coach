import { loadImageElement, renderAnnotatedOverlay } from '../core/analyzer.js';
import { getPatternById } from '../core/constants.js';
import { computeStats } from '../core/storage.js';
import { ICONS, formatShortDate } from './icons.js';

function drawRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapChineseText(ctx, text, maxWidth, maxLines = 2) {
  const chars = Array.from(String(text || ''));
  const lines = [];
  let current = '';
  for (const ch of chars) {
    const test = current + ch;
    if (ctx.measureText(test).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
      if (lines.length >= maxLines) break;
    } else {
      current = test;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

function getDateLabel(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

function filterSessionsByRange(sessions, rangeMode) {
  const now = new Date();
  const dayMs = 24 * 60 * 60 * 1000;

  if (rangeMode === 'last_week') {
    // Previous calendar week: Monday 00:00 -> Sunday 23:59:59
    const dow = (now.getDay() + 6) % 7; // Mon=0..Sun=6
    const thisMon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow, 0, 0, 0, 0);
    const prevMon = new Date(thisMon.getTime() - 7 * dayMs);
    const prevSunEnd = new Date(thisMon.getTime() - 1);
    const list = sessions
      .filter((s) => s.createdAt >= prevMon.getTime() && s.createdAt <= prevSunEnd.getTime())
      .sort((a, b) => a.createdAt - b.createdAt);
    return {
      list,
      title: '上周拉花进步总结',
      rangeText: `${prevMon.getMonth() + 1}月${prevMon.getDate()}日 — ${prevSunEnd.getMonth() + 1}月${prevSunEnd.getDate()}日`
    };
  }

  // Rolling last 7 days (default)
  const startTs = Date.now() - 7 * dayMs;
  const startDate = new Date(startTs);
  const list = sessions
    .filter((s) => s.createdAt >= startTs)
    .sort((a, b) => a.createdAt - b.createdAt);
  return {
    list,
    title: '近 7 天拉花进步总结',
    rangeText: `${startDate.getMonth() + 1}月${startDate.getDate()}日 — ${now.getMonth() + 1}月${now.getDate()}日`
  };
}

async function renderSingleCupPoster(record, allSessions, includeOverlay = false) {
  const W = 750;
  const H = 1040;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const stats = computeStats(allSessions);
  const pat = getPatternById(record.pattern);
  const serif = '"Songti SC", "STSong", "Noto Serif CJK SC", Georgia, serif';
  const sans = '"PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif';

  // Warm café paper backdrop
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#F7F1E8');
  bg.addColorStop(1, '#EFE5D6');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Outer ceramic card
  ctx.save();
  ctx.shadowColor = 'rgba(42, 26, 14, 0.10)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#FFFDF9';
  drawRoundRect(ctx, 34, 34, W - 68, H - 68, 34);
  ctx.fill();
  ctx.restore();

  // Header brand + date
  ctx.fillStyle = '#23160F';
  ctx.font = `700 30px ${serif}`;
  ctx.fillText('☕ 拉花教练', 68, 96);

  ctx.fillStyle = '#866E5E';
  ctx.font = `500 22px ${sans}`;
  const dateStr = getDateLabel(record.createdAt);
  const dateW = ctx.measureText(dateStr).width;
  ctx.fillText(dateStr, W - 68 - dateW, 94);

  // Prepare cup photo (clean original by default, or annotated overlay if toggled)
  const img = await loadImageElement(record.imageDataUrl);
  const cupBoxX = 68;
  const cupBoxY = 126;
  const cupBoxS = W - 136; // 614px square

  const cupCanvas = document.createElement('canvas');
  renderAnnotatedOverlay(cupCanvas, img, record.geometry, record.metrics, includeOverlay, false);

  ctx.save();
  drawRoundRect(ctx, cupBoxX, cupBoxY, cupBoxS, cupBoxS, 26);
  ctx.clip();
  ctx.drawImage(cupCanvas, cupBoxX, cupBoxY, cupBoxS, cupBoxS);
  ctx.restore();

  // Subtle score pill floating bottom-right on the photo
  const scoreVal = record.metrics?.total || 0;
  ctx.save();
  ctx.fillStyle = 'rgba(35, 22, 15, 0.86)';
  drawRoundRect(ctx, cupBoxX + cupBoxS - 166, cupBoxY + cupBoxS - 78, 146, 58, 29);
  ctx.fill();
  ctx.fillStyle = '#FFFDF9';
  ctx.font = `700 32px ${serif}`;
  ctx.fillText(`${scoreVal}`, cupBoxX + cupBoxS - 140, cupBoxY + cupBoxS - 38);
  ctx.font = `500 19px ${sans}`;
  ctx.fillStyle = '#F5DFC4';
  ctx.fillText('分', cupBoxX + cupBoxS - 96, cupBoxY + cupBoxS - 40);
  ctx.restore();

  // Title + Pattern + Verdict row
  const infoY = cupBoxY + cupBoxS + 56;
  ctx.fillStyle = '#23160F';
  ctx.font = `700 34px ${serif}`;
  ctx.fillText(`${pat.icon} ${pat.name}`, 68, infoY);

  const verdictLabel = record.coaching?.verdict?.label || '稳步上升';
  ctx.font = `700 21px ${sans}`;
  const vW = ctx.measureText(verdictLabel).width + 32;
  ctx.fillStyle = scoreVal >= 88 ? '#E3F0E7' : '#F7E6DC';
  drawRoundRect(ctx, W - 68 - vW, infoY - 30, vW, 40, 20);
  ctx.fill();
  ctx.fillStyle = scoreVal >= 88 ? '#386B4A' : '#8D3C1E';
  ctx.fillText(verdictLabel, W - 68 - vW + 16, infoY - 3);

  // Warm quote box
  const quoteY = infoY + 26;
  ctx.fillStyle = '#FAF4EA';
  drawRoundRect(ctx, 68, quoteY, W - 136, 126, 20);
  ctx.fill();

  ctx.fillStyle = '#A84B28';
  ctx.fillRect(68, quoteY + 18, 6, 90);

  ctx.fillStyle = '#5A4335';
  ctx.font = `600 23px ${sans}`;
  const cheerText = record.coaching?.verdict?.cheer || '每天一杯，好手感看得见！';
  const lines = wrapChineseText(ctx, cheerText, W - 188, 2);
  lines.forEach((ln, idx) => {
    ctx.fillText(ln, 94, quoteY + 52 + idx * 38);
  });

  // Footer
  ctx.fillStyle = '#866E5E';
  ctx.font = `500 20px ${sans}`;
  const streakLabel = stats.streakDays > 0 ? `累计练习 ${stats.totalCups} 杯 · 已连续打卡 ${stats.streakDays} 天` : '每日一杯 · 看得见的进步';
  ctx.fillText(streakLabel, 68, H - 62);

  return canvas;
}

async function renderWeeklySummaryPoster(allSessions, rangeMode = 'recent7') {
  const W = 750;
  const H = 1040;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const serif = '"Songti SC", "STSong", "Noto Serif CJK SC", Georgia, serif';
  const sans = '"PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif';

  let { list, title, rangeText } = filterSessionsByRange(allSessions, rangeMode);
  let emptyFallbackNote = '';
  if (list.length === 0 && allSessions.length > 0 && rangeMode === 'last_week') {
    const fb = filterSessionsByRange(allSessions, 'recent7');
    if (fb.list.length > 0) {
      list = fb.list;
      title = fb.title;
      rangeText = fb.rangeText;
      emptyFallbackNote = '上个自然周暂无记录，已自动切换为近 7 天总结';
    }
  }
  if (list.length === 0 && allSessions.length > 0) {
    list = [...allSessions].sort((a, b) => a.createdAt - b.createdAt).slice(-7);
    title = '近期拉花进步总结';
    rangeText = `${formatShortDate(list[0].createdAt)} — ${formatShortDate(list[list.length - 1].createdAt)}`;
  }

  // Warm café paper backdrop
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#F7F1E8');
  bg.addColorStop(1, '#EADEC9');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.shadowColor = 'rgba(42, 26, 14, 0.10)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#FFFDF9';
  drawRoundRect(ctx, 34, 34, W - 68, H - 68, 34);
  ctx.fill();
  ctx.restore();

  // Header
  ctx.fillStyle = '#A84B28';
  ctx.font = `700 22px ${sans}`;
  ctx.fillText('☕ 拉花教练 · 周度成长卡', 68, 92);

  ctx.fillStyle = '#23160F';
  ctx.font = `700 40px ${serif}`;
  ctx.fillText(title, 68, 146);

  ctx.fillStyle = '#866E5E';
  ctx.font = `500 22px ${sans}`;
  ctx.fillText(rangeText, 68, 182);

  const count = list.length;
  const bestCup = list.reduce((best, s) => ((s.metrics?.total || 0) >= (best?.metrics?.total || 0) ? s : best), list[0]);
  const firstCup = list[0];
  const avgScore = count ? Math.round(list.reduce((a, s) => a + (s.metrics?.total || 0), 0) / count) : 0;
  const bestScore = bestCup?.metrics?.total || 0;
  const delta = count >= 2 ? bestScore - (firstCup?.metrics?.total || 0) : 0;

  // 3 KPI tiles
  const kpis = [
    { val: `${count}`, unit: '杯', label: '期间练习', color: '#23160F' },
    { val: `${bestScore || '--'}`, unit: '分', label: '最佳成绩', color: '#386B4A' },
    {
      val: count >= 2 && delta > 0 ? `+${delta}` : `${avgScore || '--'}`,
      unit: '分',
      label: count >= 2 && delta > 0 ? '进步幅度' : '平均评分',
      color: '#A84B28'
    }
  ];

  const tileW = 192;
  const tileGap = 19;
  kpis.forEach((k, idx) => {
    const tx = 68 + idx * (tileW + tileGap);
    const ty = 212;
    ctx.fillStyle = '#FAF4EA';
    drawRoundRect(ctx, tx, ty, tileW, 122, 20);
    ctx.fill();

    ctx.fillStyle = k.color;
    ctx.font = `700 44px ${serif}`;
    ctx.fillText(k.val, tx + 22, ty + 64);
    const vw = ctx.measureText(k.val).width;
    ctx.font = `600 20px ${sans}`;
    ctx.fillText(k.unit, tx + 26 + vw, ty + 62);

    ctx.fillStyle = '#866E5E';
    ctx.font = `500 20px ${sans}`;
    ctx.fillText(k.label, tx + 22, ty + 100);
  });

  // Photo showcase (Side-by-side Before vs Best if >= 2 cups, or single hero cup)
  const photoY = 364;
  if (count >= 2 && firstCup && bestCup && firstCup.id !== bestCup.id) {
    const [imgA, imgB] = await Promise.all([
      loadImageElement(firstCup.imageDataUrl),
      loadImageElement(bestCup.imageDataUrl)
    ]);
    const boxS = 294;
    const drawPair = (im, x, tag, score, dateTs, isBest) => {
      ctx.save();
      drawRoundRect(ctx, x, photoY, boxS, boxS, 22);
      ctx.clip();
      ctx.drawImage(im, x, photoY, boxS, boxS);
      ctx.restore();

      ctx.fillStyle = isBest ? '#386B4A' : 'rgba(35,22,15,0.82)';
      drawRoundRect(ctx, x + 14, photoY + 14, 126, 38, 19);
      ctx.fill();
      ctx.fillStyle = '#FFFDF9';
      ctx.font = `700 19px ${sans}`;
      ctx.fillText(tag, x + 28, photoY + 40);

      ctx.fillStyle = '#23160F';
      ctx.font = `700 26px ${serif}`;
      ctx.fillText(`${score} 分`, x + 6, photoY + boxS + 38);
      ctx.fillStyle = '#866E5E';
      ctx.font = `500 20px ${sans}`;
      ctx.fillText(formatShortDate(dateTs), x + boxS - 64, photoY + boxS + 36);
    };
    drawPair(imgA, 68, '早期一练', firstCup.metrics.total, firstCup.createdAt, false);
    drawPair(imgB, 68 + boxS + 26, '★ 本周最佳', bestCup.metrics.total, bestCup.createdAt, true);
  } else if (bestCup) {
    const img = await loadImageElement(bestCup.imageDataUrl);
    const boxS = 350;
    const bx = (W - boxS) / 2;
    ctx.save();
    drawRoundRect(ctx, bx, photoY, boxS, boxS, 24);
    ctx.clip();
    ctx.drawImage(img, bx, photoY, boxS, boxS);
    ctx.restore();
  }

  // Mini Trend Line inside warm banner
  const chartY = 738;
  ctx.fillStyle = '#FAF4EA';
  drawRoundRect(ctx, 68, chartY, W - 136, 152, 22);
  ctx.fill();

  if (count >= 2) {
    ctx.fillStyle = '#866E5E';
    ctx.font = `600 19px ${sans}`;
    ctx.fillText('期间评分走势', 92, chartY + 34);

    const pL = 104;
    const pR = W - 104;
    const pT = chartY + 56;
    const pB = chartY + 124;
    const pts = list.map((s, i) => {
      const x = pL + (i / Math.max(1, list.length - 1)) * (pR - pL);
      const val = Math.max(45, Math.min(100, s.metrics?.total || 70));
      const y = pB - ((val - 45) / 55) * (pB - pT);
      return { x, y, val };
    });

    ctx.beginPath();
    pts.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.strokeStyle = '#A84B28';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    pts.forEach((pt) => {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFDF9';
      ctx.fill();
      ctx.strokeStyle = '#A84B28';
      ctx.lineWidth = 3.5;
      ctx.stroke();
    });
  } else {
    ctx.fillStyle = '#5A4335';
    ctx.font = `600 24px ${sans}`;
    ctx.fillText('已经迈出超棒的第一步！多练几杯就能看到明显上升曲线 ☕', 92, chartY + 86);
  }

  // Warm footer quote
  ctx.fillStyle = '#23160F';
  ctx.font = `600 24px ${serif}`;
  const closing =
    delta > 0
      ? `这一周稳稳涨了 ${delta} 分，坚持每天一杯，好手感看得见！`
      : '坚持每天练一杯拉花，手腕越练越稳，越喝越香！';
  ctx.fillText(closing, 68, H - 94);

  ctx.fillStyle = '#866E5E';
  ctx.font = `500 19px ${sans}`;
  ctx.fillText('拉花教练 · 每日一杯看得见的进步', 68, H - 56);

  return { canvas, emptyFallbackNote };
}

/**
 * Opens the One-Tap Share Poster Modal supporting both:
 * - Current Cup poster (clean photo default, optional coach overlay switch)
 * - Weekly Summary poster (Rolling 7 days default, optional previous calendar week)
 */
export function openShareModal({
  initialMode = 'cup', // 'cup' | 'weekly'
  record = null,
  sessions = [],
  showToast
}) {
  const hasCup = Boolean(record);
  let mode = hasCup ? initialMode : 'weekly';
  let includeOverlay = false; // Default clean photo per user decision!
  let rangeMode = 'recent7'; // Default rolling 7 days per user decision!
  let currentDataUrl = '';
  let currentBlob = null;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.id = 'share-poster-modal';

  const close = () => backdrop.remove();

  const renderModalChrome = () => {
    backdrop.innerHTML = `
      <div class="modal-panel stack-md" style="max-width:500px;">
        <div class="row-between">
          <strong style="font-size:var(--text-xl);font-family:var(--font-serif);">📤 一键生成分享海报</strong>
          <button type="button" class="btn btn-secondary btn-sm" id="share-close-btn">关闭</button>
        </div>

        ${
          hasCup
            ? `
          <div class="segmented" style="width:100%;display:grid;grid-template-columns:1fr 1fr;" role="tablist">
            <button type="button" id="share-tab-cup" class="${mode === 'cup' ? 'active' : ''}">当前这一杯</button>
            <button type="button" id="share-tab-weekly" class="${mode === 'weekly' ? 'active' : ''}">近7天 / 上周总结</button>
          </div>`
            : ''
        }

        <div id="share-subcontrols" class="row-between" style="font-size:var(--text-sm);">
          ${
            mode === 'cup'
              ? `
            <span style="color:var(--ink-secondary);font-weight:600;">附带教练划线与评分标签</span>
            <button type="button" class="switch" role="switch" id="sw-share-overlay" aria-checked="${includeOverlay}" aria-label="附带教练划线">
              <span class="switch-knob"></span>
            </button>`
              : `
            <span style="color:var(--ink-secondary);font-weight:600;">统计时间范围</span>
            <div class="segmented">
              <button type="button" id="share-range-7d" class="${rangeMode === 'recent7' ? 'active' : ''}">近 7 天</button>
              <button type="button" id="share-range-prev" class="${rangeMode === 'last_week' ? 'active' : ''}">上个自然周</button>
            </div>`
          }
        </div>

        <div id="share-note-bar" style="display:none;font-size:var(--text-xs);color:var(--warn);background:var(--warn-soft);padding:8px 12px;border-radius:10px;"></div>

        <div id="share-preview-box" style="background:var(--bg-linen);border-radius:var(--radius-md);padding:10px;display:flex;justify-content:center;min-height:240px;align-items:center;">
          <span style="color:var(--ink-muted);font-size:var(--text-sm);">正在生成精美海报…</span>
        </div>

        <div class="stack-sm">
          <button type="button" class="btn btn-primary btn-block" id="btn-share-native">
            <span style="width:19px;height:19px;display:inline-flex;">${ICONS.share}</span>
            分享给家人 / 发微信
          </button>
          <button type="button" class="btn btn-outline btn-block btn-sm" id="btn-share-download">
            <span style="width:17px;height:17px;display:inline-flex;">${ICONS.download}</span>
            保存高清海报图片到相册
          </button>
          <p style="margin:0;text-align:center;font-size:12px;color:var(--ink-muted);">
            手机端也可以直接长按上方海报图保存或转发微信
          </p>
        </div>
      </div>
    `;

    bindEvents();
    generatePoster();
  };

  const generatePoster = async () => {
    const previewBox = backdrop.querySelector('#share-preview-box');
    const noteBar = backdrop.querySelector('#share-note-bar');
    if (noteBar) noteBar.style.display = 'none';

    try {
      let canvas;
      if (mode === 'cup' && record) {
        canvas = await renderSingleCupPoster(record, sessions, includeOverlay);
      } else {
        if (!sessions || sessions.length === 0) {
          if (previewBox) {
            previewBox.innerHTML = `<div style="padding:28px;text-align:center;color:var(--ink-muted);">还没有练习记录哦，先拍下第一杯再来生成周总结吧 ☕</div>`;
          }
          currentBlob = null;
          currentDataUrl = '';
          return;
        }
        const res = await renderWeeklySummaryPoster(sessions, rangeMode);
        canvas = res.canvas;
        if (res.emptyFallbackNote && noteBar) {
          noteBar.textContent = res.emptyFallbackNote;
          noteBar.style.display = 'block';
        }
      }

      currentDataUrl = canvas.toDataURL('image/png');
      currentBlob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));

      if (previewBox) {
        previewBox.innerHTML = `<img id="share-poster-img" src="${currentDataUrl}" alt="拉花分享海报" style="width:100%;max-height:460px;object-fit:contain;border-radius:12px;box-shadow:var(--shadow-sm);" />`;
      }
    } catch (err) {
      if (previewBox) {
        previewBox.innerHTML = `<span style="color:var(--danger);font-size:var(--text-sm);">海报生成遇到小问题，请重试</span>`;
      }
    }
  };

  const triggerDownload = () => {
    if (!currentDataUrl) return;
    const a = document.createElement('a');
    a.href = currentDataUrl;
    const tag = mode === 'cup' ? '单杯拉花' : '每周进步总结';
    a.download = `拉花教练-${tag}-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
    showToast?.('海报已保存，打开微信直接发图片即可！');
  };

  const bindEvents = () => {
    backdrop.querySelector('#share-close-btn')?.addEventListener('click', close);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });

    backdrop.querySelector('#share-tab-cup')?.addEventListener('click', () => {
      mode = 'cup';
      renderModalChrome();
    });
    backdrop.querySelector('#share-tab-weekly')?.addEventListener('click', () => {
      mode = 'weekly';
      renderModalChrome();
    });

    backdrop.querySelector('#sw-share-overlay')?.addEventListener('click', () => {
      includeOverlay = !includeOverlay;
      renderModalChrome();
    });

    backdrop.querySelector('#share-range-7d')?.addEventListener('click', () => {
      rangeMode = 'recent7';
      renderModalChrome();
    });
    backdrop.querySelector('#share-range-prev')?.addEventListener('click', () => {
      rangeMode = 'last_week';
      renderModalChrome();
    });

    backdrop.querySelector('#btn-share-download')?.addEventListener('click', triggerDownload);

    backdrop.querySelector('#btn-share-native')?.addEventListener('click', async () => {
      if (!currentBlob) {
        showToast?.('当前暂无可分享的海报');
        return;
      }
      const fileName = `latte-coach-${mode}-${Date.now()}.png`;
      const file = new File([currentBlob], fileName, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: mode === 'cup' ? '看看我今天拉的咖啡！' : '看看我这一周的拉花进步！'
          });
          return;
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
      }
      triggerDownload();
    });
  };

  document.body.appendChild(backdrop);
  renderModalChrome();
}
