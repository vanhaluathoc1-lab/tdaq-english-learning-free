import TTSWorker from './tts.worker.js?worker';

const CACHE_DB = 'tdaq-kokoro-audio-v1';
const CACHE_STORE = 'generated';
const SPEECH_REQUEST_TIMEOUT_MS = 8 * 60 * 1000;
const MODEL_PRELOAD_TIMEOUT_MS = 8 * 60 * 1000;
const MEMORY_CACHE = new Map();
const pendingRequests = new Map();
let worker = null;
let requestId = 0;
let playbackToken = 0;
let activeSource = null;
let activePlaybackCancel = null;
let audioContext = null;
let modelReady = false;
let modelLoading = false;
let preloadPromise = null;
let dbPromise = null;
let nativeVoices = [];
let nativeVoiceListenerReady = false;

const statusNode = () => document.getElementById('audio-status');
const progressNode = () => document.getElementById('audio-progress');
const runtimeNode = () => document.getElementById('audio-runtime');

function setStatus(message, state = 'info') {
  const node = statusNode();
  if (node) {
    node.textContent = message;
    node.dataset.state = state;
  }
}

function setProgress(value) {
  const node = progressNode();
  if (!node) return;
  if (Number.isFinite(value)) {
    node.hidden = false;
    node.value = Math.max(0, Math.min(100, value));
  } else {
    node.hidden = true;
    node.removeAttribute('value');
  }
}

function getSettings() {
  const selector = document.getElementById('voice-preset-select');
  const voice = selector?.value || 'af_heart';
  const rate = Math.max(0.7, Math.min(1.1,
    Number.parseFloat(document.getElementById('rate-select')?.value) || 0.9));
  return { voice, rate, accent: 'us', languageCode: 'en-US', isMale: voice.startsWith('am_') };
}

function putMemoryCache(key, blobs) {
  MEMORY_CACHE.delete(key);
  MEMORY_CACHE.set(key, blobs);
  // Bound memory use; IndexedDB remains the persistent local cache.
  while (MEMORY_CACHE.size > 30) {
    const oldestKey = MEMORY_CACHE.keys().next().value;
    MEMORY_CACHE.delete(oldestKey);
  }
}

function getWorker() {
  if (worker) return worker;
  worker = new TTSWorker();
  worker.addEventListener('message', onWorkerMessage);
  worker.addEventListener('error', event => {
    setStatus('Không khởi chạy được bộ máy giọng Mỹ. Hãy tải lại trang hoặc thử trình duyệt mới hơn.', 'error');
    const error = new Error(event.message || 'WORKER_FAILED');
    rejectAllPending(error);
    if (preloadPromise) {
      clearTimeout(preloadPromise.timer);
      preloadPromise.reject(error);
      preloadPromise = null;
    }
    modelLoading = false;
    modelReady = false;
    try { worker?.terminate(); } catch (_) {}
    worker = null; // Allow a fresh worker to be created on the next attempt.
  });
  return worker;
}

function onWorkerMessage(event) {
  const message = event.data || {};
  if (message.type === 'status') {
    setStatus(message.message || 'Đang xử lý âm thanh…', 'info');
    return;
  }
  if (message.type === 'progress') {
    modelLoading = true;
    if (Number.isFinite(message.progress)) {
      setProgress(message.progress);
      setStatus(`Đang tải thành phần giọng Mỹ: ${Math.round(message.progress)}%`, 'info');
    } else if (message.status === 'done') {
      setProgress(100);
    }
    return;
  }
  if (message.type === 'ready') {
    modelReady = true;
    modelLoading = false;
    setProgress(100);
    if (runtimeNode()) runtimeNode().textContent = `Bộ máy: ${message.runtime || 'sẵn sàng'} · giọng Mỹ`;
    setStatus('✓ Bộ giọng Mỹ đã sẵn sàng trên thiết bị này.', 'success');
    if (preloadPromise) {
      clearTimeout(preloadPromise.timer);
      preloadPromise.resolve(true);
      preloadPromise = null;
    }
    return;
  }
  if (message.type === 'load-error') {
    modelLoading = false;
    setProgress(NaN);
    const error = new Error(message.error || 'MODEL_LOAD_FAILED');
    setStatus(humanError(error), 'error');
    if (preloadPromise) {
      clearTimeout(preloadPromise.timer);
      preloadPromise.reject(error);
      preloadPromise = null;
    }
    return;
  }
  if (message.type === 'generated') {
    const pending = pendingRequests.get(message.id);
    if (pending) {
      pendingRequests.delete(message.id);
      pending.resolve({ blobs: message.blobs || [], runtime: message.runtime || 'Kokoro' });
    }
    return;
  }
  if (message.type === 'job-error') {
    const pending = pendingRequests.get(message.id);
    if (pending) {
      pendingRequests.delete(message.id);
      pending.reject(new Error(message.error || 'TTS_GENERATION_FAILED'));
    }
    return;
  }
}

