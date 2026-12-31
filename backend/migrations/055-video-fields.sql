-- Dự án và video theo lĩnh vực. Không có dòng nghĩa là của lĩnh vực mặc định.
ALTER TABLE video_projects ADD COLUMN field_id text NOT NULL DEFAULT 'default';
CREATE TABLE video_outputs (id text PRIMARY KEY, field_id text NOT NULL);
