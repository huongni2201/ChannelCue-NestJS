-- WooCommerce: lần cuối nhận webhook đúng chữ ký và lần cuối từ chối.
ALTER TABLE woo_sync ADD COLUMN received_at integer;
ALTER TABLE woo_sync ADD COLUMN rejected_at integer;
