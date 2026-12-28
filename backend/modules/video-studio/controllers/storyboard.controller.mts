import { Controller, Post, UseFilters } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { readEditBrief, startAiEdit } from '../ai-edit.mjs';
import { buildVideoGenerationPrompt, shortVideoSeconds, withVideoDirectorSystemPrompt } from '../../../infrastructure/video-prompt.js';
import { getWebMediaStatus, getWebVideoStatus, makeWebChatMedia } from '../trend-research.mjs';
import { VideoRoute, type VideoRequestContext, ErrorsFilter } from '../gateway.mjs';
import { PRODUCTS_DIR, respond, callAiJson, sliceGrid, scenesSchema } from '../service.mjs';
import { gridLabelOf, gridCodeOf, productStoryboardSpec, resolveGridSize, readJsonBody, sceneDurations } from '../create-helpers.mjs';

/** Video Studio — Storyboard, ảnh/video cảnh. */
/** Bảng mới đã cắt xong: bỏ bảng và ô cũ cùng số thứ tự, để tạo lại không làm đầy dự án. */
export function dropOldSheetFiles(dir: string, sheetIndex: number, token: string, keep: string) {
  for (const name of fs.readdirSync(dir)) {
    if (name === keep || name.includes(token)) continue;
    if (new RegExp(`^sb-(s|sheet-)${Number(sheetIndex)}-[0-9a-f]{10}`).test(name)) fs.rmSync(path.join(dir, name), { force: true });
  }
}

// Yêu cầu AI tính phí đang chạy: gửi y hệt lần nữa bị từ chối thay vì tốn lượt hai lần.
const runningAi = new Set<string>();
const DUPLICATE_AI = 'Yêu cầu này đang chạy, chờ kết quả trước khi gửi lại';
function claimAi(route: string, body: unknown): (() => void) | null {
  const key = `${route} ${JSON.stringify(body)}`;
  if (runningAi.has(key)) return null;
  runningAi.add(key);
  return () => { runningAi.delete(key); };
}