function rejectAllPending(error) {
  for (const pending of pendingRequests.values()) {
    clearTimeout(pending.timer);
    pending.reject(error);
  }
  pendingRequests.clear();
}

function openCacheDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise(resolve => {
    if (!('indexedDB' in window)) return resolve(null);
    const request = indexedDB.open(CACHE_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(CACHE_STORE)) {
        request.result.createObjectStore(CACHE_STORE, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
  return dbPromise;
}

function audioCacheKey(text, settings) {
  return `${settings.voice}|${settings.rate.toFixed(2)}|${text.toLocaleLowerCase('en-US').trim()}`;
}

async function getCachedAudio(key) {
  if (MEMORY_CACHE.has(key)) return MEMORY_CACHE.get(key);
  const db = await openCacheDB();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const request = db.transaction(CACHE_STORE, 'readonly').objectStore(CACHE_STORE).get(key);
      request.onsuccess = () => {
        const blobs = request.result?.blobs || null;
        if (blobs) putMemoryCache(key, blobs);
        resolve(blobs);
      };
      request.onerror = () => resolve(null);
    } catch (_) { resolve(null); }
  });
}

async function putCachedAudio(key, blobs) {
  putMemoryCache(key, blobs);
  const db = await openCacheDB();
  if (!db) return;
  await new Promise(resolve => {
    try {
      const transaction = db.transaction(CACHE_STORE, 'readwrite');
      transaction.objectStore(CACHE_STORE).put({ key, blobs, savedAt: Date.now() });
      transaction.oncomplete = transaction.onerror = transaction.onabort = () => resolve();
    } catch (_) { resolve(); }
  });
  trimAudioCache(db).catch(() => {});
}

async function trimAudioCache(db) {
  return new Promise(resolve => {
    try {
      const store = db.transaction(CACHE_STORE, 'readwrite').objectStore(CACHE_STORE);
      const items = [];
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          items.push({ key: cursor.key, savedAt: cursor.value?.savedAt || 0 });
          cursor.continue();
        } else {
          if (items.length > 120) {
            items.sort((a, b) => a.savedAt - b.savedAt);
            items.slice(0, items.length - 120).forEach(item => store.delete(item.key));
          }
          resolve();
        }
      };
      request.onerror = () => resolve();
    } catch (_) { resolve(); }
  });
}

function refreshNativeVoices() {
  try {
    const synth = window.speechSynthesis;
    nativeVoices = synth?.getVoices?.() || [];
  } catch (_) {
    nativeVoices = [];
  }
  return nativeVoices;
}

function initNativeVoiceSupport() {
  const synth = window.speechSynthesis;
  if (!synth || nativeVoiceListenerReady) return;
  nativeVoiceListenerReady = true;
  refreshNativeVoices();
  // Android/iOS often populate the voice list asynchronously.
  synth.addEventListener?.('voiceschanged', refreshNativeVoices);
}

function chooseNativeEnglishVoice() {
  const voices = refreshNativeVoices();
  const english = voices.filter(voice => /^en(?:-|$)/i.test(voice.lang || ''));
  if (!english.length) return null;
  const score = voice => {
    const lang = String(voice.lang || '').toLowerCase();
    const name = String(voice.name || '').toLowerCase();
    let value = 0;
    if (lang === 'en-us') value += 100;
    else if (lang.startsWith('en-')) value += 50;
    else value += 20;
    if (/natural|enhanced|premium|neural/.test(name)) value += 30;
    if (voice.default) value += 5;
    return value;
  };
  return english.sort((a, b) => score(b) - score(a))[0] || null;
}

