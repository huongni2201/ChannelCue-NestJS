-- Đổi tên bảng và cột của Kênh Chat sang tiếng Anh. Chỉ đổi tên (metadata), không động vào dữ liệu hàng;
-- chạy trong một giao dịch nên lỗi giữa chừng thì không đổi gì. Bảng erp, erp_dem giữ nguyên.
--
-- Cũ → mới (bảng):  tai_lieu→documents  doan→document_chunks  cuoc→conversations  tin→messages
--                   nho_khach→customer_memory  hoc→learned_answers  ve→tickets  nhat_ky→journal  da_nhac→reminded
ALTER TABLE tai_lieu RENAME TO documents;
ALTER TABLE documents RENAME COLUMN ten TO name;
ALTER TABLE documents RENAME COLUMN chu TO content;
ALTER TABLE documents RENAME COLUMN luc TO saved_at;

ALTER TABLE doan RENAME TO document_chunks;
ALTER TABLE document_chunks RENAME COLUMN ten TO document_name;
ALTER TABLE document_chunks RENAME COLUMN chu TO content;
ALTER TABLE document_chunks RENAME COLUMN chi_muc TO search_vector;
ALTER INDEX doan_tim RENAME TO document_chunks_search;
ALTER INDEX doan_ten RENAME TO document_chunks_document;

ALTER TABLE cuoc RENAME TO conversations;
ALTER TABLE conversations RENAME COLUMN khoa TO key;
ALTER TABLE conversations RENAME COLUMN kenh TO channel;
ALTER TABLE conversations RENAME COLUMN ma TO contact_id;
ALTER TABLE conversations RENAME COLUMN ten TO name;
ALTER TABLE conversations RENAME COLUMN loai TO kind;
ALTER TABLE conversations RENAME COLUMN tiep_quan_den TO human_takeover_until;
ALTER TABLE conversations RENAME COLUMN chua_doc TO unread_count;
ALTER TABLE conversations RENAME COLUMN tin_cuoi TO last_message;
ALTER TABLE conversations RENAME COLUMN luc TO updated_at;
ALTER TABLE conversations RENAME COLUMN ghi_nho TO memory;
ALTER TABLE conversations RENAME COLUMN giao TO assignee;
ALTER TABLE conversations RENAME COLUMN the TO tags;
ALTER TABLE conversations RENAME COLUMN xong TO resolved;
ALTER INDEX cuoc_luc RENAME TO conversations_updated_at;

ALTER TABLE tin RENAME TO messages;
ALTER TABLE messages RENAME COLUMN khoa TO conversation_key;
ALTER TABLE messages RENAME COLUMN vai TO role;
ALTER TABLE messages RENAME COLUMN chu TO text;
ALTER TABLE messages RENAME COLUMN luc TO sent_at;
ALTER TABLE messages RENAME COLUMN token TO tokens;
ALTER TABLE messages RENAME COLUMN nguon TO source;
ALTER INDEX tin_khoa RENAME TO messages_conversation;

ALTER TABLE nho_khach RENAME TO customer_memory;
ALTER TABLE customer_memory RENAME COLUMN nguoi TO person;
ALTER TABLE customer_memory RENAME COLUMN ghi_nho TO memory;
ALTER TABLE customer_memory RENAME COLUMN luc TO updated_at;

ALTER TABLE hoc RENAME TO learned_answers;
ALTER TABLE learned_answers RENAME COLUMN hoi TO question;
ALTER TABLE learned_answers RENAME COLUMN tra TO answer;
ALTER TABLE learned_answers RENAME COLUMN trang TO status;
ALTER TABLE learned_answers RENAME COLUMN khoa TO conversation_key;
ALTER TABLE learned_answers RENAME COLUMN luc TO created_at;
ALTER INDEX hoc_trang RENAME TO learned_answers_status;

ALTER TABLE ve RENAME TO tickets;
ALTER TABLE tickets RENAME COLUMN so TO ticket_no;
ALTER TABLE tickets RENAME COLUMN khoa TO conversation_key;
ALTER TABLE tickets RENAME COLUMN hoi TO question;
ALTER TABLE tickets RENAME COLUMN ten TO customer_name;
ALTER TABLE tickets RENAME COLUMN luc TO created_at;
ALTER TABLE tickets RENAME COLUMN xong TO resolved;
ALTER SEQUENCE ve_so_seq RENAME TO ticket_no_seq;

ALTER TABLE nhat_ky RENAME TO journal;
ALTER TABLE journal RENAME COLUMN luc TO logged_at;
ALTER TABLE journal RENAME COLUMN du_lieu TO data;

ALTER TABLE da_nhac RENAME TO reminded;
ALTER TABLE reminded RENAME COLUMN loai TO kind;
ALTER TABLE reminded RENAME COLUMN khoa TO item_key;
ALTER TABLE reminded RENAME COLUMN luc TO reminded_at;
