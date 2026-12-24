/**
 * 사진을 올리기 전에 줄인다. 새로 그려 JPEG로 만들므로 위치정보를 포함한 EXIF가 남지 않는다.
 * 긴 변 2000px까지. 세로로 긴 영수증 캡처의 글자가 뭉개지지 않게 가로는 720px 밑으로 줄이지 않는다.
 */
export const LONG_SIDE = 2000;
export const MIN_WIDTH = 720;
const MAX_SIDE = 4096; // iOS의 canvas 한도 안
const QUALITY = 0.85;

export function targetSize(width: number, height: number): [number, number] {
  const long = Math.max(width, height);
  const scale = Math.min(1, Math.max(LONG_SIDE / long, MIN_WIDTH / width), MAX_SIDE / long);
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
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
    // 원본을 바꾸기 전에 결과가 열리는지 확인한다
    (await createImageBitmap(blob)).close();
    return blob;
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0; // iOS가 canvas 메모리를 늦게 돌려준다
  }
}