function speakWithNativeFallback(text, settings, token) {
  return new Promise((resolve, reject) => {
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
      reject(new Error('SYSTEM_TTS_UNAVAILABLE'));
      return;
    }

    // Do not await voiceschanged here: on mobile, waiting can outlive the user's tap.
    const voice = chooseNativeEnglishVoice();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = voice?.lang || 'en-US';
    if (voice) utterance.voice = voice;
    utterance.rate = settings.rate;
    utterance.pitch = 1;
    utterance.volume = 1;

    let settled = false;
    const timeout = Math.min(120000, Math.max(15000, text.length * 220));
    const timer = setTimeout(() => finish(new Error('SYSTEM_TTS_TIMEOUT')), timeout);
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      utterance.onend = null;
      utterance.onerror = null;
      if (token !== playbackToken) return resolve(false);
      if (error) return reject(error);
      const voiceName = voice?.name || 'giọng mặc định của trình duyệt';
      const voiceLocale = voice?.lang || 'en-US (yêu cầu)';
      const isUS = /^en-US$/i.test(voice?.lang || '');
      if (runtimeNode()) runtimeNode().textContent = `Bộ máy: giọng hệ thống · ${voiceLocale}`;
      setStatus(
        isUS
          ? `✓ Giọng dự phòng Mỹ của thiết bị: ${voiceName}. Chất giọng tùy thiết bị.`
          : `✓ Giọng tiếng Anh dự phòng: ${voiceName} (${voiceLocale}). Không phải thiết bị nào cũng có giọng Mỹ.`,
        'warning'
      );
      resolve(true);
    };
    utterance.onend = () => finish();
    utterance.onerror = event => {
      if (event?.error === 'canceled' || event?.error === 'interrupted') {
        if (token !== playbackToken) return finish();
      }
      finish(new Error(`SYSTEM_TTS_${event?.error || 'FAILED'}`));
    };

    try {
      synth.cancel();
      const resumeResult = synth.resume?.();
      resumeResult?.catch?.(() => {});
      // Keep speak() as close as possible to the current user interaction.
      synth.speak(utterance);
    } catch (error) {
      finish(error);
    }
  });
}

function speakOnDeviceVoice(text, onDone) {
  const cleanText = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleanText) { if (typeof onDone === 'function') onDone(); return; }
  cancel();
  const token = playbackToken;
  setStatus('Đang thử giọng tiếng Anh có sẵn trên thiết bị…', 'info');
  speakWithNativeFallback(cleanText, getSettings(), token)
    .then(success => { if (token === playbackToken && typeof onDone === 'function') onDone(success); })
    .catch(error => {
      if (token !== playbackToken) return;
      setStatus('Thiết bị không phát được giọng tiếng Anh hệ thống: ' + String(error?.message || error), 'error');
      if (typeof onDone === 'function') onDone(false);
    });
}

function unlockAudioContext() {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return Promise.resolve(null);
    if (!audioContext || audioContext.state === 'closed') audioContext = new AudioContextClass();
    // Call resume synchronously from the original user gesture, before any async TTS work.
    if (audioContext.state === 'suspended') {
      return audioContext.resume().then(() => audioContext).catch(() => null);
    }
    return Promise.resolve(audioContext);
  } catch (_) { return Promise.resolve(null); }
}

function stopCurrentSource() {
  const cancelPlayback = activePlaybackCancel;
  activePlaybackCancel = null;
  if (cancelPlayback) {
    try { cancelPlayback(); } catch (_) {}
  }
  if (activeSource) {
    try { if (typeof activeSource.stop === 'function') activeSource.stop(0); } catch (_) {}
    try {
      if (typeof activeSource.pause === 'function') {
        activeSource.pause();
        activeSource.currentTime = 0;
      }
    } catch (_) {}
    try { activeSource.disconnect?.(); } catch (_) {}
    activeSource = null;
  }
}

function cancel() {
  playbackToken++;
  try { window.speechSynthesis?.cancel?.(); } catch (_) {}
  stopCurrentSource();
  const cancelId = ++requestId;
  if (worker) worker.postMessage({ type: 'CANCEL', id: cancelId });
  rejectAllPending(new Error('PLAYBACK_CANCELLED'));
}

