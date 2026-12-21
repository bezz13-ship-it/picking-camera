'use strict';

const byId = id => document.getElementById(id);
const camera = byId('camera');
const view = byId('view');
const status = byId('status');
const activate = byId('activate');
const soundButton = byId('enable-sound');
const returnButton = byId('return');
const params = new URLSearchParams(location.hash.slice(1));
const parentOrigin = params.get('origin') || '';
const state = params.get('state') || '';
const picker = /^https:\/\/(?:script\.google\.com|[a-z0-9-]+-script\.googleusercontent\.com|script\.googleusercontent\.com)$/.test(parentOrigin)
  && /^[a-f0-9-]{36}$/.test(state) ? window.opener : null;
const returnUrl = params.get('return') || '';
const canReturn = /^https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_-]+\/(?:exec|dev)$/.test(returnUrl)
  && /^[a-f0-9-]{36}$/.test(state);
let returnTimer;

const canvas = document.createElement('canvas');
const context = canvas.getContext('2d', { willReadFrequently: true });

let stream, scanTimer, sendTimer, audio, reader;
let opening = false;
let finished = false;
let audioSignal = false;
let result = null;

function stopCamera() {
  clearTimeout(scanTimer);
  if (stream) stream.getTracks().forEach(track => track.stop());
  stream = null;
  camera.srcObject = null;
}

function enableAudio() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  try {
    audio ||= new Audio();
    audio.resume().then(() => { soundButton.hidden = true; }).catch(() => {});
  } catch {}
}

function beep() {
  if (!audio || audio.state !== 'running') return false;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  const now = audio.currentTime;
  oscillator.frequency.value = 980;
  gain.gain.setValueAtTime(0.13, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.14);
  return true;
}

function sendResult() {
  if (picker && !picker.closed && result) {
    picker.postMessage({ type: 'picking-barcode', state, code: result, beeped: audioSignal }, parentOrigin);
  }
}

function goBack() {
  if (!canReturn) return;
  clearInterval(sendTimer);
  clearTimeout(returnTimer);
  const url = new URL(returnUrl);
  if (params.get('preview') === '1') url.searchParams.set('preview', '1');
  url.hash = new URLSearchParams({ scan: state, code: result, card: params.get('card') || '',
    beeped: audioSignal ? '1' : '0' }).toString();
  location.replace(url.href);
}

function showResult(code) {
  if (finished) return;
  finished = true;
  stopCamera();
  view.classList.add('read');
  view.hidden = true;
  result = code;
  byId('code').textContent = code;
  byId('code').hidden = false;
  status.classList.add('success');
  status.textContent = '✓ Штрихкод прочитан';
  soundButton.hidden = true;
  audioSignal = beep();
  returnButton.hidden = !picker && !canReturn;
  if (picker) {
    sendResult();
    sendTimer = setInterval(sendResult, 350);
  }
  if (canReturn) returnTimer = setTimeout(goBack, picker ? 1800 : 650);
}

function detectBarcode() {
  if (!stream || finished) return;
  if (camera.readyState >= 2 && camera.videoWidth && camera.videoHeight) {
    const width = Math.round(camera.videoWidth * 0.90);
    const height = Math.round(camera.videoHeight * 0.36);
    const scale = Math.min(1, 1200 / width);
    const outWidth = Math.round(width * scale);
    const outHeight = Math.round(height * scale);
    if (canvas.width !== outWidth || canvas.height !== outHeight) {
      canvas.width = outWidth;
      canvas.height = outHeight;
    }
    context.drawImage(camera, (camera.videoWidth - width) / 2, (camera.videoHeight - height) / 2,
      width, height, 0, 0, outWidth, outHeight);
    const source = new ZXing.HTMLCanvasElementLuminanceSource(canvas);
    try {
      const code = reader.decodeWithState(new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source))).getText();
      if (code && code.length <= 512) {
        showResult(code);
        return;
      }
    } catch (error) {
      if (!(error instanceof ZXing.NotFoundException || error instanceof ZXing.ChecksumException
          || error instanceof ZXing.FormatException)) {
        stopCamera();
        status.textContent = 'Распознавание прервалось. Включи камеру ещё раз.';
        activate.hidden = false;
        return;
      }
    }
  }
  scanTimer = setTimeout(detectBarcode, 170);
}

function scanError(error) {
  if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
    return 'Разреши камеру для этой страницы в браузере и нажми «Включить камеру».';
  }
  if (error.name === 'NotFoundError') return 'Камера на этом устройстве не найдена.';
  if (error.name === 'NotReadableError') return 'Камера занята. Закрой приложение с камерой и попробуй снова.';
  return 'Камеру не удалось запустить. Попробуй ещё раз.';
}

async function startCamera() {
  if (opening || stream || finished) return;
  if (!window.ZXing || !context || !navigator.mediaDevices?.getUserMedia) {
    status.textContent = 'Камера недоступна на этой странице. Открой её в Safari или Chrome.';
    return;
  }
  opening = true;
  activate.hidden = true;
  status.textContent = 'Запрашиваю доступ к камере…';
  try {
    const video = { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } };
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video });
    camera.srcObject = stream;
    await camera.play();
    const hints = new Map([[ZXing.DecodeHintType.TRY_HARDER, true]]);
    reader = new ZXing.MultiFormatReader();
    reader.setHints(hints);
    view.hidden = false;
    soundButton.hidden = !audio || audio.state === 'running';
    status.textContent = 'Наведи рамку на один штрихкод.';
    detectBarcode();
  } catch (error) {
    stopCamera();
    view.hidden = true;
    status.textContent = scanError(error);
    activate.hidden = false;
  } finally {
    opening = false;
  }
}

window.addEventListener('message', event => {
  if (event.source !== picker || event.origin !== parentOrigin || event.data?.type !== 'picking-barcode-received'
      || event.data.state !== state || !result) return;
  clearInterval(sendTimer);
  clearTimeout(returnTimer);
  setTimeout(() => window.close(), 550);
});

activate.onclick = () => { enableAudio(); startCamera(); };
soundButton.onclick = enableAudio;
returnButton.onclick = () => { if (canReturn) goBack(); else { sendResult(); window.close(); } };
window.addEventListener('pagehide', () => { clearInterval(sendTimer); clearTimeout(returnTimer); stopCamera(); });
enableAudio();
startCamera();
