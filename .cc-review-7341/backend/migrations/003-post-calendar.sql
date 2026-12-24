-- Chỉ phân tích JSON khi tài liệu thay đổi. Giữ cả bài đang chờ Buffer trả kết quả.
CREATE VIEW erp_calendar_source AS
SELECT id, CASE
  WHEN json_extract(body, '$.tt') IS NOT 'huy' AND EXISTS (
    SELECT 1 FROM json_each(body, '$.ketQua') AS result
    WHERE CASE WHEN result.type='object' THEN json_extract(result.value, '$.cho') END
  ) THEN 0
  WHEN json_extract(body, '$.tt')='duyet' THEN CAST(json_extract(body, '$.luc') AS INTEGER)
END AS due
FROM (
  SELECT id, CASE WHEN json_valid(v) THEN json_extract(v, '$.noiDung') END AS body
  FROM erp WHERE db='revidapi-vanhanh' AND kho='taiLieu'
    AND CASE WHEN json_valid(v) THEN json_extract(v, '$.thuMuc') END='Lịch đăng bài'
) WHERE json_valid(body);

CREATE TABLE erp_calendar (id TEXT PRIMARY KEY, due INTEGER);
CREATE INDEX erp_calendar_due ON erp_calendar(due, id) WHERE due IS NOT NULL;
INSERT INTO erp_calendar SELECT * FROM erp_calendar_source;

CREATE TRIGGER erp_calendar_insert AFTER INSERT ON erp
WHEN NEW.db='revidapi-vanhanh' AND NEW.kho='taiLieu'
BEGIN
  INSERT INTO erp_calendar SELECT * FROM erp_calendar_source WHERE id=NEW.id;
END;

CREATE TRIGGER erp_calendar_update AFTER UPDATE OF v ON erp
WHEN NEW.db='revidapi-vanhanh' AND NEW.kho='taiLieu'
BEGIN
  DELETE FROM erp_calendar WHERE id=NEW.id;
  INSERT INTO erp_calendar SELECT * FROM erp_calendar_source WHERE id=NEW.id;
END;

CREATE TRIGGER erp_calendar_delete AFTER DELETE ON erp
WHEN OLD.db='revidapi-vanhanh' AND OLD.kho='taiLieu'
BEGIN
  DELETE FROM erp_calendar WHERE id=OLD.id;
END;