async function playBlobs(blobs, token, context) {
  if (!Array.isArray(blobs) || !blobs.length) throw new Error('AUDIO_EMPTY');
  if (context) {
    if (context.state === 'suspended') await context.resume();
    for (const blob of blobs) {
      if (token !== playbackToken) return false;
      const arrayBuffer = await blob.arrayBuffer();
      const buffer = await context.decodeAudioData(arrayBuffer.slice(0));
      if (token !== playbackToken) return false;
      await new Promise((resolve, reject) => {
        const source = context.createBufferSource();
        activeSource = source;
        source.buffer = buffer;
        source.connect(context.destination);
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (activeSource === source) activeSource = null;
          if (activePlaybackCancel === cancelThis) activePlaybackCancel = null;
          try { source.disconnect(); } catch (_) {}
          resolve();
        };
        const cancelThis = () => {
          try { source.stop(0); } catch (_) {}
          finish();
        };
        activePlaybackCancel = cancelThis;
        source.onended = finish;
        try { source.start(0); } catch (error) { settled = true; activeSource = null; activePlaybackCancel = null; reject(error); }
      });
      if (token !== playbackToken) return false;
    }
    return true;
  }

  // Compatibility fallback for browsers without Web Audio or whose decoder failed.
  for (const blob of blobs) {
    if (token !== playbackToken) return false;
    const url = URL.createObjectURL(blob);
    try {
      await new Promise((resolve, reject) => {
        const audio = new Audio(url);
        activeSource = audio;
        let settled = false;
        const finish = (error = null) => {
          if (settled) return;
          settled = true;
          if (activeSource === audio) activeSource = null;
          if (activePlaybackCancel === cancelThis) activePlaybackCancel = null;
          if (error) reject(error); else resolve();
        };
        const cancelThis = () => {
          try { audio.pause(); audio.currentTime = 0; } catch (_) {}
          finish();
        };
        activePlaybackCancel = cancelThis;
        audio.onended = () => finish();
        audio.onerror = () => finish(new Error('AUDIO_PLAYBACK_FAILED'));
        const playPromise = audio.play();
        if (playPromise?.catch) playPromise.catch(error => finish(error));
      });
    } finally {
      URL.revokeObjectURL(url);
    }
    if (token !== playbackToken) return false;
  }
  return true;
}

function requestSpeech(text, settings) {
  const id = ++requestId;
  getWorker();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(id);
      const error = new Error('TTS_REQUEST_TIMEOUT');
      worker?.postMessage({ type: 'CANCEL', id: ++requestId });
      reject(error);
    }, SPEECH_REQUEST_TIMEOUT_MS);
    pendingRequests.set(id, {
      resolve: value => { clearTimeout(timer); resolve(value); },
      reject: error => { clearTimeout(timer); reject(error); },
      timer
    });
    try {
      worker.postMessage({
        type: 'SPEAK', id, text,
        voice: settings.voice,
        speed: settings.rate
      });
    } catch (error) {
      clearTimeout(timer);
      pendingRequests.delete(id);
      reject(error);
    }
  });
}

async function fetchStrictUSDictionaryAudio(text, token) {
  const word = String(text || '').trim();
  if (!/^[a-z][a-z'-]{0,39}$/i.test(word)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.toLowerCase())}`,
      { signal: controller.signal, headers: { Accept: 'application/json' } }
    );
    if (!response.ok || token !== playbackToken) return null;
    const entries = await response.json();
    const audioUrls = (entries || []).flatMap(entry => (entry.phonetics || [])
      .map(item => item?.audio)
      .filter(Boolean));

    // Only accept filenames that explicitly label the recording as US English.
    // Do not use the old unsafe fallback to the first audio URL (which may be UK/AU).
    const usUrl = audioUrls.find(value => {
      try {
        const pathname = new URL(value, location.href).pathname.toLowerCase();
        return /(?:-|_)us(?:[-_]?\d*)?\.mp3$/i.test(pathname) || /(?:-|_)en-us(?:[-_]?\d*)?\.mp3$/i.test(pathname);
      } catch (_) { return false; }
    });
    if (!usUrl || token !== playbackToken) return null;

    const audioController = new AbortController();
    const audioTimer = setTimeout(() => audioController.abort(), 10000);
    try {
      const audioResponse = await fetch(usUrl, { signal: audioController.signal });
      if (!audioResponse.ok || token !== playbackToken) return null;
      const blob = await audioResponse.blob();
      if (!blob.type.startsWith('audio/') || blob.size < 100) return null;
      return blob;
    } finally { clearTimeout(audioTimer); }
  } finally { clearTimeout(timer); }
}

