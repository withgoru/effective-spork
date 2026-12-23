/**
 * 영수증 이미지 → 글자. 모두 기기 안에서 하고 이미지를 저장하거나 보내지 않는다.
 * 파일은 사용자가 영수증을 고를 때 처음 받는다(이 모듈도 그때 불러온다).
 */
import { asset } from '$app/paths';
import { createWorker } from 'tesseract.js';
import { relaxedSimd, simd } from 'wasm-feature-detect';

// service-worker.js의 OCR_CACHE와 같아야 한다
const CACHE = 'effective-spork-ocr';
const address = (file: string) => new URL(asset(`/${__OCR__.dir}/${file}` as Parameters<typeof asset>[0]), location.href).href;

export type Progress = { phase: 'download' | 'read'; ratio: number };

/** 이 기기에 필요한 파일을 미리 받아 캐시에 넣는다. 실패는 여기서 드러난다. */
async function download(onprogress: (p: Progress) => void, signal: AbortSignal) {
  const variant = (await relaxedSimd()) ? 'relaxedsimd-' : (await simd()) ? 'simd-' : '';
  const files = ['worker.min.js', `core/tesseract-core-${variant}lstm.wasm.js`, 'lang/kor.traineddata.gz', 'lang/eng.traineddata.gz'];
  // 캐시를 못 쓰는 환경에서도 인식은 되게 한다
  const cache = await globalThis.caches?.open(CACHE).catch(() => undefined);
  const missing = [];
  for (const file of files) if (!(await cache?.match(address(file), { ignoreVary: true }))) missing.push(file);
  const total = missing.reduce((sum, file) => sum + __OCR__.sizes[file], 0);
  let received = 0;
  for (const file of missing) {
    onprogress({ phase: 'download', ratio: received / total });
    const response = await fetch(address(file), { signal });
    if (!response.ok || !response.body) throw new Error(`${file}: ${response.status}`);
    const parts: BlobPart[] = [];
    // Safari는 스트림을 for await로 돌지 못하는 버전이 많다
    const reader = response.body.getReader();
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      parts.push(chunk.value);
      received += chunk.value.byteLength;
      onprogress({ phase: 'download', ratio: Math.min(1, received / total) });
    }
    const type = response.headers.get('content-type') ?? 'application/octet-stream';
    await cache?.put(address(file), new Response(new Blob(parts), { headers: { 'content-type': type } })).catch(() => {});
  }
}

/** 큰 사진은 줄이고(메모리), 작은 압축본은 키운다(인식률). */
async function prepare(image: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(image);
  const wanted = bitmap.width < 1000 ? 1200 : Math.min(bitmap.width, 1600);
  const scale = Math.min(wanted / bitmap.width, 3200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

export async function readText(image: Blob, onprogress: (p: Progress) => void, signal: AbortSignal): Promise<string> {
  const canvas = await prepare(image);
  await download(onprogress, signal);
  signal.throwIfAborted();
  onprogress({ phase: 'read', ratio: 0 });

  // tesseract.js는 언어 파일 실패 때 createWorker의 Promise를 끝내지 않으므로, 오류·취소·시간 초과를 따로 받는다
  let fail!: (e: unknown) => void;
  const failed = new Promise<never>((_, reject) => (fail = reject));
  const stop = () => fail(signal.reason);
  signal.addEventListener('abort', stop);
  const timer = setTimeout(() => fail(new Error('timeout')), 120_000);
  const creating = createWorker(['kor', 'eng'], 1, {
    workerPath: address('worker.min.js'),
    corePath: address('core'),
    langPath: address('lang'),
    // blob 주소의 worker는 서비스워커를 거치지 않는다
    workerBlobURL: false,
    // 파일은 위의 캐시에 있다. IndexedDB에 한 벌 더 두지 않는다.
    cacheMethod: 'none',
    logger: (m) => m.status === 'recognizing text' && onprogress({ phase: 'read', ratio: m.progress }),
    errorHandler: (e) => fail(new Error(String(e)))
  });
  try {
    const worker = await Promise.race([creating, failed]);
    return (await Promise.race([worker.recognize(canvas), failed])).data.text;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    // 메모리가 적은 휴대폰을 위해 매번 끝낸다
    creating.then((worker) => worker.terminate(), () => {});
  }
}
