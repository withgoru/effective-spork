/**
 * 사진을 올리기 전에 줄인다. 새로 그려 JPEG로 만들므로 위치정보를 포함한 EXIF가 남지 않는다.
 * 긴 변 2000px까지. 세로로 긴 영수증 캡처의 글자가 뭉개지지 않게 가로는 720px 밑으로 줄이지 않는다.
 */
export const LONG_SIDE = 2000;
export const MIN_WIDTH = 720;
const MAX_AREA = 16_000_000; // iOS의 canvas 한도 안
const SAMPLE = 64;
const QUALITY = 0.85;

export function targetSize(width: number, height: number): [number, number] {
  const readable = Math.min(1, MIN_WIDTH / width);
  const wanted = Math.min(1, Math.max(LONG_SIDE / Math.max(width, height), readable));
  // 아주 긴 캡처는 canvas 한도보다 가로 720px이 먼저다. 그려지지 않으면 아래 확인에서 걸려 원본이 남는다.
  const scale = Math.max(Math.min(wanted, Math.sqrt(MAX_AREA / (width * height))), readable);
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

/**
 * 줄인 그림의 RGBA 표본이 원본의 것과 다르거나 한 색뿐이면 true. 메모리가 모자란 휴대폰의 canvas는
 * 오류 없이 빈 그림을 내놓는다. 정말 한 색인 사진도 걸리지만, 그때는 원본이 남고 보내지 않을 뿐이다.
 */
export function looksBroken(source: Uint8ClampedArray, output: Uint8ClampedArray): boolean {
  let low = 255, high = 0, difference = 0;
  for (let i = 0; i < output.length; i += 4) {
    const light = (output[i] * 3 + output[i + 1] * 6 + output[i + 2]) / 10;
    low = Math.min(low, light);
    high = Math.max(high, light);
    for (let c = 0; c < 3; c++) difference += Math.abs(output[i + c] - source[i + c]);
  }
  return high - low < 4 || difference / ((output.length / 4) * 3) > 24;
}

function sample(image: ImageBitmap): Uint8ClampedArray {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SAMPLE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('canvas');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, SAMPLE, SAMPLE);
  context.drawImage(image, 0, 0, SAMPLE, SAMPLE);
  return context.getImageData(0, 0, SAMPLE, SAMPLE).data;
}

/** 열 수 없는 그림이거나 만들지 못하면 던진다. */
export async function encode(image: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(image, { imageOrientation: 'from-image' });
  const canvas = document.createElement('canvas');
  try {
    [canvas.width, canvas.height] = targetSize(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas');
    // 투명한 부분은 JPEG에서 검게 된다
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
    if (blob?.type !== 'image/jpeg' || !blob.size) throw new Error('encode');
    // 압축본을 쓰기 전에, 열리고 원본과 같아 보이는지 확인한다
    const result = await createImageBitmap(blob);
    try {
      if (looksBroken(sample(bitmap), sample(result))) throw new Error('broken');
    } finally {
      result.close();
    }
    return blob;
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0; // iOS가 canvas 메모리를 늦게 돌려준다
  }
}