function humanError(error) {
  const message = String(error?.message || error || '');
  if (message.includes('TEXT_TOO_LONG')) return 'Đoạn văn quá dài. Vui lòng chia thành các đoạn ngắn hơn.';
  if (message.includes('PLAYBACK_CANCELLED')) return 'Đã dừng phát âm thanh.';
  if (message.includes('TTS_REQUEST_TIMEOUT')) return 'Tạo giọng mất quá nhiều thời gian. Hãy kiểm tra mạng, tải mô hình trước bằng Wi-Fi rồi thử lại.';
  if (/wasm|simd|unsupported|not supported/i.test(message)) return 'Trình duyệt hoặc thiết bị chưa hỗ trợ cấu hình WASM cần thiết cho Kokoro. Ứng dụng đang thử giọng tiếng Anh có sẵn trên thiết bị.';
  if (/fetch|network|failed to load|HTTP|timeout/i.test(message)) {
    return 'Không tải được bộ máy giọng Mỹ. Kiểm tra Internet rồi chạm nghe lại; không cần tải tệp thủ công.';
  }
  if (/memory|allocation|out of memory/i.test(message)) {
    return 'Thiết bị thiếu bộ nhớ để chạy Kokoro. Hãy đóng bớt ứng dụng; hệ thống sẽ thử giọng tiếng Anh có sẵn nếu có.';
  }
  return 'Thiết bị hoặc trình duyệt chưa chạy được mô hình giọng Mỹ. Hãy cập nhật Chrome, Edge hoặc Safari rồi thử lại.';
}

async function speak(text, onDone) {
  const cleanText = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleanText) { if (typeof onDone === 'function') onDone(); return; }

  // Audio permission is unlocked during the click/tap, not after the model finishes.
  const audioUnlock = unlockAudioContext();
  cancel();
  const token = playbackToken;
  const settings = getSettings();
  const key = audioCacheKey(cleanText, settings);
  setProgress(NaN);
  setStatus('Đang chuẩn bị giọng Mỹ…', 'info');

  try {
    let blobs = await getCachedAudio(key);
    if (token !== playbackToken) return;
    let runtime = 'đã lưu trên thiết bị';
    if (!blobs) {
      const result = await requestSpeech(cleanText, settings);
      if (token !== playbackToken) return;
      blobs = result.blobs;
      runtime = result.runtime;
      await putCachedAudio(key, blobs);
    }
    if (token !== playbackToken) return;
    const context = await audioUnlock;
    let played = false;
    try {
      played = await playBlobs(blobs, token, context);
    } catch (webAudioError) {
      if (token !== playbackToken) return;
      console.warn('Web Audio playback failed; trying native audio element:', webAudioError);
      stopCurrentSource();
      played = await playBlobs(blobs, token, null);
    }
    if (!played || token !== playbackToken) return;
    setStatus(`✓ Giọng Mỹ ${settings.voice} · ${runtime}`, 'success');
    if (typeof onDone === 'function') onDone();
  } catch (error) {
    if (token !== playbackToken || error?.message === 'PLAYBACK_CANCELLED') return;
    console.warn('Kokoro TTS error:', error);

    // Cross-device fallback: prefer a declared en-US voice, otherwise use the
    // best English voice the platform exposes and label its actual locale.
    try {
      const spoken = await speakWithNativeFallback(cleanText, settings, token);
      if (spoken && token === playbackToken) {
        if (typeof onDone === 'function') onDone();
        return;
      }
    } catch (fallbackError) {
      console.info('Giọng tiếng Anh hệ thống không khả dụng:', fallbackError);
    }
    if (token !== playbackToken) return;

    // Last-resort fallback for a single word only. It is accepted only when the
    // dictionary audio filename explicitly says US; never take the first random accent.
    if (/^[a-z][a-z'-]{0,39}$/i.test(cleanText)) {
      try {
        const fallbackKey = `dictionary-us|${cleanText.toLowerCase()}`;
        let fallbackBlobs = await getCachedAudio(fallbackKey);
        if (!fallbackBlobs) {
          const fallbackBlob = await fetchStrictUSDictionaryAudio(cleanText, token);
          if (fallbackBlob) {
            fallbackBlobs = [fallbackBlob];
            await putCachedAudio(fallbackKey, fallbackBlobs);
          }
        }
        if (token !== playbackToken) return;
        if (fallbackBlobs?.length) {
          const playedFallback = await playBlobs(fallbackBlobs, token, null);
          if (playedFallback && token === playbackToken) {
            setStatus('✓ Audio từ điển có nhãn US · không phải giọng Kokoro đã chọn', 'success');
            if (typeof onDone === 'function') onDone();
            return;
          }
        }
      } catch (fallbackError) {
        if (token !== playbackToken) return;
        console.info('Không có audio từ điển US phù hợp:', fallbackError);
      }
    }

    setStatus(humanError(error), 'error');
    if (typeof onDone === 'function') onDone(false);
  }
}