@Controller('video-studio')
@UseFilters(ErrorsFilter)
export class VideoStoryboardController {
  @Post("create/storyboard")
  @VideoRoute()
  async createStoryboard(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để tạo storyboard' }, cors);
    try {
      const t = await readJsonBody(req, 131072);
      const createType = ['product', 'long', 'standard'].includes(String(t.createType)) ? String(t.createType) : 'standard';
      const hook = String(t.hook || '').trim();
      const body = String(t.body || '').trim();
      const cta = String(t.cta || '').trim();
      const topic = String(t.topic || '').trim();
      const targetAudience = String(t.targetAudience || '').trim();
      const painPoints = String(t.painPoints || '').trim();
      const contentAngle = String(t.contentAngle || '').trim();
      if (!hook && !body && !cta && !topic && !painPoints && !contentAngle) {
        return respond(res, 400, { error: 'Nhập kịch bản hoặc chủ đề trước khi tạo storyboard' }, cors);
      }

      const projectId = /^[0-9a-f]{32}$/.test(String(t.projectId || '')) ? String(t.projectId) : '';
      const dir = projectId ? path.join(PRODUCTS_DIR, projectId) : '';
      const refImages = (Array.isArray(t.referenceFileNames) ? t.referenceFileNames : [])
        .filter((f: unknown) => typeof f === 'string' && f)
        .map((f: string) => (dir ? path.join(dir, path.basename(f)) : ''))
        .filter((p: string) => p && fs.existsSync(p) && /\.(jpe?g|png|webp)$/i.test(p));
      const assets = Array.isArray(t.assets) ? t.assets.slice(0, 30) : [];

      if (createType === 'product') {
        const hasAssetImage = refImages.length > 0 || assets.some((a: any) => a?.kind === 'image');
        if (!hasAssetImage) {
          return respond(res, 400, { error: 'Video tạo sản phẩm bắt buộc phải có ít nhất 1 ảnh mẫu sản phẩm' }, cors);
        }
        const productDurations = [10, 15, 30, 60];
        const duration = productDurations.includes(Number(t.targetDuration)) ? Number(t.targetDuration) : 30;
        const sb = productStoryboardSpec(duration);
        const { gridSize, sheetCount, scenesPerSheet, expectedScenes, gridCode } = sb;
        const perScene = Number((duration / expectedScenes).toFixed(2));
        const systemPrompt = withVideoDirectorSystemPrompt(
          `Bạn là đạo diễn storyboard video sản phẩm theo lưới ảnh ${gridCode}. `
          + `Hãy tạo ĐÚNG ${expectedScenes} cảnh liên tiếp (1 bảng storyboard ${gridCode} gồm cảnh 1-${scenesPerSheet}) cho video thời lượng ${duration} giây. `
          + `Mọi cảnh phải bám sát ngoại hình sản phẩm trong ảnh mẫu, đa dạng góc quay (cận chất liệu, góc nghiêng, bối cảnh sử dụng, bàn tay tương tác, chi tiết nổi bật, gói hàng/CTA). `
          + `Cảnh 1 là hook: chuyển động rõ ngay từ khung đầu, một khung hình duy nhất, không ghép trước/sau. `
          + `Hai cảnh liền nhau phải khác cỡ cảnh hoặc hành động, cảnh nào cũng có chuyển động nhìn thấy được. `
          + `Cảnh cuối thấy rõ sản phẩm trong khung đứng yên để chèn lời mua; cảnh đóng gói (nếu có) không chen giữa mạch. `
          + `Chia thời lượng theo mục đích, không chia đều: cảnh chuyển nhanh ngắn hơn, cảnh hook, cảnh cho thấy điểm đáng mua và cảnh CTA dài hơn; tổng duration bằng ${duration} giây. `
          + `Một hành động kéo dài được vẽ thành hai ô liền nhau: trạng thái đầu và trạng thái cuối. `
          + `Không yêu cầu chữ, bảng size hay giá trong visualPrompt và motionPrompt. `
          + `Không dàn dựng thử nghiệm công dụng (vò, kéo giãn, đổ nước) khi người dùng không yêu cầu. `
          + `Trả về DUY NHẤT JSON {"scenes":[{"duration":${perScene},"narration":"lời thoại ngắn vừa nhịp (có thể rỗng ở các cảnh chuyển nhanh nếu video 10-15s)","visualPrompt":"tối đa 450 ký tự, mô tả cực kỳ cụ thể bằng tiếng Anh hoặc Việt cho 1 ô trong lưới storyboard ${gridCode}, giữ đúng sản phẩm mẫu","motionPrompt":"prompt VIDEO cho cảnh này bằng tiếng Anh: chuyển động máy quay + hành động của sản phẩm/bàn tay trong đúng thời lượng cảnh, 1-2 câu, nối mạch với cảnh trước/sau"}]}. `
          + `Phải trả ĐÚNG ${expectedScenes} phần tử trong mảng scenes.`
        );
        const userPrompt = [
          `Sản phẩm: ${topic.slice(0, 200)}`,
          `Định dạng: ${t.format || '9:16'} · Thời lượng mục tiêu: ${duration} giây · Số bảng ${gridCode}: ${sheetCount} · Tổng số cảnh bắt buộc: ${expectedScenes} (~${perScene}s/cảnh)`,
          targetAudience ? `Khách hàng mục tiêu:\n${targetAudience.slice(0, 600)}` : '',
          painPoints ? `Vấn đề / nỗi đau khách hàng:\n${painPoints.slice(0, 1000)}` : '',
          contentAngle ? `Góc nội dung / gợi ý dựng video:\n${contentAngle.slice(0, 1200)}` : '',
          hook ? `Câu mở (Hook):\n${hook}` : '',
          body ? `Nội dung chính:\n${body}` : '',
          cta ? `Lời kêu gọi hành động (CTA):\n${cta}` : '',
          assets.length ? `Ảnh mẫu sản phẩm: ${assets.map((a: any) => a.name).join(', ')}` : '',
        ].filter(Boolean).join('\n\n');
        // Thiếu cảnh thì hỏi lại đúng một lần; lần sau vẫn thiếu thì bù ô và báo rõ số cảnh bị bù.
        let asked = 0;
        const parsed = await callAiJson(systemPrompt, userPrompt, refImages, scenesSchema.refine(
          (v) => ++asked > 1 || v.scenes.length >= expectedScenes, `cần đúng ${expectedScenes} cảnh trong scenes`));
        const rawScenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];
        const durations = sceneDurations(rawScenes.map((s: any) => s?.duration), expectedScenes, duration);
        const scenes = Array.from({ length: expectedScenes }, (_, idx) => {
          const s = rawScenes[idx] || {};
          const fallbackPrompt = `${topic || 'Product'} shot ${idx + 1}/${expectedScenes}, consistent with reference product photo, studio lighting`;
          return {
            id: randomBytes(6).toString('hex'),
            duration: durations[idx],
            narration: String(s?.narration || '').trim().slice(0, 300),
            visualPrompt: String(s?.visualPrompt || fallbackPrompt).trim().slice(0, 450),
            motionPrompt: String(s?.motionPrompt || 'Smooth cinematic camera movement around the product, natural subtle motion').trim().slice(0, 350),
            suggestedAsset: '',
            sheetIndex: Math.floor(idx / scenesPerSheet),
            tileIndex: idx % scenesPerSheet,
            order: idx,
          };
        });
        return respond(res, 200, { scenes, sheetCount, gridSize, scenesPerSheet, expectedScenes, targetDuration: duration, filledScenes: Math.max(0, expectedScenes - rawScenes.length) }, cors);
      }

      if (createType === 'long') {
        const duration = Math.min(600, Math.max(30, Number(t.targetDuration) || 90));
        const sceneDuration = Math.max(5, Math.min(10, Math.round(Number(t.sceneDuration) || 6)));
        const targetCount = Math.max(3, Math.min(60, Number(t.sceneCount) || Math.round(duration / sceneDuration)));
        const systemPrompt = withVideoDirectorSystemPrompt(
          'Bạn là đạo diễn sản xuất video dài bằng AI theo quy trình từng phân cảnh (scene). '
          + 'Mỗi scene sẽ được tạo 1 ảnh keyframe từ ảnh tham chiếu + mô tả phân cảnh, sau đó biến ảnh đó thành 1 video ngắn 5 đến 10 giây rồi ghép lại. '
          + `Hãy chia kịch bản thành khoảng ${targetCount} scene mạch lạc (mỗi scene dài từ 5 đến 10 giây, tổng xấp xỉ ${duration} giây). `
          + 'Trả về DUY NHẤT JSON {"scenes":[{"duration":6,"narration":"lời thoại vừa đọc trong 5-10 giây","visualPrompt":"mô tả chi tiết khung hình tĩnh keyframe đầu cảnh, nhất quán nhân vật/sản phẩm/bối cảnh với ảnh tham chiếu","motionPrompt":"mô tả chuyển động camera và hành động trong 5-10 giây","suggestedAssets":["tên tệp ảnh tham chiếu phù hợp"]}]}.'
        );
        const userPrompt = [
          `Chủ đề video dài: ${topic.slice(0, 200)}`,
          `Định dạng: ${t.format || '16:9'} · Tổng thời lượng: ~${duration} giây · Thời lượng mỗi scene: 5–10 giây (mục tiêu ${sceneDuration}s/scene, khoảng ${targetCount} scene)`,
          targetAudience ? `Khách hàng mục tiêu:\n${targetAudience.slice(0, 600)}` : '',
          painPoints ? `Vấn đề / nỗi đau khách hàng:\n${painPoints.slice(0, 1000)}` : '',
          contentAngle ? `Góc nội dung / gợi ý dựng video:\n${contentAngle.slice(0, 1200)}` : '',
          hook ? `Mở đầu:\n${hook}` : '',
          body ? `Nội dung chính:\n${body}` : '',
          cta ? `Kết thúc / CTA:\n${cta}` : '',
          assets.length ? `Danh sách ảnh tham chiếu đã tải lên: ${assets.map((a: any) => `${a.name} (${a.kind})`).join(', ')}` : 'Chưa có ảnh tham chiếu tải lên.',
        ].filter(Boolean).join('\n\n');
        const parsed = await callAiJson(systemPrompt, userPrompt, refImages, scenesSchema);
        const rawScenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];
        const scenes = rawScenes.slice(0, 60).map((s: any, idx: number) => ({
          id: randomBytes(6).toString('hex'),
          duration: Math.max(5, Math.min(10, Math.round(Number(s?.duration) || sceneDuration))),
          narration: String(s?.narration || '').trim().slice(0, 500),
          visualPrompt: String(s?.visualPrompt || '').trim().slice(0, 500),
          motionPrompt: String(s?.motionPrompt || 'Smooth cinematic camera motion, natural subtle movement').trim().slice(0, 350),
          suggestedAssets: Array.isArray(s?.suggestedAssets) ? s.suggestedAssets.map(String).slice(0, 6) : [],
          suggestedAsset: String(s?.suggestedAsset || s?.suggestedAssets?.[0] || '').trim(),
          order: idx,
        })).filter((s: any) => s.narration || s.visualPrompt);
        return respond(res, 200, { scenes, targetDuration: duration, sceneDuration }, cors);
      }

