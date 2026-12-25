-- Chỉ phân tích JSON khi tài liệu thay đổi. Giữ cả bài đang chờ Buffer trả kết quả.
CREATE VIEW erp_calendar_source AS
SELECT id, CASE
  WHEN json_extract(body, '$.status') IS NOT 'cancelled' AND EXISTS (
    SELECT 1 FROM json_each(body, '$.results') AS result
    WHERE CASE WHEN result.type='object' THEN json_extract(result.value, '$.pending') END
  ) THEN 0
  WHEN json_extract(body, '$.status')='approved' THEN CAST(json_extract(body, '$.timestamp') AS INTEGER)
END AS due
FROM (
  SELECT id, CASE WHEN json_valid(v) THEN json_extract(v, '$.content') END AS body
  FROM erp WHERE db='revidapi-operations' AND store='documents'
    AND CASE WHEN json_valid(v) THEN json_extract(v, '$.folder') END='Lịch đăng bài'
) WHERE json_valid(body);

CREATE TABLE erp_calendar (id TEXT PRIMARY KEY, due INTEGER);
CREATE INDEX erp_calendar_due ON erp_calendar(due, id) WHERE due IS NOT NULL;
INSERT INTO erp_calendar SELECT * FROM erp_calendar_source;

CREATE TRIGGER erp_calendar_insert AFTER INSERT ON erp
WHEN NEW.db='revidapi-operations' AND NEW.store='documents'
BEGIN
  INSERT INTO erp_calendar SELECT * FROM erp_calendar_source WHERE id=NEW.id;
END;

CREATE TRIGGER erp_calendar_update AFTER UPDATE OF v ON erp
WHEN NEW.db='revidapi-operations' AND NEW.store='documents'
BEGIN
  DELETE FROM erp_calendar WHERE id=NEW.id;
  INSERT INTO erp_calendar SELECT * FROM erp_calendar_source WHERE id=NEW.id;
END;

CREATE TRIGGER erp_calendar_delete AFTER DELETE ON erp
WHEN OLD.db='revidapi-operations' AND OLD.store='documents'
BEGIN
  DELETE FROM erp_calendar WHERE id=OLD.id;
END;
