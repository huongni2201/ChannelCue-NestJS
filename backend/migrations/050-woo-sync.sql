-- WooCommerce: đã kéo bù đơn tới đâu (date_modified_gmt mới nhất) và kết quả lần kéo gần nhất. Luôn một dòng.
CREATE TABLE woo_sync (
  id integer PRIMARY KEY CHECK (id = 1),
  modified_after text,
  synced_at integer,
  error text
);
