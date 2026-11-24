// Trang chạy ở 127.0.0.1: mọi lệnh gọi về chính cầu nối, khoá đọc từ máy nên không gõ ở đây.
const $ = (id) => document.getElementById(id);
const formatNumber = (n) => new Intl.NumberFormat('vi-VN').format(n || 0);
const formatMinutes = (g) => (g == null ? '' : `${Math.floor(g / 60)}:${String(g % 60).padStart(2, '0')}`);
async function callApi(path, body) {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.loi || `Lỗi ${r.status}`);
  return j;
}
function notify(el, text, error) { el.textContent = text; el.classList.toggle('loi', !!error); }

callApi('/may').then((m) => {
  notify($('may'), m.coKhoa ? 'Cầu nối đang chạy · đã có API key' : 'Chưa có API key trên máy: chạy lại lệnh cài ở revidapi.com/dashboard', !m.coKhoa);
  $('thuMuc').textContent = `Lưu tại: ${m.thuMuc}`;
}).catch(() => notify($('may'), 'Không gọi được cầu nối', true));

// Hướng tìm là nhóm nút như trang Nghiên cứu; "Từ tài liệu" mở ô dán tài liệu.
let searchMode = 'top';
for (const n of $('huong').querySelectorAll('button')) n.onclick = () => {
  searchMode = n.dataset.v;
  for (const m of $('huong').querySelectorAll('button')) m.setAttribute('aria-checked', String(m === n));
  $('oTaiLieu').hidden = searchMode !== 'tai-lieu';
};
const buildSearchBody = () => {
  const t = { tuKhoa: $('tu').value.trim(), huong: searchMode, khung: Number($('khung').value), doDai: $('doDai').value };
  for (const k of ['khuVuc', 'doiThu', 'thuongHieu']) if ($(k).value.trim()) t[k] = $(k).value.trim();
  if (searchMode === 'tai-lieu' && $('taiLieu').value.trim()) t.taiLieu = $('taiLieu').value.trim();
  t.nen = [...$('nen').querySelectorAll('input:checked')].map((x) => x.value);
  return t;
};

