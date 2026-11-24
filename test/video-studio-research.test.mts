import assert from 'node:assert/strict';
import { test } from 'node:test';
import { api } from '../apps/video-studio/dist/http.mjs';
import { findVideos, report, xiaohongshuVideoUrl } from '../apps/video-studio/dist/trend-research.mjs';

test('Video Studio searches six platforms and cites their comments using the direct providers', async (t) => {
  const previousAdapter = api.defaults.adapter;
  const previousGemini = process.env.GEMINI_API_KEY;
  const previousTikHub = process.env.TIKHUB_API_KEY;
  process.env.GEMINI_API_KEY = 'fake-gemini-key';
  process.env.TIKHUB_API_KEY = 'fake-tikhub-key';
  t.after(() => {
    api.defaults.adapter = previousAdapter;
    if (previousGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGemini;
    if (previousTikHub === undefined) delete process.env.TIKHUB_API_KEY;
    else process.env.TIKHUB_API_KEY = previousTikHub;
  });

  const timestamp = Date.now() - 86_400_000;
  const seconds = Math.floor(timestamp / 1000);
  const topic = 'máy lọc nước';
  const noteId = '697c0eee000000000a03c308';
  const video = (id: string, desc: string, views: number) => ({
    aweme_id: id, desc, create_time: seconds, author: { unique_id: 'test' }, statistics: { play_count: views },
  });
  const searches = {
    '/api/v1/tiktok/web/fetch_search_video': { data: [
      { aweme_info: video('1', `${topic} gia đình`, 100) },
      { aweme_info: video('2', 'lọc nước gia đình', 9000) },
    ] },
    '/api/v1/youtube/web_v2/get_general_search_v2': { videos: [{ video_id: 'youtube1', title: topic, view_count_text: '2.5K views', published_time: '1 day ago' }] },
    '/api/v1/instagram/v2/search_reels': { items: [{ code: 'reel1', caption: { text: topic }, taken_at: seconds, play_count: 400 }] },
    '/api/v1/douyin/search/fetch_video_search_v1': { data: [{ aweme_info: video('3', '净水器', 800) }] },
    '/api/v1/kuaishou/app/search_video_v2': { mixFeeds: [{ feed: { photo_id: 'kuaishou1', caption: '净水器', timestamp, view_count: 700 } }] },
    '/api/v1/xiaohongshu/app_v2/search_notes': { data: { items: [
      { model_type: 'note', note: { id: noteId, title: '净水器', type: 'video', timestamp: seconds, liked_count: '1.2万', xsec_token: 'example' } },
      { model_type: 'note', note: { id: '697c0eee000000000a03c309', type: 'normal', timestamp: seconds } },
    ] } },
  };
  const comments = new Set<string>();
  api.defaults.adapter = async (config) => {
    const { hostname, pathname } = new URL(config.url!);
    const response = (data: unknown) => ({ data, status: 200, statusText: 'OK', headers: {}, config });
    if (hostname === 'generativelanguage.googleapis.com') {
      assert.equal(config.headers.get('Authorization'), 'Bearer fake-gemini-key');
      const body = JSON.parse(config.data);
      if (body.response_format) return response({ choices: [{ message: { content: JSON.stringify({ truyVan: [
        { tu: topic, nen: ['tiktok'] }, { tu: '净水器', nen: ['douyin', 'kuaishou'] },
      ] }) } }] });
      const prompt = body.messages.at(-1).content;
      for (const source of [1, 2, 3, 4, 5, 7]) assert.match(prompt, new RegExp(`\\[${source}\\] "`));
      return response({ choices: [{ message: { content: '## Gợi ý dựng video\nMột câu mở mới' } }] });
    }
    assert.equal(hostname, 'api.tikhub.io');
    assert.equal(config.headers.get('Authorization'), 'Bearer fake-tikhub-key');
    if (pathname.endsWith('/get_video_note_detail')) {
      assert.equal(config.params.note_id, noteId);
      return response({ code: 200, data: { data: [{ note_id: noteId, video_info_v2: { media: { stream: { h264: [
        { master_url: 'http://sns-video-bd.xhscdn.com/stream/video.mp4' },
      ] } } } }] } });
    }
    if (pathname.endsWith('/search_notes')) {
      assert.equal(config.params.keyword, '净水器');
      assert.equal(config.params.note_type, '视频笔记');
    }
    if (Object.hasOwn(searches, pathname)) return response({ code: 200, data: searches[pathname] });
    assert.match(pathname, /comment/);
    if (pathname.includes('/tiktok/')) assert.equal(config.params.aweme_id, '2');
    if (pathname.includes('/xiaohongshu/')) assert.equal(config.params.note_id, noteId);
    comments.add(pathname);
    return response({ code: 200, data: { comments: [{ text: 'Khách hỏi về bộ lọc.', like_count: 2 }] } });
  };
  const schedule = { tuKhoa: topic, huong: 'top', khung: 90, nen: ['tiktok', 'youtube', 'instagram', 'douyin', 'kuaishou', 'xiaohongshu'] };
  const result = await findVideos(schedule, '');
  assert.deepEqual(result.loi, []);
  assert.equal(result.ds[0].id, '2');
  assert.equal(result.ds[1].xem, 2500);
  assert.deepEqual(new Set(result.ds.map((v) => v.nen)), new Set(schedule.nen));
  const notes = result.ds.filter((v) => v.nen === 'xiaohongshu');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].xem, null);
  assert.equal(notes[0].thich, 12000);
  assert.equal(new URL(notes[0].link).searchParams.get('xsec_token'), 'example');
  assert.equal(await xiaohongshuVideoUrl(notes[0].link), 'https://sns-video-bd.xhscdn.com/stream/video.mp4');
  const analysis = await report(schedule, '', result.ds);
  assert.match(analysis.chu, /Gợi ý dựng video/);
  assert.equal(comments.size, 6);
});
