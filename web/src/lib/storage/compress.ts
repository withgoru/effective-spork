/**
 * 고른 사진은 먼저 원본을 저장하고(raw), 압축본으로 바꿔 저장한 뒤에야 보낼 수 있다.
 * 보내는 것은 언제나 저장해 둔 바이트라서, 다시 보내도 같다.
 */
import { db } from './db';
import { encode } from './encode';

/** 압축본이 저장돼 있으면 true. 실패하면 원본이 그대로 남는다. */
export async function compressPhoto(id: string): Promise<boolean> {
  try {
    const [photo, file] = await Promise.all([db.photos.get(id), db.files.get(id)]);
    if (!photo?.raw || photo.deleted || !file) return true;
    // 압축은 트랜잭션 밖에서 끝낸다
    const data = await (await encode(new Blob([file.data], { type: photo.type }))).arrayBuffer();
    await db.transaction('rw', db.photos, db.files, async () => {
      const now = await db.photos.get(id);
      // 그사이 지웠거나 다른 창이 먼저 바꿨다
      if (!now?.raw || now.deleted) return;
      const { raw, ...rest } = now;
      await db.files.put({ id, data });
      await db.photos.put({ ...rest, type: 'image/jpeg', size: data.byteLength, name: `${now.name.replace(/\.[^.]*$/, '')}.jpg` });
    });
    return true;
  } catch {
    return false;
  }
}

/** 압축하기 전에 앱이 꺼진 사진 */
export async function compressPending(): Promise<void> {
  const rows = await db.photos.filter((p) => !!p.raw && !p.deleted).toArray();
  for (const { id } of rows) await compressPhoto(id);
}