$('tim').addEventListener('submit', async (e) => {
  e.preventDefault();
  const searchBody = buildSearchBody(); if (!searchBody.nen.length) return notify($('baoTim'), 'Chọn ít nhất một nền tảng', true);
  $('nutTim').disabled = true; $('ds').replaceChildren(); $('baoCao').hidden = true;
  notify($('baoTim'), 'AI đang lập kế hoạch, tìm trên các nền tảng rồi viết báo cáo (1–2 phút)…');
  try {
    const j = await callApi('/tim', { ...searchBody, baoCao: true });
    renderReport(j.baoCao, j.ds);
    notify($('baoTim'), `Đã tìm ${(j.truyVan || []).map((t) => `“${t}”`).join(', ')}: ${j.tong} video, ${j.ds.length} ${['đúng từ khoá và hợp bộ lọc', 'gần đúng từ khoá (khớp một phần), hợp bộ lọc', 'gần đúng từ khoá, bỏ lọc ngày/độ dài'][j.noi || 0]}.`);
    for (const b of j.ds) {
      const li = document.createElement('li');
      const image = document.createElement('img'); image.alt = ''; image.loading = 'lazy'; image.referrerPolicy = 'no-referrer'; if (/^https:\/\//.test(b.anh)) image.src = b.anh;
      const infoColumn = document.createElement('div');
      const t = document.createElement('b'); t.textContent = b.tieuDe || '(không tiêu đề)';
      const p = document.createElement('span');
      p.textContent = [`[${j.ds.indexOf(b) + 1}] ${PLATFORM_NAMES[b.nen] || ''}`, b.kenh, `${formatNumber(b.xem)} xem`, `${formatNumber(b.xemGio)} xem/giờ`, b.ngay ? new Date(b.ngay).toLocaleDateString('vi-VN') : '', formatMinutes(b.giay)].filter(Boolean).join(' · ');
      infoColumn.append(t, p);
      const button = document.createElement('button'); button.type = 'button'; button.className = 'phu2'; button.textContent = 'Chọn video này';
      button.onclick = () => { $('url').value = b.link; if (!$('nganh').value) $('nganh').value = $('tu').value; $('url').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
      li.append(image, infoColumn, button); $('ds').append(li);
    }
  } catch (err) { notify($('baoTim'), err.message, true); }
  $('nutTim').disabled = false;
});

// AI tự làm: cầu nối tìm video, đọc bình luận, rút nỗi đau rồi tự xếp dựng (cùng luồng với lịch tự động).
$('nutTuLam').addEventListener('click', async () => {
  const tu = $('tu').value.trim();
  if (!tu) return notify($('baoTim'), 'Nhập bạn kinh doanh gì trước', true);
  $('nutTuLam').disabled = true; notify($('baoTim'), 'AI đang tìm và nghiên cứu…');
  try {
    const t = { ...buildSearchBody(), cheDo: $('cheDo').value, nganh: $('nganh').value.trim() || tu, soVideo: 1 };
    if ($('giong').value) t.giong = $('giong').value;
    const previous = (await callApi('/lich')).lanChay?.[0]?.luc;
    await callApi('/lich/chay-ngay', t);
    $('nhatKy').hidden = false;
    const waitTimer = setInterval(async () => {
      const attempt = (await callApi('/lich').catch(() => ({}))).lanChay?.[0];
      if (!attempt || attempt.luc === previous) return;
      $('nhatKy').textContent = attempt.nhatKy.join('\n');
      if (attempt.trangThai === 'loi') { clearInterval(waitTimer); notify($('baoTim'), attempt.nhatKy.at(-1) || 'Lỗi', true); $('nutTuLam').disabled = false; }
      if (attempt.viec?.length) { clearInterval(waitTimer); notify($('baoTim'), 'Nghiên cứu xong, đang dựng — theo dõi ở mục 2.'); $('nutTuLam').disabled = false; poll(attempt.viec[0], attempt.nhatKy); $('nhatKy').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    }, 2000);
  } catch (err) { notify($('baoTim'), err.message, true); $('nutTuLam').disabled = false; }
});

// Khung che phụ đề cũ: lưu theo tỉ lệ 0..1 của khung hình, giống trang Lồng tiếng.
let frame = [], originalFile = '', previewedUrl = '';
function drawFrame() {
  $('lopVe').replaceChildren(...frame.map((k) => Object.assign(document.createElement('div'), { className: 'k', style: `left:${k.x * 100}%;top:${k.y * 100}%;width:${k.w * 100}%;height:${k.h * 100}%` })));
  $('nutXoaKhung').hidden = !frame.length;
  notify($('baoKhung'), frame.length ? `${frame.length} khung sẽ được làm mờ` : '');
}
$('nutXem').addEventListener('click', async () => {
  const url = $('url').value.trim();
  if (!/^https?:\/\//.test(url)) return notify($('baoKhung'), 'Dán link video gốc trước', true);
  $('nutXem').disabled = true; notify($('baoKhung'), 'Đang tải video về máy…');
  try {
    const j = await callApi('/xem', { url });
    originalFile = j.ten; previewedUrl = url; frame = [];
    $('xemGoc').src = `/xem/${j.ten}`; $('manXem').hidden = false; drawFrame();
    notify($('baoKhung'), 'Tua tới chỗ có phụ đề cũ rồi kéo chuột vẽ khung lên chữ.');
  } catch (err) { notify($('baoKhung'), err.message, true); }
  $('nutXem').disabled = false;
});
$('nutXoaKhung').addEventListener('click', () => { frame = []; drawFrame(); });
$('url').addEventListener('change', () => { if ($('url').value.trim() !== previewedUrl) { frame = []; originalFile = ''; $('manXem').hidden = true; drawFrame(); } });
let dragStart = null;
$('lopVe').addEventListener('pointerdown', (e) => { const b = $('lopVe').getBoundingClientRect(); dragStart = { x: (e.clientX - b.left) / b.width, y: (e.clientY - b.top) / b.height }; $('lopVe').setPointerCapture(e.pointerId); });
$('lopVe').addEventListener('pointerup', (e) => {
  if (!dragStart) return;
  const b = $('lopVe').getBoundingClientRect(), clamp = (v) => Math.min(1, Math.max(0, v));
  const x2 = clamp((e.clientX - b.left) / b.width), y2 = clamp((e.clientY - b.top) / b.height);
  const k = { x: Math.min(dragStart.x, x2), y: Math.min(dragStart.y, y2), w: Math.abs(x2 - dragStart.x), h: Math.abs(y2 - dragStart.y) };
  dragStart = null;
  if (k.w > 0.02 && k.h > 0.01 && frame.length < 8) { frame.push(Object.fromEntries(Object.entries(k).map(([c, v]) => [c, Math.round(v * 1000) / 1000]))); drawFrame(); }
});

let viewing = null;
$('nutDung').addEventListener('click', async () => {
  const url = $('url').value.trim();
  if (!/^https?:\/\//.test(url)) return notify($('baoDung'), 'Dán link video gốc trước', true);
  $('nutDung').disabled = true;
  try {
    const t = { url, cheDo: $('cheDo').value, nen: /tiktok|douyin/.test(url) ? 'tiktok' : 'khac' };
    if ($('nganh').value.trim()) t.nganh = $('nganh').value.trim();
    if ($('giong').value) t.giong = $('giong').value;
    if ($('giong2').value) t.giong2 = $('giong2').value;
    t.cheSub = frame.length || $('cheSub').checked ? '1' : '0';
    if (frame.length && previewedUrl === url) { t.vungMo = JSON.stringify(frame); t.tepGoc = originalFile; }
    if ($('cheDo').value === 'dich' || $('cheDo').value === 'tu-dong') {
      const readNumber = (i) => Number($(i).value);
      t.lt = JSON.stringify({ ngonNgu: $('ltNgonNgu').value, tocDo: readNumber('ltTocDo'), amLuongGiongGoc: readNumber('ltGiongGoc') / 100, amLuongNhac: readNumber('ltNhac') / 100, kieuPhuDe: $('ltKieu').value, viTriPhuDe: readNumber('ltViTri'), coChu: readNumber('ltCoChu'), phong: readNumber('ltPhong'), tocDoVideo: readNumber('ltTocDoVideo'), chenPhuDe: $('ltPhuDe').checked, latNgang: $('ltLat').checked, xoaMetadata: $('ltMeta').checked });
    }
    const j = await callApi('/dung', t);
    notify($('baoDung'), j.truoc ? `Đã xếp hàng, còn ${j.truoc} video trước` : 'Đang dựng…');
    poll(j.id);
  } catch (err) { notify($('baoDung'), err.message, true); }
  $('nutDung').disabled = false;
});
function poll(id, prefixLog = []) {
  clearInterval(viewing); $('nhatKy').hidden = false;
  viewing = setInterval(async () => {
    try {
      const v = await callApi(`/viec/${id}`);
      $('nhatKy').textContent = [...prefixLog, ...v.nhatKy].join('\n'); $('nhatKy').scrollTop = 1e9;
      if (v.trangThai === 'xong') { clearInterval(viewing); notify($('baoDung'), 'Xong. Video ở mục 3.'); loadResult(); }
      if (v.trangThai === 'loi') { clearInterval(viewing); notify($('baoDung'), v.loi, true); }
    } catch { /* cầu nối khởi động lại: thử lượt sau */ }
  }, 2500);
}
async function loadResult() {
  const j = await callApi('/ket-qua').catch(() => ({ ds: [] }));
  $('ketQua').replaceChildren(...(j.ds.length ? j.ds.map((k) => {
    const o = document.createElement('div');
    const v = document.createElement('video'); v.src = k.tep; v.controls = true; v.preload = 'metadata'; v.playsInline = true;
    const a = document.createElement('a'); a.href = k.tep; a.textContent = new Date(k.luc).toLocaleString('vi-VN'); a.target = '_blank';
    o.append(v, a); return o;
  }) : [Object.assign(document.createElement('p'), { className: 'phu', textContent: 'Chưa có video nào.' })]));
}
loadResult();

fetch('/giong').then((r) => r.json()).then((ds) => {
  for (const v of Array.isArray(ds) ? ds : []) for (const id of ['giong', 'giong2']) {
    const o = document.createElement('option'); o.value = String(v.id);
    o.textContent = `${v.ten} · ${v.gioi === 'female' ? 'nữ' : v.gioi === 'male' ? 'nam' : ''} ${v.vung || ''}`.trim(); $(id).append(o);
  }
}).catch(() => {});

const showVoiceOption = () => { $('oLongTieng').hidden = !['dich', 'tu-dong'].includes($('cheDo').value); };
$('cheDo').addEventListener('change', showVoiceOption); showVoiceOption();

const PLATFORM_NAMES = { tiktok: 'TikTok', youtube: 'YouTube', instagram: 'Instagram', douyin: 'Douyin', kuaishou: 'Kuaishou' };
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** Markdown gọn cho báo cáo: tiêu đề, danh sách, bảng, đậm; [n] thành link tới video nguồn; dòng nhận định không có nguồn bị đánh dấu. */
function markdownToHtml(md, ds) {
  const renderInline = (x) => esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g, (m, x) => x.split(',').map((n) => +n).map((n) => ds[n - 1] ? `<sup><a href="${esc(ds[n - 1].link)}" target="_blank" rel="noopener">[${n}]</a></sup>` : `[${n}]`).join(''));
  const htmlParts = []; const lines = md.split('\n'); let i = 0, openList = null;
  const flushList = () => { if (openList) { htmlParts.push(`<${openList.k}>${openList.m.join('')}</${openList.k}>`); openList = null; } };
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*\|/.test(l)) {
      flushList(); const tableRows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) { if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) tableRows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => renderInline(c.trim()))); i++; }
      htmlParts.push(`<div class="bang"><table>${tableRows.map((r, k) => `<tr>${r.map((c) => k ? `<td>${c}</td>` : `<th>${c}</th>`).join('')}</tr>`).join('')}</table></div>`); continue;
    }
    let m;
    if ((m = /^(#{1,4})\s+(.*)/.exec(l))) { flushList(); htmlParts.push(`<h${Math.min(4, m[1].length + 1)}>${renderInline(m[2])}</h${Math.min(4, m[1].length + 1)}>`); }
    else if ((m = /^\s*(?:[-*]|(\d+)\.)\s+(.*)/.exec(l))) {
      const k = m[1] ? 'ol' : 'ul'; if (openList && openList.k !== k) flushList(); openList ||= { k, m: [] };
      openList.m.push(`<li>${renderInline(m[2])}${/\[\d+[\],]|theo tài liệu/.test(m[2]) ? '' : ' <span class="chuaKiem">(chưa kiểm)</span>'}</li>`);
    } else if (l.trim()) { flushList(); htmlParts.push(`<p>${renderInline(l)}</p>`); } else flushList();
    i++;
  }
  flushList(); return htmlParts.join('');
}
function renderReport(reportData, ds) {
  if (!reportData) return;
  if (!reportData.chu) { $('baoCao').hidden = false; $('noiDungBc').textContent = `Không viết được báo cáo${reportData.loi ? `: ${reportData.loi}` : ''}. Danh sách video vẫn dùng được.`; return; }
  $('noiDungBc').innerHTML = markdownToHtml(reportData.chu, ds); $('baoCao').hidden = false;
  $('nutChepBc').onclick = async () => { try { await navigator.clipboard.writeText(reportData.chu); $('nutChepBc').textContent = 'Đã chép'; } catch { $('nutChepBc').textContent = 'Không chép được'; } };
}
