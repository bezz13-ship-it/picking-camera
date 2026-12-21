'use strict';

const el = id => document.getElementById(id);
const params = new URLSearchParams(location.hash.slice(1));
const back = params.get('return') || '';
const usableBack = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(back);
const camera = el('camera');
const view = el('view');
const status = el('status');
const canvas = document.createElement('canvas');
const context = canvas.getContext('2d', {willReadFrequently: true});
const prompts = {from: 'короб откуда', article: 'пакетик с товаром', to: 'короб куда'};
let stream, timer, audio, field, reader, pending = false;

if (usableBack) {
  el('picking').href = back;
  el('picking').hidden = false;
}
for (const name of ['from', 'article', 'to', 'quantity']) {
  el(name).value = (params.get(name) || '').slice(0, 128);
}

function message(text, success = false) {
  status.hidden = !text;
  status.classList.toggle('success', success);
  status.textContent = text;
}

function stopCamera() {
  clearTimeout(timer);
  if (stream) stream.getTracks().forEach(track => track.stop());
  stream = null;
  camera.srcObject = null;
  view.hidden = true;
}

function unlockSound() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  try {
    audio ||= new Audio();
    audio.resume().catch(() => {});
  } catch {}
}

function beep() {
  if (!audio || audio.state !== 'running') return;
  const oscillator = audio.createOscillator(), gain = audio.createGain(), now = audio.currentTime;
  oscillator.frequency.value = 980;
  gain.gain.setValueAtTime(0.13, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.14);
}

function captureFrame() {
  if (!stream) return;
  if (camera.readyState >= 2 && camera.videoWidth && camera.videoHeight) {
    const width = Math.round(camera.videoWidth * 0.90);
    const height = Math.round(camera.videoHeight * 0.36);
    const scale = Math.min(1, 1200 / width);
    const outWidth = Math.round(width * scale), outHeight = Math.round(height * scale);
    if (canvas.width !== outWidth || canvas.height !== outHeight) {
      canvas.width = outWidth;
      canvas.height = outHeight;
    }
    context.drawImage(camera, (camera.videoWidth - width) / 2, (camera.videoHeight - height) / 2,
      width, height, 0, 0, outWidth, outHeight);
    try {
      const source = new ZXing.HTMLCanvasElementLuminanceSource(canvas);
      const code = reader.decodeWithState(new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source))).getText();
      if (code && code.length <= 128) {
        el(field).value = code;
        stopCamera();
        beep();
        message('✓ Считан ' + prompts[field] + ' · ' + code, true);
        return;
      }
    } catch (error) {
      if (!(error instanceof ZXing.NotFoundException || error instanceof ZXing.ChecksumException ||
          error instanceof ZXing.FormatException)) {
        stopCamera();
        message('Распознавание прервалось. Нажмите «Сканировать» ещё раз.');
        return;
      }
    }
  }
  timer = setTimeout(captureFrame, 170);
}

async function scan(name) {
  if (pending) return;
  stopCamera();
  unlockSound();
  if (!window.ZXing || !context || !navigator.mediaDevices?.getUserMedia) {
    message('Камера недоступна. Откройте страницу в Safari или Chrome.');
    return;
  }
  pending = true;
  field = name;
  message('Запрашиваю доступ к камере…');
  try {
    stream = await navigator.mediaDevices.getUserMedia({audio: false, video: {
      facingMode: {ideal: 'environment'}, width: {ideal: 1280}, height: {ideal: 720},
    }});
    camera.srcObject = stream;
    view.hidden = false;
    await camera.play();
    reader = new ZXing.MultiFormatReader();
    reader.setHints(new Map([[ZXing.DecodeHintType.TRY_HARDER, true]]));
    message('Наведите рамку на ' + prompts[name] + '.');
    view.scrollIntoView({block: 'nearest'});
    captureFrame();
  } catch (error) {
    stopCamera();
    message(error.name === 'NotAllowedError' ? 'Разрешите камеру для этой страницы в браузере.' :
      'Камера не запустилась. Попробуйте ещё раз или введите код.');
  } finally { pending = false; }
}

document.querySelectorAll('.scan').forEach(button => { button.onclick = () => scan(button.dataset.field); });
el('movement').onsubmit = event => {
  event.preventDefault();
  stopCamera();
  if (!usableBack) {
    message('Откройте «Перемещение» из рабочего подбора.');
    return;
  }
  const request = Object.fromEntries(new FormData(event.currentTarget).entries());
  request.id = crypto.randomUUID();
  const url = new URL(back);
  url.searchParams.set('mode', 'movement');
  url.hash = new URLSearchParams(request).toString();
  location.assign(url.href);
};
window.addEventListener('pagehide', stopCamera);
