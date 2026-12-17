import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../../utils/apiUtils', () => ({ getAuthHeaders: async () => ({ Authorization: 'Bearer t' }) }));

import { externalizeInlineImages, __resetInlineImageUploadCache, INLINE_IMAGE_MIN_CHARS } from '../engine/inlineImageUploader';

const bigImage = (seed: string) => `data:image/png;base64,${btoa(seed.repeat(INLINE_IMAGE_MIN_CHARS))}`;

describe('inlineImageUploader', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    __resetInlineImageUploadCache();
    fetchMock = vi.fn(async () => new Response('{"success":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('把大图换成地址，同一张图只上传一次，原对象不改', async () => {
    const a = bigImage('a');
    const snap = { shots: [{ img: a }, { img: a, small: 'data:image/png;base64,AAAA' }], master: { imageUrl: a } };
    const slim = await externalizeInlineImages('proj 1', snap);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/^\/api\/space\/storage\/local-upload\?key=projects%2Fproj_1%2Finline%2F[0-9a-f]{24}\.png$/);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer t');
    expect(slim.shots[0].img).toMatch(/^\/api\/space\/storage\/local-file\?key=/);
    expect(slim.master.imageUrl).toBe(slim.shots[0].img);
    expect(slim.shots[1].small).toBe('data:image/png;base64,AAAA');
    expect(snap.shots[0].img).toBe(a);

    // 第二次保存不再上传
    await externalizeInlineImages('proj 1', snap);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('上传失败时保留 base64，下次重试', async () => {
    fetchMock.mockResolvedValueOnce(new Response('x', { status: 500 }));
    const b = bigImage('b');
    const first = await externalizeInlineImages('p', { img: b });
    expect(first.img).toBe(b);
    const second = await externalizeInlineImages('p', { img: b });
    expect(second.img).toMatch(/local-file/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
