/**
 * Runtime environment capability detector.
 * Accounts for Antigravity preview iframe, Android Chrome/Huawei/Xiaomi, iOS Safari,
 * WeChat built-in browser (MicroMessenger), and HTTP vs HTTPS differences.
 */
export function detectEnvironment() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const isSecureContext = Boolean(typeof window !== 'undefined' && window.isSecureContext);
  const isWeChat = /MicroMessenger/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isMobile = isIOS || isAndroid || /Mobile/i.test(ua);
  const isStandalonePWA =
    Boolean(window.matchMedia?.('(display-mode: standalone)').matches) ||
    Boolean(window.navigator?.standalone);

  const hasGetUserMedia = Boolean(
    isSecureContext && navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function'
  );
  const hasMediaRecorder = typeof window !== 'undefined' && typeof window.MediaRecorder === 'function';
  const hasTTS = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const hasSTT = typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  const hasIndexedDB = typeof window !== 'undefined' && 'indexedDB' in window;

  let envName = '桌面浏览器';
  if (isIframe) envName = '内嵌预览窗口';
  else if (isWeChat) envName = '微信内置浏览器';
  else if (isStandalonePWA) envName = isIOS ? 'iPhone 桌面应用' : '安卓桌面应用 (PWA)';
  else if (isAndroid) envName = '安卓手机浏览器';
  else if (isIOS) envName = 'iPhone Safari 浏览器';

  const warnings = [];
  if (isIframe) {
    warnings.push({
      level: 'info',
      title: '当前处于内嵌预览窗口',
      detail: '内嵌预览环境可能会限制系统文件选择器或实时摄像头。如果点拍照没弹窗，请直接体验下方示范杯，或在正式手机 HTTPS 链接中打开使用全部相机功能。'
    });
  } else if (isWeChat) {
    warnings.push({
      level: 'warn',
      title: '检测到在微信里打开',
      detail: '微信内可以正常拍照选图和看进步，但无法添加到手机桌面，且语音播报可能受限。点右上角「···」→「在浏览器中打开」体验最完整！'
    });
  } else if (!isSecureContext) {
    warnings.push({
      level: 'warn',
      title: '当前是普通 HTTP 链接（非 HTTPS）',
      detail: '浏览器安全策略下，非 HTTPS 网址无法开启「网页框线相机」和「网页录音」，但「拍拉花成品 / 选相册」和本地评分都可以正常用！正式部署到 HTTPS 后全部功能自动解锁。'
    });
  }

  return {
    envName,
    isIframe,
    isSecureContext,
    isWeChat,
    isIOS,
    isAndroid,
    isMobile,
    isStandalonePWA,
    hasGetUserMedia,
    hasMediaRecorder,
    hasTTS,
    hasSTT,
    hasIndexedDB,
    warnings
  };
}
