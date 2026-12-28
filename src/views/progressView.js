import { getLevelForStats, getPatternById } from '../core/constants.js';
import { computeStats } from '../core/storage.js';
import { ICONS, escapeHtml, formatDateTime, formatShortDate } from '../components/icons.js';
import { mountReportView } from '../components/reportView.js';
import { openShareModal } from '../components/shareModal.js';

function renderTrendChartSvg(sessions, metricKey = 'total') {
  const chronological = [...sessions].sort((a, b) => a.createdAt - b.createdAt).slice(-12);
  if (chronological.length < 2) {
    return `<div style="padding:26px 12px;text-align:center;color:var(--ink-muted);font-size:var(--text-sm);">再多练一杯，这里就会画出你的进步曲线啦 ☕</div>`;
  }

  const w = 640;
  const h = 190;
  const padL = 36;
  const padR = 20;
  const padT = 20;
  const padB = 30;
  const minVal = 40;
  const maxVal = 100;

  const pts = chronological.map((s, idx) => {
    const val = s.metrics?.[metricKey] ?? s.metrics?.total ?? 70;
    const x = padL + (idx / (chronological.length - 1)) * (w - padL - padR);
    const y = h - padB - ((Math.max(minVal, Math.min(maxVal, val)) - minVal) / (maxVal - minVal)) * (h - padT - padB);
    return { x, y, val, date: formatShortDate(s.createdAt) };
  });

  const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaD = `${lineD} L${pts[pts.length - 1].x.toFixed(1)},${h - padB} L${pts[0].x.toFixed(1)},${h - padB} Z`;

  return `
    <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;" aria-label="拉花评分进步趋势图">
      <defs>
        <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#A84B28" stop-opacity="0.25" />
          <stop offset="100%" stop-color="#A84B28" stop-opacity="0.01" />
        </linearGradient>
      </defs>
      ${[60, 80, 100]
        .map((tick) => {
          const ty = h - padB - ((tick - minVal) / (maxVal - minVal)) * (h - padT - padB);
          return `
            <line x1="${padL}" y1="${ty.toFixed(1)}" x2="${w - padR}" y2="${ty.toFixed(1)}" stroke="rgba(74,48,30,0.1)" stroke-dasharray="4 4"/>
            <text x="${padL - 8}" y="${(ty + 4).toFixed(1)}" text-anchor="end" font-size="11.5" fill="#866E5E">${tick}</text>
          `;
        })
        .join('')}
      <path d="${areaD}" fill="url(#trendFill)" />
      <path d="${lineD}" fill="none" stroke="#A84B28" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
      ${pts
        .map(
          (p) => `
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5" fill="#FFFDF9" stroke="#A84B28" stroke-width="3" />
          <text x="${p.x.toFixed(1)}" y="${(p.y - 10).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="#23160F">${p.val}</text>
          <text x="${p.x.toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="11.5" fill="#866E5E">${p.date}</text>
        `
        )
        .join('')}
    </svg>
  `;
}

