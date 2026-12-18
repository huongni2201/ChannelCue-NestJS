ALTER TABLE cc_account_locks ADD COLUMN owner TEXT;
CREATE INDEX cc_locks_owner ON cc_account_locks(owner);

-- Kết thúc, huỷ và thu hồi việc đều giải phóng đúng lượt đã nhận.
CREATE TRIGGER cc_release_claim AFTER UPDATE OF locked_by ON cc_tasks
WHEN OLD.locked_by IS NOT NULL AND NEW.locked_by IS NOT OLD.locked_by
BEGIN
  DELETE FROM cc_account_locks WHERE owner = OLD.locked_by;
END;

CREATE TRIGGER cc_delete_claim AFTER DELETE ON cc_tasks WHEN OLD.locked_by IS NOT NULL
BEGIN
  DELETE FROM cc_account_locks WHERE owner = OLD.locked_by;
END;