async function requestPersistentStorage() {
  try {
    const storage = navigator.storage;
    if (!storage) return;
    // Ask the browser to keep model/audio cache where persistent storage is supported.
    // The browser may decline; the app must still work without this permission.
    if (typeof storage.persist === 'function') await storage.persist();
    if (typeof storage.estimate === 'function') {
      const estimate = await storage.estimate();
      const quota = Number(estimate?.quota) || 0;
      const usage = Number(estimate?.usage) || 0;
      if (quota > 0 && quota - usage < 180 * 1024 * 1024) {
        setStatus('Bộ nhớ trống của trình duyệt có thể thấp. Nên giải phóng dung lượng trước khi tải mô hình khoảng 90–120 MB.', 'warning');
      }
    }
  } catch (_) { /* Storage persistence is optional and browser-controlled. */ }
}

function preload() {
  if (modelReady) return Promise.resolve(true);
  if (preloadPromise) return preloadPromise.promise;
  try { getWorker(); }
  catch (error) {
    setStatus('Trình duyệt không tạo được Web Worker cho bộ máy giọng Mỹ. Hãy cập nhật trình duyệt rồi thử lại.', 'error');
    return Promise.reject(error);
  }
  modelLoading = true;
  setProgress(0);
  setStatus('Đang tự động chuẩn bị giọng Mỹ miễn phí lần đầu. Vui lòng chờ; không cần cài thêm gì.', 'info');
  let resolvePromise;
  let rejectPromise;
  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  const timer = setTimeout(() => {
    if (!preloadPromise) return;
    const pending = preloadPromise;
    preloadPromise = null;
    modelLoading = false;
    modelReady = false;
    const error = new Error('MODEL_LOAD_TIMEOUT');
    pending.reject(error);
    rejectAllPending(error);
    // Terminate a worker stuck in an old download so Retry starts with a clean worker.
    try { worker?.terminate(); } catch (_) {}
    worker = null;
    setStatus('Chưa tải xong bộ máy giọng đọc. Kiểm tra Internet rồi chạm nghe lại; ứng dụng sẽ tự thử lại.', 'error');
  }, MODEL_PRELOAD_TIMEOUT_MS);
  preloadPromise = {
    promise,
    resolve: resolvePromise,
    reject: rejectPromise,
    timer
  };
  void requestPersistentStorage();
  try { worker.postMessage({ type: 'PRELOAD' }); }
  catch (error) {
    clearTimeout(timer);
    preloadPromise = null;
    modelLoading = false;
    rejectPromise(error);
  }
  return promise;
}

function initVoiceControls() {
  const selector = document.getElementById('voice-preset-select');
  if (!selector) return;
  try {
    const saved = localStorage.getItem('tdaq_us_voice');
    if (saved && [...selector.options].some(option => option.value === saved)) selector.value = saved;
  } catch (_) {}
  selector.addEventListener('change', () => {
    cancel();
    try { localStorage.setItem('tdaq_us_voice', selector.value); } catch (_) {}
    setStatus(`Đã chọn giọng Mỹ ${selector.value}. Âm thanh mới sẽ dùng giọng này.`, 'info');
  });
}

window.TDAQKokoro = {
  speak,
  speakSystemFallback: speakOnDeviceVoice,
  cancel,
  preload,
  getVoiceSettings: getSettings,
  isModelReady: () => modelReady,
  isModelLoading: () => modelLoading
};
window.initializeKokoro = () => preload().catch(() => false);
window.cancelTDAQAudio = cancel;

function primeAudioFromGesture() {
  // A short, real interaction is the most portable point to resume media on mobile browsers.
  void unlockAudioContext();
  initNativeVoiceSupport();
}

document.addEventListener('pointerdown', primeAudioFromGesture, { capture: true, passive: true });
document.addEventListener('touchstart', primeAudioFromGesture, { capture: true, passive: true });
initNativeVoiceSupport();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initVoiceControls, { once: true });
} else {
  initVoiceControls();
}
