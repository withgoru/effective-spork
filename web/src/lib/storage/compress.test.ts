import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { survey } from '../survey/schema';
import { compressPending, compressPhoto } from './compress';
import { addPhoto, createEvaluation, db, removePhoto } from './db';
import { encode, targetSize } from './encode';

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

it('keeps the original until a compressed copy is stored, then replaces it once', async () => {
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
  expect(Math.max(...targetSize(1000, 20000))).toBe(4096);
});