      const duration = shortVideoSeconds(t.targetDuration);
      const systemPrompt = withVideoDirectorSystemPrompt(
        'Bạn chia kịch bản thành storyboard theo từng cảnh cho video bán hàng. '
        + 'Trả về DUY NHẤT JSON {"scenes":[{"duration":4,"narration":"lời thoại đọc","visualPrompt":"mô tả hình ảnh/cảnh quay cụ thể","suggestedAsset":"tên tệp tư liệu khớp hoặc chuỗi rỗng"}]}. '
        + 'Tạo 4-9 cảnh sao cho tổng duration xấp xỉ thời lượng mục tiêu.'
      );
      const userPrompt = [
        `Chủ đề: ${topic.slice(0, 200)}`,
        `Định dạng: ${t.format || '9:16'} · Thời lượng mục tiêu: ${duration} giây`,
        targetAudience ? `Khách hàng mục tiêu:\n${targetAudience.slice(0, 600)}` : '',
        painPoints ? `Vấn đề / nỗi đau khách hàng:\n${painPoints.slice(0, 1000)}` : '',
        contentAngle ? `Góc nội dung / gợi ý dựng video:\n${contentAngle.slice(0, 1200)}` : '',
        hook ? `Câu mở (Hook):\n${hook}` : '',
        body ? `Nội dung chính:\n${body}` : '',
        cta ? `Lời kêu gọi hành động (CTA):\n${cta}` : '',
        assets.length ? `Tư liệu doanh nghiệp đã tải lên: ${assets.map((a: any) => `${a.name} (${a.kind})`).join(', ')}` : 'Chưa có tư liệu tải lên.',
      ].filter(Boolean).join('\n\n');
      const parsed = await callAiJson(systemPrompt, userPrompt, [], scenesSchema);
      const rawScenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];
      const scenes = rawScenes.slice(0, 20).map((s: any, idx: number) => ({
        id: randomBytes(6).toString('hex'),
        duration: Math.max(2, Math.min(20, Math.round(Number(s?.duration) || 4))),
        narration: String(s?.narration || '').trim(),
        visualPrompt: String(s?.visualPrompt || '').trim().slice(0, 400),
        suggestedAsset: String(s?.suggestedAsset || '').trim(),
        order: idx,
      })).filter((s: any) => s.narration || s.visualPrompt);
      return respond(res, 200, { scenes }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 502, { error: e instanceof Error ? e.message : 'Không tạo được storyboard' }, cors);
    }
  }

  @Post("create/storyboard-sheet")
  @VideoRoute()
  async createStoryboardSheet(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để tạo ảnh storyboard' }, cors);
    let release: (() => void) | null = null;
    try {
      const t = await readJsonBody(req, 131072);
      const projectId = String(t.projectId || '');
      const sheetIndex = Math.max(0, Math.min(1, Number(t.sheetIndex) || 0));
      // Khoá theo bảng, không theo nội dung: hai lượt chạy song song thì lượt xong sau dọn mất ảnh của lượt kia.
      release = claimAi('storyboard-sheet', { projectId, sheetIndex });
      if (!release) return respond(res, 409, { error: DUPLICATE_AI }, cors);
      const format = ['9:16', '1:1', '16:9'].includes(String(t.format)) ? String(t.format) : '9:16';
      const topic = String(t.topic || '').trim().slice(0, 200);
      if (!/^[0-9a-f]{32}$/.test(projectId)) return respond(res, 400, { error: 'Mã bản nháp không hợp lệ' }, cors);

      const rawScenesInput = Array.isArray(t.scenes) ? t.scenes : [];
      const gridSize = resolveGridSize(t, rawScenesInput.length);
      const panelCount = gridSize * gridSize;
      const gridLabel = gridLabelOf(gridSize);
      const gridCode = gridCodeOf(gridSize);

      const webMedia = getWebMediaStatus();
      if (!webMedia.ready) {
        return respond(res, 400, { error: webMedia.problem || `Cần cấu hình AI để tạo ảnh storyboard ${gridLabel}` }, cors);
      }

      const dir = path.join(PRODUCTS_DIR, projectId);
      fs.mkdirSync(dir, { recursive: true });
      const refPaths = (Array.isArray(t.referenceFileNames) ? t.referenceFileNames : [])
        .filter((f: unknown) => typeof f === 'string' && f)
        .map((f: string) => path.join(dir, path.basename(f)))
        .filter((p: string) => fs.existsSync(p) && /\.(jpe?g|png|webp)$/i.test(p));
      if (!refPaths.length) {
        return respond(res, 400, { error: `Cần ít nhất 1 ảnh mẫu sản phẩm để tạo storyboard ${gridLabel}` }, cors);
      }

      const rawScenes = rawScenesInput.slice(0, panelCount);
      if (!rawScenes.length) return respond(res, 400, { error: 'Chưa có danh sách cảnh cho bảng storyboard này' }, cors);

      const panelLines = Array.from({ length: panelCount }, (_, i) => {
        const row = Math.floor(i / gridSize) + 1;
        const col = (i % gridSize) + 1;
        const sc = rawScenes[i];
        const desc = String(sc?.visualPrompt || sc?.narration || `${topic || 'Product'} showcase angle ${i + 1}`).trim().slice(0, 450);
        return `Row ${row} Col ${col}: ${desc}`;
      }).join('\n');

      const prompt = [
        `Hãy tạo MỘT ảnh lưới storyboard ${gridCode} (${gridSize} cột × ${gridSize} hàng = ${panelCount} khung hình đều nhau, tỉ lệ khung hình ${format}) cho video quảng cáo sản phẩm${topic ? ` "${topic}"` : ''}. Chỉ tạo ảnh, không cần giải thích.`,
        `CRITICAL LAYOUT RULES: Strictly ${gridSize} columns by ${gridSize} rows, identical cell dimensions, edge-to-edge full-bleed panels, NO thick borders, NO margins, NO panel numbers, NO captions, NO text, NO watermarks.`,
        'PRODUCT CONSISTENCY: Keep the exact same product design, colors, shape, and proportions from the attached reference product photo(s) across every panel. Photorealistic commercial studio & lifestyle photography.',
        `Storyboard Sheet #${sheetIndex + 1} (${panelCount} sequential shots):`,
        panelLines,
      ].join('\n');

      const generated = await makeWebChatMedia('image', prompt, { files: refPaths.slice(0, 3) });
      const ext = /jpe?g/i.test(generated.type) ? 'jpg' : /webp/i.test(generated.type) ? 'webp' : 'png';

      const token = randomBytes(5).toString('hex');
      const sheetFileName = `sb-sheet-${sheetIndex}-${token}.${ext}`;
      const sheetFullPath = path.join(dir, sheetFileName);
      fs.writeFileSync(sheetFullPath, generated.buf);

      const tiles = (await sliceGrid(sheetFullPath, dir, `sb-s${sheetIndex}-${token}`, gridSize, true)).map((tile) => ({
        ...tile,
        url: `/create/assets/${projectId}/${encodeURIComponent(tile.fileName)}`,
      }));
      dropOldSheetFiles(dir, sheetIndex, token, sheetFileName);

      return respond(res, 200, {
        ok: true,
        sheetIndex,
        gridSize,
        sheetFileName,
        sheetUrl: `/create/assets/${projectId}/${encodeURIComponent(sheetFileName)}`,
        tiles,
        provider: generated.provider,
      }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 502, { error: e instanceof Error ? e.message : 'Tạo ảnh storyboard lỗi' }, cors);
    } finally {
      release?.();
    }
  }

  // Video sản phẩm: đưa prompt video của cả bảng (kèm ảnh storyboard 3×3 / 4×4 / 5×5) cho AI video đã chọn ở Cài đặt, AI tự dựng clip.

  @Post("create/storyboard-video")
  @VideoRoute()
  async createStoryboardVideo(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để tạo video AI' }, cors);
    let release: (() => void) | null = null;
    try {
      const t = await readJsonBody(req, 131072);
      release = claimAi('storyboard-video', t);
      if (!release) return respond(res, 409, { error: DUPLICATE_AI }, cors);
      const projectId = String(t.projectId || '');
      const sheetIndex = Math.max(0, Math.min(1, Number(t.sheetIndex) || 0));
      const format = ['9:16', '1:1', '16:9'].includes(String(t.format)) ? String(t.format) : '9:16';
      const topic = String(t.topic || '').trim().slice(0, 200);
      if (!/^[0-9a-f]{32}$/.test(projectId)) return respond(res, 400, { error: 'Mã bản nháp không hợp lệ' }, cors);

      const rawScenesInput = Array.isArray(t.scenes) ? t.scenes : [];
      const gridSize = resolveGridSize(t, rawScenesInput.length);
      const panelCount = gridSize * gridSize;
      const gridLabel = gridLabelOf(gridSize);
      const gridCode = gridCodeOf(gridSize);

      const webVideo = getWebVideoStatus();
      if (!webVideo.ready) return respond(res, 400, { error: webVideo.problem || 'Chưa cấu hình Browser AI web ở Cài đặt để tạo video AI' }, cors);

      const dir = path.join(PRODUCTS_DIR, projectId);
      const sheetPath = path.join(dir, path.basename(String(t.sheetFileName || '')));
      if (!/\.(jpe?g|png|webp)$/i.test(sheetPath) || !fs.existsSync(sheetPath)) {
        return respond(res, 400, { error: `Chưa có ảnh storyboard ${gridLabel} của bảng này — tạo ảnh storyboard trước` }, cors);
      }
      const rawScenes = rawScenesInput.slice(0, panelCount);
      if (!rawScenes.length) return respond(res, 400, { error: 'Chưa có danh sách cảnh cho bảng này' }, cors);

      let clock = 0;
      const shots = rawScenes.map((sc: any, i: number) => {
        const sec = Math.max(0.4, Number(sc?.duration) || 1);
        const span = `${clock.toFixed(1)}–${(clock + sec).toFixed(1)}s`;
        clock += sec;
        const motion = String(sc?.motionPrompt || '').trim().slice(0, 350);
        // Ảnh lưới đã có bố cục: chỉ tả khung bằng chữ khi cảnh không có chuyển động.
        const action = motion || String(sc?.visualPrompt || '').trim().slice(0, 450);
        return `Shot ${i + 1} (${span}, row ${Math.floor(i / gridSize) + 1} col ${(i % gridSize) + 1}): ${action}`;
      });
      const total = Math.round(clock);
      const contentPrompt = [
        `Video quảng cáo sản phẩm${topic ? ` "${topic}"` : ''}.`,
        `Ảnh đính kèm là storyboard lưới ${gridCode} (${panelCount} khung, đọc từ trái sang phải, từ trên xuống dưới). Video phải đi lần lượt qua đúng ${rawScenes.length} shot theo thứ tự, giữ nguyên sản phẩm, màu sắc, bố cục và ánh sáng của từng khung.`,
        'Shot 1 is the hook: clear subject movement from the very first frame.',
        'If a person appears, keep the same face, hair, body, outfit and accessories in every shot unless a shot changes them.',
        'Audio: light upbeat instrumental music and natural action sounds, no voice-over, no dialogue.',
        'No on-screen text, captions or price tags, even if a shot mentions them; they are added in editing. Keep text already printed on the product.',
        'Avoid: objects appearing or vanishing mid-shot, extra fingers, face changes, flickering fabric or surfaces.',
        'Chi tiết từng shot:',
        ...shots,
      ].join('\n');
      const prompt = buildVideoGenerationPrompt(contentPrompt, {
        duration: total,
        aspectRatio: format,
        mode: 'storyboard-grid',
        hasReferenceImage: true,
        targetModel: webVideo.provider,
      });

      const generated = await makeWebChatMedia('video', prompt, { files: [sheetPath] });
      const ext = /webm/i.test(generated.type) ? 'webm' : /quicktime|mov/i.test(generated.type) ? 'mov' : 'mp4';
      const fileName = `aivid-s${sheetIndex}-${randomBytes(5).toString('hex')}.${ext}`;
      fs.writeFileSync(path.join(dir, fileName), generated.buf);
      const edit = startAiEdit(path.join(dir, fileName), prompt, readEditBrief(t, rawScenes, format, topic));
      return respond(res, 200, { ok: true, ...edit, sheetIndex, gridSize, fileName, url: `/create/assets/${projectId}/${fileName}`, provider: generated.provider }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 502, { error: e instanceof Error ? e.message : 'Tạo video AI lỗi' }, cors);
    } finally {
      release?.();
    }
  }

  @Post("create/storyboard-slice")
  @VideoRoute()
  async sliceStoryboardSheet(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để cắt ảnh storyboard' }, cors);
    try {
      const t = await readJsonBody(req, 32768);
      const projectId = String(t.projectId || '');
      const sheetIndex = Math.max(0, Math.min(1, Number(t.sheetIndex) || 0));
      const fileName = path.basename(String(t.fileName || ''));
      const gridSize = resolveGridSize(t);
      const gridLabel = gridLabelOf(gridSize);
      if (!/^[0-9a-f]{32}$/.test(projectId)) return respond(res, 400, { error: 'Mã bản nháp không hợp lệ' }, cors);
      if (!fileName || !/\.(jpe?g|png|webp)$/i.test(fileName)) return respond(res, 400, { error: `Cần tệp ảnh storyboard ${gridLabel} hợp lệ` }, cors);

      const dir = path.join(PRODUCTS_DIR, projectId);
      const fullPath = path.join(dir, fileName);
      if (!fs.existsSync(fullPath)) return respond(res, 404, { error: 'Không thấy tệp ảnh storyboard để cắt' }, cors);

      const token = randomBytes(5).toString('hex');
      const tiles = (await sliceGrid(fullPath, dir, `sb-s${sheetIndex}-${token}`, gridSize, false)).map((tile) => ({
        ...tile,
        url: `/create/assets/${projectId}/${encodeURIComponent(tile.fileName)}`,
      }));
      dropOldSheetFiles(dir, sheetIndex, token, fileName);

      return respond(res, 200, {
        ok: true,
        sheetIndex,
        gridSize,
        sheetFileName: fileName,
        sheetUrl: `/create/assets/${projectId}/${encodeURIComponent(fileName)}`,
        tiles,
      }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 500, { error: e instanceof Error ? e.message : 'Cắt ảnh storyboard lỗi' }, cors);
    }
  }

  @Post("create/scene-media")
  @VideoRoute()
  async prepareSceneMedia(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để tạo ảnh/video AI' }, cors);
    let release: (() => void) | null = null;
    try {
      const t = await readJsonBody(req, 65536);
      release = claimAi('scene-media', t);
      if (!release) return respond(res, 409, { error: DUPLICATE_AI }, cors);
      const projectId = String(t.projectId || '');
      const source = String(t.source || 'ai-image');
      const prompt = String(t.prompt || '').trim();
      const motionPrompt = String(t.motionPrompt || '').trim();
      const format = ['9:16', '1:1', '16:9'].includes(String(t.format)) ? String(t.format) : '9:16';
      if (!/^[0-9a-f]{32}$/.test(projectId)) return respond(res, 400, { error: 'Mã bản nháp không hợp lệ' }, cors);
      if (!prompt && !motionPrompt) return respond(res, 400, { error: 'Nhập mô tả hình ảnh cho cảnh trước' }, cors);
      const dir = path.join(PRODUCTS_DIR, projectId);
      fs.mkdirSync(dir, { recursive: true });

      if (source === 'ai-image') {
        const webMedia = getWebMediaStatus();
        if (!webMedia.ready) {
          return respond(res, 400, { error: webMedia.problem || 'Cần cấu hình AI để tạo ảnh AI' }, cors);
        }
        const refPaths = (Array.isArray(t.referenceFileNames) ? t.referenceFileNames : [])
          .filter((f: unknown) => typeof f === 'string' && f)
          .map((f: string) => path.join(dir, path.basename(f)))
          .filter((p: string) => fs.existsSync(p) && /\.(jpe?g|png|webp)$/i.test(p))
          .slice(0, 4);
        const imagePrompt = [
          `Hãy tạo một ảnh theo mô tả sau, tỉ lệ khung hình ${format}. Chỉ tạo ảnh, không cần giải thích.`,
          refPaths.length ? 'Giữ đúng ngoại hình nhân vật, sản phẩm và phong cách từ ảnh tham chiếu đính kèm.' : '',
          `${prompt}, photorealistic, clean lighting, no text, no watermark`,
        ].filter(Boolean).join('\n');

        const generated = await makeWebChatMedia('image', imagePrompt, { files: refPaths });
        const ext = /jpe?g/i.test(generated.type) ? 'jpg' : /webp/i.test(generated.type) ? 'webp' : 'png';
        const fileName = `ai-${randomBytes(6).toString('hex')}.${ext}`;
        fs.writeFileSync(path.join(dir, fileName), generated.buf);
        return respond(res, 200, { ok: true, kind: 'image', fileName, url: `/create/assets/${projectId}/${fileName}`, provider: generated.provider }, cors);
      }

      if (source === 'ai-video') {
        const webVideo = getWebVideoStatus();
        if (!webVideo.ready) {
          return respond(res, 400, { error: webVideo.problem || 'Chưa cấu hình Browser AI web ở Cài đặt để tạo video AI' }, cors);
        }
        const requestedDuration = Math.max(5, Math.min(10, Math.round(Number(t.duration) || 5)));
        const imageFileName = typeof t.imageFileName === 'string' && t.imageFileName ? path.basename(t.imageFileName) : '';
        const imageFullPath = imageFileName ? path.join(dir, imageFileName) : '';
        const hasSceneImage = !!(imageFullPath && fs.existsSync(imageFullPath) && /\.(jpe?g|png|webp)$/i.test(imageFullPath));
        const contentPrompt = [
          motionPrompt ? `Chuyển động camera & hành động: ${motionPrompt}` : '',
          prompt ? `Mô tả bối cảnh: ${prompt}` : '',
        ].filter(Boolean).join('\n');
        const videoPrompt = buildVideoGenerationPrompt(contentPrompt, {
          duration: requestedDuration,
          aspectRatio: format,
          mode: hasSceneImage ? 'image-to-video' : 'single',
          hasReferenceImage: hasSceneImage,
          targetModel: webVideo.provider,
        });

        const generated = await makeWebChatMedia('video', videoPrompt, {
          files: hasSceneImage ? [imageFullPath] : undefined,
        });
        const ext = /webm/i.test(generated.type) ? 'webm' : /quicktime|mov/i.test(generated.type) ? 'mov' : 'mp4';
        const fileName = `aivid-${randomBytes(6).toString('hex')}.${ext}`;
        fs.writeFileSync(path.join(dir, fileName), generated.buf);
        return respond(res, 200, {
          ok: true,
          kind: 'video',
          fileName,
          url: `/create/assets/${projectId}/${fileName}`,
          duration: requestedDuration,
          provider: generated.provider,
        }, cors);
      }

      return respond(res, 400, { error: 'Nguồn tạo tư liệu không hợp lệ' }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 502, { error: e instanceof Error ? e.message : 'Chuẩn bị clip lỗi' }, cors);
    } finally {
      release?.();
    }
  }
}
