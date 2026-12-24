import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { survey } from '../survey/schema';
import { compressPending, compressPhoto } from './compress';
import { addPhoto, createEvaluation, db, removePhoto } from './db';
import { encode, looksBroken, targetSize } from './encode';

vi.mock('./encode', async (original) => ({ ...(await original<typeof import('./encode')>()), encode: vi.fn() }));
const png = () => new File([new Uint8Array([1, 2, 3, 4, 5])], 'shot.PNG', { type: 'image/png' });
const bytes = async (id: string) => [...new Uint8Array((await db.files.get(id))!.data)];
let id: string;

beforeEach(async () => {
  await db.delete();
  await db.open();
  id = await createEvaluation(survey);
  vi.mocked(encode).mockReset();
});

it('stores the compressed copy next to the original, once', async () => {
  const photo = await addPhoto(id, 'end', 'ticket-photo', png());
  vi.mocked(encode).mockRejectedValue(new Error('cannot decode'));
  expect(await compressPhoto(photo)).toBe(false);
  expect([await bytes(photo), (await db.photos.get(photo))!.raw]).toEqual([[1, 2, 3, 4, 5], 1]);

  vi.mocked(encode).mockResolvedValue(new Blob([new Uint8Array([9, 9])], { type: 'image/jpeg' }));
  await compressPending();
  expect(await db.photos.get(photo)).toMatchObject({ name: 'shot.jpg', type: 'image/jpeg', size: 2 });
  expect([await bytes(photo), (await db.photos.get(photo))!.raw]).toEqual([[9, 9], undefined]);
  await compressPhoto(photo);
  expect(encode).toHaveBeenCalledTimes(2);
  expect([...new Uint8Array((await db.files.get(photo))!.original!)]).toEqual([1, 2, 3, 4, 5]);
  await removePhoto(photo);
  expect(await db.files.count()).toBe(0);
});

it('does not bring back a photo deleted while it was being compressed', async () => {
  const photo = await addPhoto(id, 'end', 'ticket-photo', png());
  vi.mocked(encode).mockImplementation(async () => {
    await removePhoto(photo);
    return new Blob([new Uint8Array([9])], { type: 'image/jpeg' });
  });
  await compressPhoto(photo);
  expect([await db.files.count(), (await db.photos.get(photo))!.deleted]).toEqual([0, 1]);
});

it('limits the long side but keeps a tall receipt capture readable', () => {
  expect(targetSize(4032, 3024)).toEqual([2000, 1500]);
  expect(targetSize(1170, 2532)).toEqual([924, 2000]);
  expect(targetSize(1080, 4320)).toEqual([720, 2880]);
  expect(targetSize(500, 400)).toEqual([500, 400]);
  expect(targetSize(1080, 12000)).toEqual([720, 8000]);
  expect(targetSize(6000, 6000)).toEqual([2000, 2000]);
  expect(targetSize(700, 30000)).toEqual([700, 30000]);
});

it('rejects a blank or different-looking result', () => {
  const pixels = (...grey: number[]) => new Uint8ClampedArray(grey.flatMap((g) => [g, g, g, 255]));
  const picture = pixels(10, 200, 90, 250);
  expect(looksBroken(picture, pixels(12, 198, 92, 249))).toBe(false);
  expect(looksBroken(picture, pixels(255, 255, 255, 255))).toBe(true);
  expect(looksBroken(picture, pixels(0, 0, 0, 0))).toBe(true);
  expect(looksBroken(picture, pixels(250, 90, 200, 10))).toBe(true);
});
