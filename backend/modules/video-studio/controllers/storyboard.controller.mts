import { Controller, Post, UseFilters } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { readEditBrief, startAiEdit } from '../ai-edit.mjs';
import { shortVideoSeconds, withVideoDirectorSystemPrompt } from '../../../infrastructure/video-prompt.js';
import { getVideoEditor, getWebMediaStatus, getWebVideoStatus, makeWebChatMedia } from '../trend-research.mjs';
import { VideoRoute, type VideoRequestContext, ErrorsFilter } from '../gateway.mjs';
import { MAX_CLIPS, SHOTS_PER_CLIP, maxWords } from '../../../../shared/video-script.js';
import { MAX_AI_FILES, withPhotos } from '../photo-sheets.mjs';
import { PRODUCTS_DIR, respond, callAiJson, sliceGrid, scenesSchema } from '../service.mjs';
import { clipLines, gridLabelOf, gridCodeOf, productSeconds, productStoryboardSpec, sheetIndexOf, shopProfile, shortEnough, resolveGridSize, readJsonBody, referenceImages, sceneDurations, sheetVideoPrompt, sceneVideoPrompt, sceneSeconds } from '../create-helpers.mjs';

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
export function claimAi(route: string, body: unknown): (() => void) | null {
  const key = `${route} ${JSON.stringify(body)}`;
  if (runningAi.has(key)) return null;
  runningAi.add(key);
  return () => { runningAi.delete(key); };
}
/** Dự án đang chờ AI trả ảnh hoặc video. */
export const aiBusy = (projectId: string) => [...runningAi].some((key) => key.includes(projectId));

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
      const refImages = referenceImages(dir, t.referenceFileNames);
      const assets = Array.isArray(t.assets) ? t.assets.slice(0, 30) : [];

      if (createType === 'product') {
        const hasAssetImage = refImages.length > 0 || assets.some((a: any) => a?.kind === 'image');
        if (!hasAssetImage) {
          return respond(res, 400, { error: 'Video ngắn cần ít nhất 1 ảnh' }, cors);
        }
        const manyScenes = t.imageUse === 'scenes';
        const duration = productSeconds(t.targetDuration);
        const sb = productStoryboardSpec(duration);
        const { gridSize, sheetCount, scenesPerSheet, expectedScenes, clipSeconds, gridCode } = sb;
        const clipWords = maxWords(clipSeconds, t.language);
        const perScene = Number((duration / expectedScenes).toFixed(2));
        const systemPrompt = withVideoDirectorSystemPrompt(
          `Bạn là đạo diễn storyboard video ${manyScenes ? 'ngắn, dựng từ nhiều ảnh thật của người dùng,' : 'sản phẩm'} theo lưới ảnh ${gridCode}. `
          + `Hãy tạo ĐÚNG ${expectedScenes} cảnh liên tiếp (${sheetCount} clip, mỗi clip một bảng ${gridCode} gồm ${scenesPerSheet} cảnh dài tổng ${clipSeconds} giây) cho video thời lượng ${duration} giây. `
          + (sheetCount > 1 ? `Các clip được tạo riêng rồi nối theo thứ tự: mỗi clip trọn một ý, hành động và câu nói không vắt sang clip sau. ${manyScenes ? 'Người xuất hiện ở nhiều clip thì tả mặt, tóc, trang phục bằng cùng một câu chữ. ' : 'Tả người, trang phục và bối cảnh bằng cùng một câu chữ ở mọi clip. '}` : '')
          + (manyScenes
            ? `Mỗi cảnh dựa vào ĐÚNG MỘT ảnh, ghi số thứ tự ảnh đó ở "photo". Chọn ảnh hợp lời thoại, sắp thành một mạch; dùng hết các ảnh trước khi dùng lại ảnh nào. Giữ đúng nơi chốn, kiến trúc, món ăn, người trong ảnh, không thêm cảnh vật không có. Đa dạng cỡ cảnh: toàn cảnh, hoạt động của người, cận chi tiết. `
            : `Mọi cảnh phải bám sát ngoại hình sản phẩm trong ảnh mẫu, đa dạng góc quay (cận chất liệu, góc nghiêng, bối cảnh sử dụng, bàn tay tương tác, chi tiết nổi bật, gói hàng/CTA). `)
          + `Cảnh 1 là hook: chuyển động rõ ngay từ khung đầu, một khung hình duy nhất, không ghép trước/sau. `
          + `Hai cảnh liền nhau phải khác cỡ cảnh hoặc hành động, cảnh nào cũng có chuyển động nhìn thấy được. `
          + (manyScenes ? 'Cảnh cuối là khung đẹp nhất, đứng yên để chèn lời mời. ' : 'Cảnh cuối thấy rõ sản phẩm trong khung đứng yên để chèn lời mua; cảnh đóng gói (nếu có) không chen giữa mạch. ')
          + `Chia thời lượng theo mục đích, không chia đều trong từng clip: cảnh chuyển nhanh ngắn hơn, cảnh hook, cảnh cho thấy điểm ${manyScenes ? 'đáng nhớ' : 'đáng mua'} và cảnh CTA dài hơn; tổng duration của mỗi clip bằng ${clipSeconds} giây. `
          + `Lời thoại của mỗi clip cộng lại tối đa ${clipWords} chữ; kịch bản dài hơn thì rút gọn, giữ ý chính và CTA. `
          + `Một hành động kéo dài được vẽ thành hai ô liền nhau trong cùng clip: trạng thái đầu và trạng thái cuối. `
          + `Không yêu cầu chữ, bảng size hay giá trong visualPrompt và motionPrompt. `
          + (manyScenes ? '' : 'Không dàn dựng thử nghiệm công dụng (vò, kéo giãn, đổ nước) khi người dùng không yêu cầu. ')
          + `Trả về DUY NHẤT JSON {"scenes":[{"duration":${perScene},${manyScenes ? '"photo":1,' : ''}"narration":"lời thoại ngắn vừa nhịp (có thể rỗng ở cảnh chuyển nhanh)","visualPrompt":"tối đa 450 ký tự, mô tả cực kỳ cụ thể bằng tiếng Anh hoặc Việt cho 1 ô trong lưới storyboard ${gridCode}, giữ đúng ${manyScenes ? 'ảnh đã chọn' : 'sản phẩm mẫu'}","motionPrompt":"prompt VIDEO cho cảnh này bằng tiếng Anh: chuyển động máy quay + hành động của ${manyScenes ? 'người/cảnh vật' : 'sản phẩm/bàn tay'} trong đúng thời lượng cảnh, 1-2 câu, nối mạch với cảnh trước/sau"}]}. `
          + `Phải trả ĐÚNG ${expectedScenes} phần tử trong mảng scenes.`
        );
        const userPrompt = [
          `${manyScenes ? 'Chủ đề' : 'Sản phẩm'}: ${topic.slice(0, 200)}`,
          `Định dạng: ${t.format || '9:16'} · Thời lượng mục tiêu: ${duration} giây · Số clip: ${sheetCount} · Tổng số cảnh bắt buộc: ${expectedScenes} (~${perScene}s/cảnh)`,
          shopProfile(),
          targetAudience ? `Khách hàng mục tiêu:\n${targetAudience.slice(0, 600)}` : '',
          painPoints ? `Vấn đề / nỗi đau khách hàng:\n${painPoints.slice(0, 1000)}` : '',
          contentAngle ? `Góc nội dung / gợi ý dựng video:\n${contentAngle.slice(0, 1200)}` : '',
          hook ? `Câu mở (Hook):\n${hook}` : '',
          body ? `Nội dung chính:\n${body}` : '',
          cta ? `Lời kêu gọi hành động (CTA):\n${cta}` : '',
          !manyScenes && assets.length ? `Ảnh mẫu sản phẩm: ${assets.map((a: any) => a.name).join(', ')}` : '',
        ].filter(Boolean).join('\n\n');
        // Thiếu cảnh thì hỏi lại đúng một lần; lần sau vẫn thiếu thì bù ô và báo rõ số cảnh bị bù.
        let asked = 0;
        const ask = (files: string[], prompt: string) => callAiJson(systemPrompt, prompt, files, shortEnough(scenesSchema.refine(
          (v) => ++asked > 1 || v.scenes.length >= expectedScenes, `cần đúng ${expectedScenes} cảnh trong scenes`), (v) => clipLines(v.scenes), clipSeconds, t.language));
        const parsed = manyScenes ? await withPhotos(refImages, (files, legend) => ask(files, `${userPrompt}\n\n${legend}`)) : await ask(refImages, userPrompt);
        const rawScenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];
        const durations = Array.from({ length: sheetCount }, (_, i) =>
          sceneDurations(rawScenes.slice(i * SHOTS_PER_CLIP, (i + 1) * SHOTS_PER_CLIP).map((s: any) => s?.duration), SHOTS_PER_CLIP, clipSeconds)).flat();
        const scenes = Array.from({ length: expectedScenes }, (_, idx) => {
          const s = rawScenes[idx] || {};
          const fallbackPrompt = `${topic || 'Product'} shot ${idx + 1}/${expectedScenes}, ${manyScenes ? 'true to its reference photo, natural light' : 'consistent with reference product photo, studio lighting'}`;
          const photo = manyScenes ? refImages[Number(s?.photo) - 1] : undefined;
          return {
            id: randomBytes(6).toString('hex'),
            duration: durations[idx],
            narration: String(s?.narration || '').trim().slice(0, 300),
            visualPrompt: String(s?.visualPrompt || fallbackPrompt).trim().slice(0, 450),
            motionPrompt: String(s?.motionPrompt || `Smooth cinematic camera movement${manyScenes ? '' : ' around the product'}, natural subtle motion`).trim().slice(0, 350),
            suggestedAsset: '',
            refFileName: photo && path.basename(photo),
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
          + 'Trả về DUY NHẤT JSON {"scenes":[{"duration":6,"narration":"lời thoại đọc vừa trong thời lượng scene","visualPrompt":"mô tả chi tiết khung hình tĩnh keyframe đầu cảnh, nhất quán nhân vật/sản phẩm/bối cảnh với ảnh tham chiếu","motionPrompt":"mô tả chuyển động camera và hành động trong 5-10 giây","suggestedAssets":["tên tệp ảnh tham chiếu phù hợp"]}]}. '
          + `Lời thoại mỗi scene tối đa ${maxWords(sceneDuration, t.language)} chữ cho ${sceneDuration} giây, scene dài ngắn khác thì tính theo tỉ lệ.`
        );
        const userPrompt = [
          `Chủ đề video dài: ${topic.slice(0, 200)}`,
          shopProfile(),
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
        `Tổng lời thoại tối đa ${maxWords(duration, t.language)} chữ.`,
        shopProfile(),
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
      const sheetIndex = sheetIndexOf(t.sheetIndex);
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
      const manyScenes = t.imageUse === 'scenes';
      const rawScenes = rawScenesInput.slice(0, panelCount);
      const refPaths = referenceImages(dir, manyScenes ? [...new Set(rawScenes.map((s: any) => s?.refFileName))] : t.referenceFileNames);
      if (!refPaths.length) {
        return respond(res, 400, { error: `Cần ít nhất 1 ảnh để tạo storyboard ${gridLabel}` }, cors);
      }

      // Bảng sau nhìn bảng 1 để giữ cùng người, trang phục và bối cảnh. Ảnh của các cảnh đã đủ giới hạn tệp thì nhường chỗ cho chúng.
      const styleFile = sheetIndex > 0 && t.styleFileName && !(manyScenes && refPaths.length >= MAX_AI_FILES) ? referenceImages(dir, [t.styleFileName])[0] : undefined;
      if (!rawScenes.length) return respond(res, 400, { error: 'Chưa có danh sách cảnh cho bảng storyboard này' }, cors);

      const panelLines = Array.from({ length: panelCount }, (_, i) => {
        const row = Math.floor(i / gridSize) + 1;
        const col = (i % gridSize) + 1;
        const sc = rawScenes[i];
        const desc = String(sc?.visualPrompt || sc?.narration || `${topic || 'Product'} showcase angle ${i + 1}`).trim().slice(0, 450);
        const photo = manyScenes ? refPaths.findIndex((file) => path.basename(file) === sc?.refFileName) + 1 : 0;
        return `Row ${row} Col ${col}${photo ? ` (attached image ${photo})` : ''}: ${desc}`;
      }).join('\n');

      const prompt = [
        `Hãy tạo MỘT ảnh lưới storyboard ${gridCode} (${gridSize} cột × ${gridSize} hàng = ${panelCount} khung hình đều nhau, tỉ lệ khung hình ${format}) cho video ${manyScenes ? 'ngắn' : 'quảng cáo sản phẩm'}${topic ? ` "${topic}"` : ''}. Chỉ tạo ảnh, không cần giải thích.`,
        `CRITICAL LAYOUT RULES: Strictly ${gridSize} columns by ${gridSize} rows, identical cell dimensions, edge-to-edge full-bleed panels, NO thick borders, NO margins, NO panel numbers, NO captions, NO text, NO watermarks.`,
        manyScenes
          ? 'PHOTO FIDELITY: Each panel recreates its own attached photo as numbered below. Keep that photo\'s place, architecture, landscape, food, people and colors recognizable; only framing and moment may change. Never blend two photos into one panel. Photorealistic, natural light.'
          : 'PRODUCT CONSISTENCY: Keep the exact same product design, colors, shape, and proportions from the attached reference product photo(s) across every panel. Photorealistic commercial studio & lifestyle photography.',
        styleFile ? `CONTINUITY: The LAST attached image is storyboard sheet #1 of the same video. Keep the same people, outfits${manyScenes ? '' : ', location, light'} and color grade. Do not copy its shots.` : '',
        `Storyboard Sheet #${sheetIndex + 1} (${panelCount} sequential shots):`,
        panelLines,
      ].filter(Boolean).join('\n');

      const generated = await makeWebChatMedia('image', prompt, { files: manyScenes ? [...refPaths, ...(styleFile ? [styleFile] : [])] : styleFile ? [...refPaths.slice(0, 2), styleFile] : refPaths.slice(0, 3) });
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

  // Video sản phẩm: đưa prompt video của cả bảng (kèm ảnh storyboard 2×2) cho AI video đã chọn ở Cài đặt, AI tự dựng clip.

  /** Đúng prompt mà `storyboard-video` / `scene-media` sẽ gửi, để chủ copy sang chỗ khác; không gọi AI. */
  @Post("create/prompt-preview")
  @VideoRoute()
  async previewVideoPrompt(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để xem prompt' }, cors);
    try {
      const t = await readJsonBody(req, 131072);
      const { provider } = getWebVideoStatus();
      if (t.kind === 'sheet' && Array.isArray(t.scenes) && t.scenes.length) {
        return respond(res, 200, { prompt: sheetVideoPrompt(t, provider, !!getVideoEditor()) }, cors);
      }
      if (t.kind === 'scene' && (String(t.prompt || '').trim() || String(t.motionPrompt || '').trim())) {
        return respond(res, 200, { prompt: sceneVideoPrompt(t, provider) }, cors);
      }
      return respond(res, 400, { error: 'Chưa có cảnh nào để dựng prompt' }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 500, { error: e instanceof Error ? e.message : 'Không dựng được prompt' }, cors);
    }
  }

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
      const sheetIndex = sheetIndexOf(t.sheetIndex);
      if (!/^[0-9a-f]{32}$/.test(projectId)) return respond(res, 400, { error: 'Mã bản nháp không hợp lệ' }, cors);

      const rawScenesInput = Array.isArray(t.scenes) ? t.scenes : [];
      const gridSize = resolveGridSize(t, rawScenesInput.length);
      const panelCount = gridSize * gridSize;
      const gridLabel = gridLabelOf(gridSize);

      const webVideo = getWebVideoStatus();
      if (!webVideo.ready) return respond(res, 400, { error: webVideo.problem || 'Chưa cấu hình Browser AI web ở Cài đặt để tạo video AI' }, cors);

      const dir = path.join(PRODUCTS_DIR, projectId);
      const sheetPath = path.join(dir, path.basename(String(t.sheetFileName || '')));
      if (!/\.(jpe?g|png|webp)$/i.test(sheetPath) || !fs.existsSync(sheetPath)) {
        return respond(res, 400, { error: `Chưa có ảnh storyboard ${gridLabel} của bảng này — tạo ảnh storyboard trước` }, cors);
      }
      const rawScenes = rawScenesInput.slice(0, panelCount);
      if (!rawScenes.length) return respond(res, 400, { error: 'Chưa có danh sách cảnh cho bảng này' }, cors);

      const prompt = sheetVideoPrompt(t, webVideo.provider, !!getVideoEditor());

      const generated = await makeWebChatMedia('video', prompt, { files: [sheetPath] });
      const ext = /webm/i.test(generated.type) ? 'webm' : /quicktime|mov/i.test(generated.type) ? 'mov' : 'mp4';
      const fileName = `aivid-s${sheetIndex}-${randomBytes(5).toString('hex')}.${ext}`;
      fs.writeFileSync(path.join(dir, fileName), generated.buf);
      return respond(res, 200, { ok: true, sheetIndex, gridSize, fileName, url: `/create/assets/${projectId}/${fileName}`, provider: generated.provider }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 502, { error: e instanceof Error ? e.message : 'Tạo video AI lỗi' }, cors);
    } finally {
      release?.();
    }
  }

  /** Bước 5: Antigravity ghép mọi clip của video và dựng một lần. Không gọi AI video nên không tốn lượt. */
  @Post("create/final-edit")
  @VideoRoute()
  async finalEdit(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để dựng video' }, cors);
    try {
      const t = await readJsonBody(req, 131072);
      const projectId = String(t.projectId || '');
      if (!/^[0-9a-f]{32}$/.test(projectId)) return respond(res, 400, { error: 'Mã bản nháp không hợp lệ' }, cors);
      const names = Array.isArray(t.videoFileNames) ? t.videoFileNames : [];
      const scenes = Array.isArray(t.scenes) ? t.scenes : [];
      if (!names.length || names.length > MAX_CLIPS || Math.ceil(scenes.length / SHOTS_PER_CLIP) !== names.length) {
        return respond(res, 400, { error: 'Số clip không khớp số cảnh' }, cors);
      }
      const inputs = names.map((name: unknown) => path.join(PRODUCTS_DIR, projectId, path.basename(String(name || ''))));
      const missing = inputs.findIndex((file: string) => !/\.(mp4|mov|m4v|webm)$/i.test(file) || !fs.existsSync(file));
      if (missing >= 0) return respond(res, 400, { error: `Không thấy video của Bảng ${missing + 1}` }, cors);
      const format = ['9:16', '1:1', '16:9'].includes(String(t.format)) ? String(t.format) : '9:16';
      const edit = startAiEdit(inputs, readEditBrief(t, scenes, format, String(t.topic || '').trim().slice(0, 200)));
      if (!edit) return respond(res, 400, { error: 'Máy chưa cài Antigravity (agy)' }, cors);
      return respond(res, 200, { ok: true, ...edit }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 500, { error: e instanceof Error ? e.message : 'Không dựng được video' }, cors);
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
      const sheetIndex = sheetIndexOf(t.sheetIndex);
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
        const refPaths = referenceImages(dir, t.referenceFileNames).slice(0, 4);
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
        const requestedDuration = sceneSeconds(t.duration);
        const [imageFullPath] = referenceImages(dir, [t.imageFileName]);
        if (t.imageFileName && !imageFullPath) return respond(res, 400, { error: 'Ảnh tham chiếu phải là JPG, PNG hoặc WebP' }, cors);
        const hasSceneImage = !!imageFullPath;
        const videoPrompt = sceneVideoPrompt(t, webVideo.provider);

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
