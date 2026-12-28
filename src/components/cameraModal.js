import { detectEnvironment } from '../core/env.js';
import { ICONS } from './icons.js';

/**
 * Live WebRTC camera viewfinder modal with circular cup guide.
 * Automatically detects non-HTTPS / embedded iframe / permission denial
 * and offers immediate working fallback buttons (native system camera/album or demo run).
 */
export function openLiveCameraModal({ mode = 'photo', onCapturePhoto, onCaptureVideo, onFallbackDemo }) {
  const env = detectEnvironment();
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.id = 'live-camera-modal';

  const acceptAttr = mode === 'photo' ? 'image/*' : 'video/*';
  const fallbackFileLabel = mode === 'photo' ? '改用系统拍照 / 选照片' : '改用系统录像 / 选视频';
  const fallbackDemoLabel = mode === 'photo' ? '先用示范杯照片测试流程' : '先用 9 秒示范视频测试流程';

  backdrop.innerHTML = `
    <div class="modal-panel stack-md">
      <div class="row-between">
        <strong style="font-size:var(--text-lg);font-family:var(--font-serif);">
          ${mode === 'photo' ? '📸 对准圆圈俯拍拉花' : '🎥 录制拉花动作视频'}
        </strong>
        <button type="button" class="btn btn-secondary btn-sm" id="cam-close">关闭</button>
      </div>

      <div class="camera-viewfinder" id="cam-viewfinder-wrap">
        <video id="cam-stream-video" autoplay playsinline muted></video>
        <div class="cup-guide-ring"></div>
      </div>

      <p id="cam-hint" style="margin:0;text-align:center;font-size:var(--text-sm);color:var(--ink-secondary);line-height:1.55;">
        ${
          mode === 'photo'
            ? '把咖啡杯放进虚线圆圈中间，光线充足、正上方俯拍最准确。'
            : '点开始录像后就可以拉花，建议录制 8~20 秒，完成后点停止即可自动分析。'
        }
      </p>

      <div class="stack-sm" id="cam-controls">
        <button type="button" class="btn btn-primary btn-block" id="cam-action-btn">
          <span style="width:20px;height:20px;display:inline-flex;">${mode === 'photo' ? ICONS.camera : ICONS.video}</span>
          <span id="cam-action-label">${mode === 'photo' ? '拍下这一杯' : '开始录像'}</span>
        </button>

        <div id="cam-fallback-box" style="display:none;" class="stack-sm">
          <label class="btn btn-primary btn-block file-btn-label" id="cam-fallback-file-label">
            <input type="file" id="cam-fallback-file-input" accept="${acceptAttr}" class="file-overlay-input" />
            <span>${fallbackFileLabel}</span>
          </label>
          <button type="button" class="btn btn-outline btn-block" id="cam-fallback-demo-btn">
            ${fallbackDemoLabel}
          </button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const viewfinderWrap = backdrop.querySelector('#cam-viewfinder-wrap');
  const videoEl = backdrop.querySelector('#cam-stream-video');
  const hintEl = backdrop.querySelector('#cam-hint');
  const actionBtn = backdrop.querySelector('#cam-action-btn');
  const actionLabel = backdrop.querySelector('#cam-action-label');
  const fallbackBox = backdrop.querySelector('#cam-fallback-box');

  let stream = null;
  let mediaRecorder = null;
  let chunks = [];
  let timerId = null;
  let seconds = 0;

  const cleanup = () => {
    if (timerId) clearInterval(timerId);
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try {
        mediaRecorder.stop();
      } catch {}
    }
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
    }
    backdrop.remove();
  };

  const showFallback = (reasonText) => {
    if (viewfinderWrap) viewfinderWrap.style.display = 'none';
    if (actionBtn) actionBtn.style.display = 'none';
    if (fallbackBox) fallbackBox.style.display = 'flex';
    hintEl.innerHTML = reasonText;
  };

  backdrop.querySelector('#cam-close').addEventListener('click', cleanup);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) cleanup();
  });

  backdrop.querySelector('#cam-fallback-file-input')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    cleanup();
    if (mode === 'photo') {
      onCapturePhoto?.(file);
    } else {
      onCaptureVideo?.(file);
    }
  });

  backdrop.querySelector('#cam-fallback-demo-btn')?.addEventListener('click', () => {
    cleanup();
    onFallbackDemo?.();
  });

  if (env.isIframe) {
    showFallback(
      '<strong>当前处于内嵌预览窗口</strong>，浏览器安全限制会禁止向预览框开放实时摄像头。<br/>请点下方按钮调用系统相册/相机，或在正式手机 HTTPS 网页中打开即可使用框线实时相机！'
    );
    return;
  }

  if (!env.isSecureContext) {
    showFallback(
      '<strong>当前为普通 HTTP 链接</strong>，安卓/苹果浏览器仅允许在 <strong>HTTPS 安全网址</strong>下开启网页实时摄像头。<br/>您现在仍可直接点下方按钮调用系统相机/相册，体验完整分析流程：'
    );
    return;
  }

  if (!env.hasGetUserMedia) {
    showFallback(
      '当前浏览器未开放网页实时相机接口，请直接点下方按钮使用系统拍照或相册选图：'
    );
    return;
  }

  navigator.mediaDevices
    .getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 }, height: { ideal: 960 } },
      audio: false
    })
    .then((s) => {
      stream = s;
      videoEl.srcObject = s;
    })
    .catch((err) => {
      const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
      showFallback(
        denied
          ? '未获得相机权限（可在浏览器地址栏左侧重新允许相机）。您也可以直接改用系统拍照或相册选图：'
          : '未检测到可用摄像头。您可以直接点下方按钮从相册选择照片/视频，或用示范杯试跑：'
      );
    });

  actionBtn.addEventListener('click', () => {
    if (!stream) return;
    if (mode === 'photo') {
      const c = document.createElement('canvas');
      const side = Math.min(videoEl.videoWidth || 640, videoEl.videoHeight || 640);
      c.width = side;
      c.height = side;
      const sx = ((videoEl.videoWidth || side) - side) / 2;
      const sy = ((videoEl.videoHeight || side) - side) / 2;
      c.getContext('2d').drawImage(videoEl, sx, sy, side, side, 0, 0, side, side);
      const dataUrl = c.toDataURL('image/jpeg', 0.9);
      cleanup();
      onCapturePhoto?.(dataUrl);
    } else {
      if (!mediaRecorder || mediaRecorder.state === 'inactive') {
        if (typeof MediaRecorder === 'undefined') {
          showFallback('当前手机浏览器不支持网页直接录像，请点下方按钮直接调用手机系统录像：');
          return;
        }
        chunks = [];
        seconds = 0;
        const mime = MediaRecorder.isTypeSupported('video/mp4')
          ? 'video/mp4'
          : MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
          ? 'video/webm;codecs=vp8'
          : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : '';
        mediaRecorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        mediaRecorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };
        mediaRecorder.onstop = () => {
          const blob = new Blob(chunks, { type: mediaRecorder.mimeType || 'video/webm' });
          cleanup();
          onCaptureVideo?.(blob);
        };
        mediaRecorder.start();
        actionBtn.className = 'btn btn-danger-soft btn-block';
        actionLabel.textContent = '正在录像 0s · 点此结束并分析';
        timerId = setInterval(() => {
          seconds++;
          actionLabel.textContent = `正在录像 ${seconds}s · 点此结束并分析`;
          if (seconds >= 30) {
            mediaRecorder.stop();
          }
        }, 1000);
      } else {
        mediaRecorder.stop();
      }
    }
  });
}
