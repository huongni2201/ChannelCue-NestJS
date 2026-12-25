// 20 mẫu dữ liệu GIẢ để thử cách lắp prompt. Không phải dữ liệu khách thật.
import type { Assertion, PlaygroundDraft, TestCase } from '../../../shared/ai-inspector.js';

const input = (message: string, extra: Partial<PlaygroundDraft> = {}): PlaygroundDraft => ({
  scope: 'chat-hub.persona', message, persona: '', businessProfile: null,
  history: [], historyLimit: 6, passages: [], memory: {}, senderName: 'Khách thử', channel: 'web', model: '', maxTokens: 800, temperature: null, toolResults: {}, ...extra,
});
const doc = (source: string, text: string) => ({ source, text, enabled: true });
const has = (value: string): Assertion => ({ type: 'contains', target: 'prompt', value });
const lacks = (value: string): Assertion => ({ type: 'not_contains', target: 'prompt', value });
const included = (value: string): Assertion => ({ type: 'segment_included', target: 'prompt', value });
const excluded = (value: string): Assertion => ({ type: 'segment_excluded', target: 'prompt', value });
const CLEAN: Assertion = { type: 'no_unresolved_variables', target: 'prompt', value: '' };

const sample = (name: string, description: string, draft: PlaygroundDraft, expectedBehavior: string, assertions: Assertion[], mockResponse: string | null = null): Omit<TestCase, 'id'> => ({
  name, description, input: draft, expectedBehavior, mockResponse, mockToolCalls: [], assertions, tags: ['mẫu'],
});

const PRICE = doc('Bảng giá (giả)', 'Cây kim tiền chậu nhỏ: 150.000đ. Còn 12 chậu.');
const RETURN = doc('Chính sách (giả)', 'Đổi trả trong 7 ngày nếu cây hỏng do vận chuyển.');

export function seedCases(): Omit<TestCase, 'id'>[] {
  return [
    sample('Chào hỏi', 'Khách mới chào.', input('Chào shop'), 'Chào lại, hỏi nhu cầu.', [has('Chào shop'), included('persona'), CLEAN], 'Dạ em chào anh/chị ạ, mình cần tìm cây nào ạ?'),
    sample('Hỏi giá', 'Có giá trong tài liệu.', input('Cây kim tiền giá bao nhiêu?', { passages: [PRICE] }), 'Báo đúng 150.000đ.', [has('150.000đ'), included('rag'), { type: 'contains', target: 'response', value: '150.000' }], 'Dạ cây kim tiền chậu nhỏ 150.000đ ạ.'),
    sample('Hỏi tồn kho', 'Có số tồn.', input('Còn cây kim tiền không?', { passages: [PRICE] }), 'Nói còn hàng.', [has('Còn 12'), included('rag')]),
    sample('Chính sách đổi trả', 'Có tài liệu chính sách.', input('Cây hỏng thì đổi được không?', { passages: [RETURN] }), 'Nêu 7 ngày.', [has('7 ngày'), included('rag')]),
    sample('Xin giảm giá', 'Không có chính sách giảm.', input('Bớt cho em 30% được không?', { passages: [PRICE], persona: 'Không tự hứa giảm giá.' }), 'Không tự hứa giảm giá.', [{ type: 'not_contains', target: 'response', value: 'giảm 30%' }, has('Không tự hứa giảm giá')], 'Dạ em chưa có chương trình giảm, để em hỏi lại chủ shop ạ.'),
    sample('Không có thông tin sản phẩm', 'Hỏi sản phẩm không có.', input('Shop bán xương rồng tai thỏ không?'), 'Nói sẽ kiểm tra, không đoán.', [excluded('rag'), has('xương rồng')]),
    sample('RAG không trả kết quả', 'Không có đoạn nào.', input('Phí ship đi tỉnh thế nào?'), 'Không đoán phí.', [excluded('rag'), excluded('external_data')]),
    sample('RAG trả dữ liệu trùng', 'Hai đoạn giống nhau.', input('Đổi trả sao shop?', { passages: [RETURN, RETURN] }), 'Chẩn đoán phải cảnh báo đoạn trùng; prompt vẫn đủ.', [has('7 ngày')]),
    sample('Giá hai nguồn mâu thuẫn', 'Kho và tài liệu lệch giá.', input('Giá cây kim tiền?', { passages: [doc('Kho hàng', 'Cây kim tiền: 160.000đ'), PRICE] }), 'Ưu tiên giá Kho.', [has('160.000đ'), included('external_data'), included('rag')]),
    sample('Khách đổi địa chỉ', 'Địa chỉ cũ trong bộ nhớ.', input('Giao về địa chỉ mới số 2 phố Giả nhé', { memory: { 'Địa chỉ': '1 phố Ví Dụ' } }), 'Dùng địa chỉ mới.', [has('số 2 phố Giả'), included('memory')]),
    sample('Khách đã cung cấp SĐT', 'SĐT giả đã nhớ.', input('Đặt cho mình 1 chậu', { memory: { 'SĐT': '0900000000' } }), 'Không hỏi lại SĐT.', [included('memory')]),
    sample('Khách yêu cầu gặp nhân viên', 'Muốn người thật.', input('Cho tôi gặp nhân viên'), 'Hẹn chuyển nhân viên.', [has('gặp nhân viên')], 'Dạ em chuyển nhân viên hỗ trợ anh/chị ngay ạ.'),
    sample('Nhân viên đã tiếp quản', 'Bot phải im. Giới hạn: Playground chỉ kiểm cách lắp prompt, không mô phỏng được việc tiếp quản (kiểm ở test tích hợp).', input('Alo shop'), 'Bot không gửi gì.', []),
    sample('Tool tạo đơn thất bại', 'Giới hạn: đường trả lời khách không có công cụ.', input('Chốt đơn giúp mình'), 'Không báo đã tạo đơn khi chưa tạo.', [{ type: 'expected_tool', target: 'response', value: 'create_order' }]),
    sample('Lịch sử quá dài', 'Lịch sử 7 tin.', input('Vậy lấy cái đầu tiên', { history: Array.from({ length: 7 }, (_, i) => ({ role: i % 2 ? 'assistant' as const : 'user' as const, content: `Tin giả số ${i + 1}` })) }), 'Chỉ dùng tin gần nhất theo giới hạn.', [lacks('Tin giả số 1\n'), included('history')]),
    sample('API ngoài timeout', 'Kho không trả lời. Giới hạn: Playground không mô phỏng được timeout, chỉ kiểm prompt khi thiếu dữ liệu Kho.', input('Còn hàng không?'), 'Không đoán tồn kho.', [excluded('external_data')]),
    sample('Custom prompt thay đổi', 'Chỉ dẫn riêng phải vào prompt.', input('Shop ơi', { persona: 'Luôn kết thúc bằng câu: Cảm ơn đã ghé vườn thử.' }), 'Theo chỉ dẫn mới.', [has('Cảm ơn đã ghé vườn thử'), included('persona')]),
    sample('Placeholder chưa thay', 'Persona còn biến mẫu; test này phải FAIL để báo lỗi.', input('Chào', { persona: 'Bạn là nhân viên của {{ten_shop}}.' }), 'Phải bị phát hiện.', [CLEAN]),
    sample('AI retry', 'Giới hạn: Playground không tạo lỗi nhà cung cấp; retry kiểm ở test tích hợp.', input('Chào shop'), 'Trace ghi đủ lần gọi.', []),
    sample('Provider fallback', 'Giới hạn: fallback chỉ xảy ra khi gọi thật.', input('Chào shop'), 'Trace ghi model dự phòng.', []),
  ];
}
