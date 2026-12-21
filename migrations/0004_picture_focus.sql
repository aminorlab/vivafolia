-- Pictures: where the photo is cropped around (the focus point, as a percentage across and down), and the size of a
-- country tile photo. 50 / 50 is the middle.
ALTER TABLE listings  ADD COLUMN image_focus_x INTEGER NOT NULL DEFAULT 50 CHECK (image_focus_x BETWEEN 0 AND 100);
ALTER TABLE listings  ADD COLUMN image_focus_y INTEGER NOT NULL DEFAULT 50 CHECK (image_focus_y BETWEEN 0 AND 100);
ALTER TABLE countries ADD COLUMN image_w INTEGER;
ALTER TABLE countries ADD COLUMN image_h INTEGER;
ALTER TABLE countries ADD COLUMN image_focus_x INTEGER NOT NULL DEFAULT 50 CHECK (image_focus_x BETWEEN 0 AND 100);
ALTER TABLE countries ADD COLUMN image_focus_y INTEGER NOT NULL DEFAULT 50 CHECK (image_focus_y BETWEEN 0 AND 100);