export function renderProgressView(container, ctx) {
  const { state, onDeleteSession, onSaveSession, onNavigate, showToast } = ctx;

  let metricKey = 'total';
  let filterType = 'all'; // 'all' | 'photo' | 'video'
  let compareLeftId = null;
  let compareRightId = null;
  let openSession = null;

  const renderDetail = (record) => {
    const others = state.sessions.filter((s) => s.id !== record.id);
    const avg = others.length
      ? Math.round(others.reduce((a, s) => a + (s.metrics?.total || 0), 0) / others.length)
      : null;

    mountReportView(container, {
      record,
      allSessions: state.sessions,
      videoPlaybackUrl: null,
      fromHistory: true,
      avgBaseline: avg,
      autoSpeak: false,
      onBack: () => {
        openSession = null;
        renderMain();
      },
      onDelete: async (id) => {
        await onDeleteSession(id);
        openSession = null;
        showToast('已删除这条拉花记录');
        renderMain();
      },
      onUpdateRecord: async (updated) => {
        await onSaveSession(updated);
      },
      showToast
    });
  };

  const renderMain = () => {
    const sessions = state.sessions;
    const stats = computeStats(sessions);
    const level = getLevelForStats(stats.totalCups, stats.avgScore);
    const chronological = [...sessions].sort((a, b) => a.createdAt - b.createdAt);

    // Clean warm fresh-start state when 0 cups recorded yet
    if (sessions.length === 0) {
      container.innerHTML = `
        <div class="stack-lg" id="progress-root">
          <div class="row-between">
            <div>
              <h1 class="section-heading">我的成长轨迹</h1>
              <p class="section-sub">每一杯都在积累手感，回头看进步最明显</p>
            </div>
          </div>

          <section class="card card-warm stack-md" style="text-align:center;padding:38px 22px;" id="progress-empty-state">
            <div style="font-size:48px;line-height:1;">☕</div>
            <div class="stack-sm">
              <h2 class="section-heading" style="font-size:var(--text-xl);">拍下你的第一杯，开启拉花日记</h2>
              <p class="section-sub" style="max-width:340px;margin:0 auto;line-height:1.65;">
                每次拍完照片或视频都会自动记入这里，慢慢就能看到自己的前后对比、进步曲线，还能一键生成海报发微信分享。
              </p>
            </div>
            <div>
              <button type="button" class="btn btn-primary" id="btn-empty-go-capture">
                📸 去拍第一杯
              </button>
            </div>
          </section>
        </div>
      `;

      container.querySelector('#btn-empty-go-capture')?.addEventListener('click', () => {
        onNavigate('capture');
      });
      return;
    }

    if (chronological.length >= 2) {
      if (!compareLeftId || !sessions.some((s) => s.id === compareLeftId)) {
        compareLeftId = chronological[0].id;
      }
      if (!compareRightId || !sessions.some((s) => s.id === compareRightId)) {
        compareRightId = chronological[chronological.length - 1].id;
      }
    }

    const leftCup = sessions.find((s) => s.id === compareLeftId);
    const rightCup = sessions.find((s) => s.id === compareRightId);
    const compareDelta = leftCup && rightCup ? (rightCup.metrics?.total || 0) - (leftCup.metrics?.total || 0) : 0;

    const weeklyPct = Math.min(100, Math.round((stats.thisWeekCount / Math.max(1, state.settings.weeklyGoal)) * 100));
    const filtered = sessions.filter((s) => filterType === 'all' || s.type === filterType);

    container.innerHTML = `
      <div class="stack-lg" id="progress-root">
        <div class="row-between" style="align-items:flex-start;">
          <div>
            <h1 class="section-heading">我的成长轨迹</h1>
            <p class="section-sub">${level.badge} ${level.title} · ${level.desc}</p>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="btn-share-weekly" style="flex-shrink:0;">
            <span style="width:17px;height:17px;display:inline-flex;">${ICONS.share}</span>
            分享进步总结
          </button>
        </div>

        <!-- 4 Summary Stats -->
        <section class="stats-strip">
          <div class="stat-card">
            <div class="stat-value">${stats.totalCups}</div>
            <div class="stat-label">累计练习（杯）</div>
          </div>
          <div class="stat-card">
            <div class="stat-value" style="color:var(--accent);">${stats.streakDays}</div>
            <div class="stat-label">连续打卡（天）</div>
          </div>
          <div class="stat-card">
            <div class="stat-value" style="color:var(--sage);">${stats.bestScore || '--'}</div>
            <div class="stat-label">历史最高分</div>
          </div>
          <div class="stat-card">
            <div class="stat-value">${stats.avgScore || '--'}</div>
            <div class="stat-label">近期平均分</div>
          </div>
        </section>

        <!-- Weekly Habit Goal -->
        <section class="card stack-sm" style="padding:16px 20px;">
          <div class="row-between">
            <strong>本周打卡目标：${stats.thisWeekCount} / ${state.settings.weeklyGoal} 杯</strong>
            <span style="font-size:var(--text-sm);color:${weeklyPct >= 100 ? 'var(--sage)' : 'var(--accent)'};font-weight:700;">
              ${weeklyPct >= 100 ? '🎉 本周目标已达成！' : `还差 ${Math.max(0, state.settings.weeklyGoal - stats.thisWeekCount)} 杯`}
            </span>
          </div>
          <div class="progress-track" style="margin-top:4px;">
            <div class="progress-fill" style="width:${weeklyPct}%;${weeklyPct >= 100 ? 'background:var(--sage);' : ''}"></div>
          </div>
        </section>

        <!-- Before / After Visual Comparison ("看到成效") -->
        ${
          leftCup && rightCup
            ? `
          <section class="card card-warm stack-md" id="before-after-section">
            <div class="row-between">
              <div>
                <h2 class="section-heading" style="font-size:var(--text-lg);">看得见的进步 · 前后对比</h2>
                <p class="section-sub">把早期的那杯和最近这杯放在一起看，最有成就感</p>
              </div>
              <span class="delta-pill" style="${compareDelta < 0 ? 'background:var(--warn-soft);color:var(--warn);' : ''}">
                ${compareDelta >= 0 ? `进步 +${compareDelta} 分` : `相差 ${compareDelta} 分`}
              </span>
            </div>

            <div class="compare-grid">
              <div class="compare-cup">
                <img src="${leftCup.thumbDataUrl || leftCup.imageDataUrl}" alt="早期对比杯" />
                <div class="compare-meta stack-sm" style="gap:6px;">
                  <div class="row-between">
                    <strong>${leftCup.metrics.total} 分</strong>
                    <span style="font-size:var(--text-xs);color:var(--ink-muted);">${formatShortDate(leftCup.createdAt)}</span>
                  </div>
                  <select class="field-input" id="select-compare-left" style="min-height:38px;padding:4px 8px;font-size:var(--text-xs);" aria-label="选择左侧对比记录">
                    ${chronological
                      .map(
                        (s, i) => `
                      <option value="${s.id}" ${s.id === leftCup.id ? 'selected' : ''}>
                        第${i + 1}杯 · ${getPatternById(s.pattern).shortName} (${s.metrics.total}分)
                      </option>
                    `
                      )
                      .join('')}
                  </select>
                </div>
              </div>

              <div class="compare-cup">
                <img src="${rightCup.thumbDataUrl || rightCup.imageDataUrl}" alt="最新对比杯" />
                <div class="compare-meta stack-sm" style="gap:6px;">
                  <div class="row-between">
                    <strong style="color:var(--sage);">${rightCup.metrics.total} 分</strong>
                    <span style="font-size:var(--text-xs);color:var(--ink-muted);">${formatShortDate(rightCup.createdAt)}</span>
                  </div>
                  <select class="field-input" id="select-compare-right" style="min-height:38px;padding:4px 8px;font-size:var(--text-xs);" aria-label="选择右侧对比记录">
                    ${chronological
                      .map(
                        (s, i) => `
                      <option value="${s.id}" ${s.id === rightCup.id ? 'selected' : ''}>
                        第${i + 1}杯 · ${getPatternById(s.pattern).shortName} (${s.metrics.total}分)
                      </option>
                    `
                      )
                      .join('')}
                  </select>
                </div>
              </div>
            </div>
          </section>`
            : ''
        }

        <!-- Score Trend Line Chart -->
        <section class="card stack-sm">
          <div class="row-between">
            <h2 class="section-heading" style="font-size:var(--text-lg);">评分趋势曲线</h2>
            <div class="segmented" id="trend-metric-switch" style="flex-wrap:wrap;">
              <button type="button" data-mk="total" class="${metricKey === 'total' ? 'active' : ''}" style="padding:7px 11px;">总分</button>
              <button type="button" data-mk="definition" class="${metricKey === 'definition' ? 'active' : ''}" style="padding:7px 11px;">花型</button>
              <button type="button" data-mk="symmetry" class="${metricKey === 'symmetry' ? 'active' : ''}" style="padding:7px 11px;">对称</button>
              <button type="button" data-mk="contrast" class="${metricKey === 'contrast' ? 'active' : ''}" style="padding:7px 11px;">对比</button>
              <button type="button" data-mk="texture" class="${metricKey === 'texture' ? 'active' : ''}" style="padding:7px 11px;">奶泡</button>
            </div>
          </div>
          <div id="trend-chart-wrap">${renderTrendChartSvg(sessions, metricKey)}</div>
        </section>

        <!-- Full History Gallery -->
        <section class="stack-md">
          <div class="row-between">
            <h2 class="section-heading" style="font-size:var(--text-lg);">拉花成长相册（${filtered.length}）</h2>
            <div class="segmented">
              <button type="button" data-filter="all" class="${filterType === 'all' ? 'active' : ''}">全部</button>
              <button type="button" data-filter="photo" class="${filterType === 'photo' ? 'active' : ''}">照片</button>
              <button type="button" data-filter="video" class="${filterType === 'video' ? 'active' : ''}">视频</button>
            </div>
          </div>

          ${
            filtered.length === 0
              ? `
            <div class="card" style="text-align:center;padding:28px 18px;">
              <p style="margin:0;color:var(--ink-secondary);">这个分类下还没有记录哦。</p>
            </div>`
              : `
            <div class="history-grid">
              ${filtered
                .map((item) => {
                  const pat = getPatternById(item.pattern);
                  const hasVoiceAudio = Boolean(item.audioDataUrl);
                  return `
                  <button type="button" class="history-card" data-open-id="${item.id}" id="hist-${item.id}">
                    <div class="history-media">
                      <img src="${item.thumbDataUrl || item.imageDataUrl}" alt="${escapeHtml(pat.name)}" />
                      <span class="history-type-tag">${item.type === 'video' ? '🎥 视频' : '📸 照片'}</span>
                      <span class="history-score-tag">${item.metrics.total} 分</span>
                    </div>
                    <div class="history-body">
                      <div class="row-between">
                        <strong>${pat.icon} ${escapeHtml(pat.name)}</strong>
                        <span style="font-size:var(--text-xs);color:var(--ink-muted);">${formatDateTime(item.createdAt)}</span>
                      </div>
                      <div style="font-size:var(--text-xs);color:var(--ink-secondary);line-height:1.45;">
                        ${escapeHtml(item.coaching?.nextCupFocus || '')}
                      </div>
                      ${
                        hasVoiceAudio
                          ? `<div style="font-size:12px;color:var(--accent-deep);font-weight:600;margin-top:3px;">🎙️ 已录语音心得（${item.voiceDurationSec || 1}秒 · 点开收听）</div>`
                          : item.voiceTranscript
                          ? `<div style="font-size:12px;color:var(--accent-deep);margin-top:2px;">🎙️ “${escapeHtml(item.voiceTranscript)}”</div>`
                          : ''
                      }
                    </div>
                  </button>
                `;
                })
                .join('')}
            </div>`
          }
        </section>
      </div>
    `;

    bindEvents();
  };

  const bindEvents = () => {
    container.querySelector('#btn-share-weekly')?.addEventListener('click', () => {
      openShareModal({
        initialMode: 'weekly',
        sessions: state.sessions,
        showToast
      });
    });

    container.querySelector('#select-compare-left')?.addEventListener('change', (e) => {
      compareLeftId = e.target.value;
      renderMain();
    });

    container.querySelector('#select-compare-right')?.addEventListener('change', (e) => {
      compareRightId = e.target.value;
      renderMain();
    });

    container.querySelectorAll('#trend-metric-switch button').forEach((btn) => {
      btn.addEventListener('click', () => {
        metricKey = btn.dataset.mk;
        renderMain();
      });
    });

    container.querySelectorAll('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filterType = btn.dataset.filter;
        renderMain();
      });
    });

    container.querySelectorAll('[data-open-id]').forEach((card) => {
      card.addEventListener('click', () => {
        const rec = state.sessions.find((s) => s.id === card.dataset.openId);
        if (rec) {
          openSession = rec;
          renderDetail(rec);
        }
      });
    });
  };

  if (openSession) renderDetail(openSession);
  else renderMain();

  return () => {};
}
