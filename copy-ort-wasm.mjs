import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { mkdir, copyFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const projectRoot = fileURLToPath(new URL('../', import.meta.url));

function resolveOrtEntry() {
  const candidates = [projectRoot];
  for (const packageName of ['@huggingface/transformers', 'kokoro-js']) {
    try { candidates.push(dirname(require.resolve(packageName))); }
    catch (_) { /* An ESM-only package may not expose a require condition. */ }
  }
  for (const candidate of candidates) {
    try { return require.resolve('onnxruntime-web', { paths: [candidate] }); }
    catch (_) { /* Try the next dependency resolution root. */ }
  }
  throw new Error('Không tìm thấy onnxruntime-web sau npm install. Hãy kiểm tra package-lock.json và dependency.');
}

const ortEntry = resolveOrtEntry();
const ortDist = dirname(ortEntry);
const projectPackage = JSON.parse(await readFile(join(projectRoot, 'package.json'), 'utf8'));
const ortVersion = projectPackage.dependencies?.['onnxruntime-web'];
if (!ortVersion) throw new Error('package.json phải khóa phiên bản onnxruntime-web trực tiếp.');
const destination = join(projectRoot, 'public', 'ort', ortVersion);
await mkdir(destination, { recursive: true });

// Transformers.js v3 default WASM build uses these two files. They are copied
// from the exact onnxruntime-web version installed by npm, not downloaded at runtime.
const requiredFiles = [
  'ort-wasm-simd-threaded.wasm',
  'ort-wasm-simd-threaded.mjs'
];

for (const filename of requiredFiles) {
  const source = join(ortDist, filename);
  const info = await stat(source).catch(() => null);
  if (!info?.isFile()) {
    throw new Error(`Thiếu tài nguyên ONNX Runtime: ${source}. Build bị dừng để tránh triển khai bản không có giọng đọc.`);
  }
  await copyFile(source, join(destination, filename));
  console.log(`Copied ${filename} (${(info.size / 1024 / 1024).toFixed(1)} MB)`);
}
