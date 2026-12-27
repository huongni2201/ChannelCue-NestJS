-- Mã người gửi trong nhóm, để đồng bộ CRM bù vẫn tìm đúng đơn chờ của người đó.
ALTER TABLE messages ADD COLUMN sender TEXT;
