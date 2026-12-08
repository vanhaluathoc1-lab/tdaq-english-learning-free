import { KokoroTTS } from 'kokoro-js';
import { env as hfEnv } from '@huggingface/transformers';

const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const ORT_VERSION = '1.22.0-dev.20250409-89f8206ba4';
const ALLOWED_VOICES = new Set([
  'af_heart', 'af_alloy', 'af_aoede', 'af_bella', 'af_jessica', 'af_kore',
  'af_nicole', 'af_nova', 'af_river', 'af_sarah', 'af_sky',
  'am_adam', 'am_echo', 'am_eric', 'am_fenrir', 'am_liam',
  'am_michael', 'am_onyx', 'am_puck', 'am_santa'
]);

// Cache model weights and ONNX WASM files in this browser profile.
// The WASM runtime is served from this site's own /ort/ directory (copied at build time),
// avoiding an extra runtime dependency on a third-party WASM CDN.
hfEnv.useBrowserCache = true;
hfEnv.useWasmCache = true;
hfEnv.cacheKey = 'tdaq-kokoro-us-model-v2';
hfEnv.logLevel = 40;
hfEnv.backends.onnx.wasm.wasmPaths = new URL(`../ort/${ORT_VERSION}/`, import.meta.url).href;
// Keep the ONNX runtime single-threaded for better compatibility with mobile Safari
// and hosts that do not enable cross-origin isolation / SharedArrayBuffer.
hfEnv.backends.onnx.wasm.numThreads = 1;

let tts = null;
let loadPromise = null;
let runtimeName = '';
let busy = false;
let pendingJob = null;
let latestJobId = 0;

function send(type, payload = {}) {
  self.postMessage({ type, ...payload });
}

function safeError(error) {
  const message = String(error?.message || error || 'Unknown error');
  return message.length > 500 ? message.slice(0, 500) : message;
}

function progressCallback(info) {
  if (!info || typeof info !== 'object') return;
  const progress = Number.isFinite(info.progress) ? Math.max(0, Math.min(100, info.progress)) : null;
  send('progress', {
    status: String(info.status || 'loading'),
    file: String(info.file || ''),
    progress,
    loaded: Number.isFinite(info.loaded) ? info.loaded : null,
    total: Number.isFinite(info.total) ? info.total : null
  });
}

async function loadWithDevice() {
  // The upstream Kokoro.js quick-start explicitly pairs its compact Q8 model with WASM.
  // This avoids the larger FP32 download recommended for WebGPU and gives a predictable
  // cross-browser path on desktop, Android and iOS.
  return KokoroTTS.from_pretrained(MODEL_ID, {
    dtype: 'q8',
    device: 'wasm',
    progress_callback: progressCallback
  });
}

async function ensureModel() {
  if (tts) return tts;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    send('status', { message: 'Đang tải mô hình giọng Mỹ lần đầu. Tệp mô hình chính khoảng 92,4 MB; các tài nguyên phụ có thể làm tổng dung lượng lớn hơn.' });
    send('status', { message: 'Đang khởi tạo Kokoro Q8 bằng WASM tương thích…' });
    tts = await loadWithDevice();
    runtimeName = 'WASM Q8';
    send('ready', { model: MODEL_ID, runtime: runtimeName });
    return tts;
  })();

  try {
    return await loadPromise;
  } finally {
    loadPromise = null;
  }
}

function splitText(text, maxLength = 190) {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if (normalized.length > 6000) throw new Error('TEXT_TOO_LONG');

  const sentences = normalized.match(/[^.!?]+[.!?]*/g) || [normalized];
  const chunks = [];
  let current = '';

  for (const rawSentence of sentences) {
    let sentence = rawSentence.trim();
    if (!sentence) continue;
    if (sentence.length <= maxLength) {
      const candidate = current ? `${current} ${sentence}` : sentence;
      if (candidate.length <= maxLength) current = candidate;
      else { if (current) chunks.push(current); current = sentence; }
      continue;
    }

    if (current) { chunks.push(current); current = ''; }
    while (sentence.length > maxLength) {
      let cut = sentence.lastIndexOf(' ', maxLength);
      if (cut < Math.floor(maxLength * 0.55)) cut = maxLength;
      chunks.push(sentence.slice(0, cut).trim());
      sentence = sentence.slice(cut).trim();
    }
    if (sentence) current = sentence;
  }

  if (current) chunks.push(current);
  return chunks.filter(Boolean);
}

async function runJob(job) {
  if (job.id !== latestJobId) return;
  const voice = ALLOWED_VOICES.has(job.voice) ? job.voice : 'af_heart';
  const speed = Math.max(0.7, Math.min(1.1, Number(job.speed) || 0.9));

  try {
    const model = await ensureModel();
    if (job.id !== latestJobId) return;

    const chunks = splitText(job.text);
    if (!chunks.length) throw new Error('EMPTY_TEXT');
    const blobs = [];

    for (let index = 0; index < chunks.length; index++) {
      if (job.id !== latestJobId) return;
      send('status', {
        message: chunks.length > 1
          ? `Đang tạo giọng Mỹ: đoạn ${index + 1}/${chunks.length}…`
          : 'Đang tạo giọng đọc Mỹ…'
      });
      const rawAudio = await model.generate(chunks[index], { voice, speed });
      if (job.id !== latestJobId) return;
      const blob = rawAudio?.toBlob?.();
      if (!(blob instanceof Blob) || blob.size < 100) throw new Error('AUDIO_EMPTY');
      blobs.push(blob);
    }

    if (job.id === latestJobId) {
      send('generated', { id: job.id, blobs, voice, runtime: runtimeName });
    }
  } catch (error) {
    if (job.id === latestJobId) {
      send('job-error', { id: job.id, error: safeError(error) });
    }
  }
}

async function processQueue() {
  if (busy) return;
  busy = true;
  try {
    while (pendingJob) {
      const job = pendingJob;
      pendingJob = null;
      await runJob(job);
    }
  } finally {
    busy = false;
    if (pendingJob) void processQueue();
  }
}

self.addEventListener('message', event => {
  const message = event.data || {};

  if (message.type === 'PRELOAD') {
    ensureModel().catch(error => send('load-error', { error: safeError(error) }));
    return;
  }

  if (message.type === 'CANCEL') {
    latestJobId = Math.max(latestJobId + 1, Number(message.id) || 0);
    pendingJob = null;
    send('cancelled');
    return;
  }

  if (message.type === 'SPEAK') {
    const id = Number(message.id);
    if (!Number.isFinite(id)) return;
    latestJobId = id;
    pendingJob = {
      id,
      text: String(message.text || ''),
      voice: String(message.voice || 'af_heart'),
      speed: Number(message.speed) || 0.9
    };
    void processQueue();
  }
});
