-- Vivafolia v1 — SAMPLE data for local development and demos (generated from js/data.js).
-- Load AFTER the migrations (0001 schema, 0002 all countries):  npx wrangler d1 execute vivafolia --local --file seed/sample_data.sql
-- Makes the 5 sample countries live (with intros and sample photos) and adds sample listings.
-- Do NOT load into production as-is: official_url values are site roots, not exact event pages,
-- and every listing must be re-checked against its source before launch.

PRAGMA defer_foreign_keys = ON;

INSERT INTO countries (id, slug, name, region, tz, image_key, image_credit, image_alt, intro, is_live, sort) VALUES
('sg', 'singapore', 'Singapore', 'Southeast Asia', 'Asia/Singapore', NULL, NULL, NULL, 'Small, packed and multicultural: light-ups, religious festivals and arts weeks all year.', 1, 1),
('my', 'malaysia', 'Malaysia', 'Southeast Asia', 'Asia/Kuala_Lumpur', NULL, NULL, NULL, 'Temple festivals, harvest celebrations and Borneo culture across the peninsula and Sarawak.', 1, 2),
('th', 'thailand', 'Thailand', 'Southeast Asia', 'Asia/Bangkok', 'countries/th.jpg', 'Sample photo — replace and credit before launch', 'Lanterns over a temple at dusk', 'Water fights, lanterns and flower parades, especially around Chiang Mai.', 1, 3),
('kr', 'south-korea', 'South Korea', 'East Asia', 'Asia/Seoul', NULL, NULL, NULL, 'Lantern streams, winter ice festivals and lively street celebrations.', 1, 4),
('jp', 'japan', 'Japan', 'East Asia', 'Asia/Tokyo', 'countries/jp.jpg', 'Sample photo — replace and credit before launch', 'Snowy street lit by lanterns at night', 'Snow sculptures, summer matsuri and lit-up winter towns.', 1, 5),
('id', 'indonesia', 'Indonesia', 'Southeast Asia', 'Asia/Jakarta', NULL, NULL, NULL, '', 0, 6)
ON CONFLICT(id) DO UPDATE SET image_key = excluded.image_key, image_credit = excluded.image_credit,
  image_alt = excluded.image_alt, intro = excluded.intro, is_live = excluded.is_live, sort = excluded.sort;

-- Taiwan is a launch country still being filled in: its address shows the Coming soon page, not a 404.
UPDATE countries SET coming_soon = 1 WHERE id = 'tw';

INSERT INTO categories (id, label, sort, bg, ink, svg) VALUES
('lights', 'Lights', 1, '#244B50', '#FFFFFF', '<path d="M4 14 Q24 30 44 14" fill="none" stroke="#3E6B70" stroke-width="1.6"></path><g fill="#F3BA96"><circle cx="11" cy="21" r="3.2"></circle><circle cx="20" cy="25" r="3.2"></circle><circle cx="29" cy="25" r="3.2"></circle><circle cx="38" cy="21" r="3.2"></circle></g><path d="M4 30 Q24 46 44 30" fill="none" stroke="#3E6B70" stroke-width="1.6"></path><g fill="#F6CDB2"><circle cx="15" cy="39" r="2.6"></circle><circle cx="33" cy="39" r="2.6"></circle></g>'),
('street', 'Street', 2, '#D95D45', '#FFFFFF', '<path d="M2 10 Q24 22 46 10" fill="none" stroke="#F8EBDD" stroke-width="1.6"></path><g fill="#F8EBDD"><path d="M8 13l4 12 4-11z"></path><path d="M20 16l4 12 4-12z"></path><path d="M32 14l4 11 4-12z"></path></g><g fill="#F3BA96"><circle cx="12" cy="38" r="2"></circle><circle cx="26" cy="42" r="2"></circle><circle cx="38" cy="36" r="2"></circle></g>'),
('heritage', 'Heritage', 3, '#F8EBDD', '#244B50', '<path d="M24 3v5" stroke="#D95D45" stroke-width="2" stroke-linecap="round"></path><path d="M9 17 Q24 6 39 17Z" fill="#D95D45"></path><rect x="15" y="17" width="18" height="7" fill="#E98243"></rect><path d="M5 29 Q24 18 43 29Z" fill="#D95D45"></path><rect x="11" y="29" width="26" height="11" fill="#E98243"></rect><rect x="21" y="32" width="6" height="8" rx="3" fill="#244B50"></rect><rect x="4" y="40" width="40" height="3" rx="1.5" fill="#244B50"></rect>'),
('cultural', 'Cultural', 4, '#286C70', '#FFFFFF', '<rect x="12" y="14" width="24" height="24" rx="4" fill="#F3BA96"></rect><path d="M12 22h24M12 30h24" stroke="#D95D45" stroke-width="2"></path><path d="M18 14l6 8 6-8M18 38l6-8 6 8" fill="none" stroke="#244B50" stroke-width="1.6"></path><path d="M8 8l8 6M40 8l-8 6" stroke="#F8EBDD" stroke-width="2.5" stroke-linecap="round"></path>'),
('music', 'Music', 5, '#E98243', '#FFFFFF', '<g fill="#F8EBDD"><circle cx="15" cy="34" r="5"></circle><circle cx="33" cy="30" r="5"></circle></g><path d="M20 34V12l18-4v22" fill="none" stroke="#F8EBDD" stroke-width="3"></path><path d="M20 17l18-4" stroke="#F8EBDD" stroke-width="3"></path>'),
('fire', 'Fire', 6, '#1B3A3E', '#FFFFFF', '<path d="M24 5c8 9 12 16 12 24a12 12 0 0 1-24 0c0-6 3-10 7-14 0 5 2 8 5 9-2-6 0-12 0-19z" fill="#E98243"></path><path d="M24 23c4 5 6 8 6 12a6 6 0 0 1-12 0c0-4 2-7 6-12z" fill="#F3BA96"></path><g fill="#D95D45"><circle cx="10" cy="12" r="1.8"></circle><circle cx="39" cy="9" r="1.8"></circle><circle cx="41" cy="22" r="1.3"></circle><circle cx="7" cy="26" r="1.3"></circle></g>'),
('food', 'Food', 7, '#F3BA96', '#244B50', '<g fill="none" stroke="#FFFEFC" stroke-width="2.2" stroke-linecap="round"><path d="M15 6c-3 3 3 5 0 9"></path><path d="M23 4c-3 3 3 5 0 9"></path></g><path d="M34 4 L29 21 M41 6 L33 21" stroke="#244B50" stroke-width="2.2" stroke-linecap="round"></path><path d="M5 21h38c0 10-8 18-19 18S5 31 5 21z" fill="#D95D45"></path><path d="M9 27h30" stroke="#E98243" stroke-width="2"></path><rect x="16" y="39" width="16" height="3" rx="1.5" fill="#244B50"></rect>'),
('seasonal', 'Seasonal', 8, '#D4E1E0', '#244B50', '<g fill="#D95D45"><circle cx="14" cy="9" r="4"></circle><circle cx="20" cy="14" r="4"></circle><circle cx="18" cy="21" r="4"></circle><circle cx="10" cy="21" r="4"></circle><circle cx="8" cy="14" r="4"></circle></g><circle cx="14" cy="16" r="3" fill="#F3BA96"></circle><g stroke="#286C70" stroke-width="2" stroke-linecap="round"><path d="M36 15v18M27 24h18M29.6 17.6l12.8 12.8M42.4 17.6l-12.8 12.8"></path></g><path d="M7 43c2-9 9-13 17-13-1 8-8 13-17 13z" fill="#E98243"></path><path d="M8 42l11-8" stroke="#D4E1E0" stroke-width="1.4"></path>');

INSERT INTO settings (key, value) VALUES
('recheck_source_days','30'), ('recheck_soon_days','42'), ('recheck_soon_every','7'),
('recheck_uncertain_days','90'), ('recheck_uncertain_every','14'), ('publish_source_max_days','60'),
('removal_reply_working_days','2'), ('report_link_days','30'),
('duplicate_warning','1'), ('auto_publish_fixed_editions','1'), ('monthly_reports','1'), ('report_ranking_line','1'),
('email_from_name','Angie at Vivafolia'), ('email_from_address','notifications@vivafolia.com'), ('email_reply_to','hello@vivafolia.com');

INSERT INTO team_members (email, role, created_at) VALUES ('aminorlab@gmail.com', 'owner', '2026-11-01T00:00:00Z'), ('hello@vivafolia.com', 'owner', '2026-11-01T00:00:00Z');

INSERT INTO saved_replies (title, body, sort) VALUES
('Thanks, fixed', 'Thanks {name}, you''re right. The listing now shows {change}.', 1),
('Need a source', 'Thanks! Could you send a link to where this is announced?', 2),
('Claim approved', 'Your listing is now marked as confirmed by the organiser. Send corrections any time and we''ll update it the same day.', 3),
('Removed', 'We''ve taken {listing} off Vivafolia. Sorry for any trouble.', 4);

INSERT INTO series (id, country_id, date_pattern, pattern_rule, usually_text, usual_month, created_at) VALUES
('christmas-on-a-great-street', 'sg', 'announced', NULL, 'Usually mid-November to early January', 11, '2026-11-29T00:00:00Z'),
('christmas-wonderland', 'sg', 'announced', NULL, 'Usually late November to early January', 11, '2026-11-29T00:00:00Z'),
('gardens-a-glow', 'sg', 'announced', NULL, 'Usually December', 12, '2026-11-29T00:00:00Z'),
('seoul-lantern-festival', 'kr', 'announced', NULL, 'Usually mid-December to January', 12, '2026-11-29T00:00:00Z'),
('hwacheon-sancheoneo-ice-festival', 'kr', 'announced', NULL, 'Usually most of January', 1, '2026-11-29T00:00:00Z'),
('light-to-night-singapore', 'sg', 'announced', NULL, 'Usually January, during Singapore Art Week', 1, '2026-11-29T00:00:00Z'),
('singapore-art-week', 'sg', 'announced', NULL, 'Usually late January', 1, '2026-11-29T00:00:00Z'),
('thaipusam-singapore', 'sg', 'calendar', NULL, 'Usually January or February (Tamil month of Thai)', 1, '2026-11-29T00:00:00Z'),
('thaipusam-batu-caves', 'my', 'calendar', NULL, 'Usually January or February (Tamil month of Thai)', 1, '2026-11-29T00:00:00Z'),
('art-sg', 'sg', 'announced', NULL, 'Usually late January, during Singapore Art Week', 1, '2026-11-29T00:00:00Z'),
('sapporo-snow-festival', 'jp', 'announced', NULL, 'Usually early February', 2, '2026-11-29T00:00:00Z'),
('chiang-mai-flower-festival', 'th', 'weekday_rule', 'FREQ=YEARLY;BYMONTH=2;BYDAY=1FR', 'Usually the first weekend of February', 2, '2026-11-29T00:00:00Z'),
('otaru-snow-light-path', 'jp', 'announced', NULL, 'Usually early to mid-February', 2, '2026-11-29T00:00:00Z'),
('chingay-parade', 'sg', 'announced', NULL, 'Usually February', 2, '2026-11-29T00:00:00Z'),
('songkran-chiang-mai', 'th', 'fixed', '04-13/04-15', '13–15 April every year', 4, '2026-11-29T00:00:00Z'),
('borneo-cultural-festival', 'my', 'announced', NULL, 'Usually July', 7, '2026-11-29T00:00:00Z');

-- Lunar/religious dates: copied from an official source, never computed. Re-verify before launch.
INSERT INTO calendar_dates (series_id, year, start_date, end_date, source_url, entered_by, entered_at) VALUES
('thaipusam-singapore', 2027, '2027-01-22', NULL, 'https://visitsingapore.com', 'you@vivafolia.com', '2026-11-29T00:00:00Z'),
('thaipusam-batu-caves', 2027, '2027-01-22', NULL, 'https://malaysia.travel', 'you@vivafolia.com', '2026-11-29T00:00:00Z');

-- Festivals first, so "During a festival" links resolve.
INSERT INTO listings (id, series_id, edition_year, kind, name, type_label, category_id, festival_id, one_line, country_id, location_scope, venue_name, street, postal_code, locality, admin_area, date_status, start_date, end_date, typical_month, times_mode, recurrence, change_status, rescheduled_from, when_override, cost_text, is_free, official_url, status, organiser_name, claimed_at, claimed_by_email, created_at, updated_at, published_at) VALUES
('christmas-on-a-great-street-2026', 'christmas-on-a-great-street', 2026, 'festival', 'Christmas on A Great Street', 'Holiday light-up', 'lights', NULL, 'Orchard Road strung with lights for the holidays — best walked after dark.', 'sg', 'area', 'Orchard Road', '', '', 'Singapore', '', 'confirmed', '2026-11-17', '2027-01-03', NULL, 'all_day', NULL, 'none', NULL, NULL, 'Free', 1, 'https://christmas.orchardroad.org', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('christmas-wonderland-2026', 'christmas-wonderland', 2026, 'event', 'Christmas Wonderland', 'Festive fair', 'seasonal', NULL, 'A festive fair under the Supertrees, with rides and light displays.', 'sg', 'address', 'Gardens by the Bay', '18 Marina Gardens Drive', '018953', 'Singapore', '', 'confirmed', '2026-11-27', '2027-01-03', NULL, 'all_day', NULL, 'none', NULL, NULL, 'Ticketed', 0, 'https://gardensbythebay.com.sg', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('gardens-a-glow-2026', 'gardens-a-glow', 2026, 'event', 'Gardens-A-Glow', 'Light show', 'lights', NULL, 'The Botanic Gardens lit up for the year end. Go after sunset.', 'sg', 'address', 'Singapore Botanic Gardens', '1 Cluny Road', '259569', 'Singapore', '', 'confirmed', '2026-12-05', '2027-01-03', NULL, 'all_day', NULL, 'none', NULL, NULL, 'See official site', 0, 'https://nparks.gov.sg', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('seoul-lantern-festival-2026', 'seoul-lantern-festival', 2026, 'festival', 'Seoul Lantern Festival', 'Lantern festival', 'lights', NULL, 'Lantern installations glowing along the city’s central stream through winter.', 'kr', 'area', 'Cheonggyecheon Stream', '', '', 'Seoul', '', 'confirmed', '2026-12-11', '2027-01-31', NULL, 'all_day', NULL, 'none', NULL, NULL, 'Free', 1, 'https://visitkorea.or.kr', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('hwacheon-sancheoneo-ice-festival-2027', 'hwacheon-sancheoneo-ice-festival', 2027, 'festival', 'Hwacheon Sancheoneo Ice Festival', 'Winter festival', 'seasonal', NULL, 'Ice fishing for mountain trout on a frozen stream, plus sledding and snow play.', 'kr', 'area', 'Hwacheoncheon Stream', '', '', 'Hwacheon', 'Gangwon', 'confirmed', '2027-01-09', '2027-01-31', NULL, 'all_day', NULL, 'none', NULL, NULL, 'See official site', 0, 'https://visitkorea.or.kr', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('singapore-art-week-2027', 'singapore-art-week', 2027, 'festival', 'Singapore Art Week', 'Art festival', 'cultural', NULL, 'Ten days of exhibitions, tours and late nights across the island.', 'sg', 'country', '', '', '', '', '', 'confirmed', '2027-01-21', '2027-01-31', NULL, 'all_day', NULL, 'none', NULL, NULL, 'Many events free', 0, 'https://nac.gov.sg', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('thaipusam-singapore-2027', 'thaipusam-singapore', 2027, 'festival', 'Thaipusam', 'Religious festival', 'heritage', NULL, 'A devotional foot procession from Little India to Tank Road. Watch respectfully.', 'sg', 'area', 'Serangoon Road to Tank Road (usual route)', '', '', 'Singapore', '', 'confirmed', '2027-01-22', NULL, NULL, 'all_day', NULL, 'none', NULL, NULL, 'Free', 1, 'https://visitsingapore.com', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('thaipusam-batu-caves-2027', 'thaipusam-batu-caves', 2027, 'festival', 'Thaipusam at Batu Caves', 'Religious festival', 'heritage', NULL, 'Devotees carry kavadi up the 272 steps to the cave temple. Arrive early.', 'my', 'address', 'Batu Caves', '', '', 'Batu Caves', 'Selangor', 'confirmed', '2027-01-22', NULL, NULL, 'all_day', NULL, 'none', NULL, NULL, 'Free', 1, 'https://malaysia.travel', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('sapporo-snow-festival-2027', 'sapporo-snow-festival', 2027, 'festival', 'Sapporo Snow Festival', 'Winter festival', 'seasonal', NULL, 'Giant snow sculptures down Odori Park, lit up in the evenings.', 'jp', 'area', 'Odori Park, Susukino & Tsudome', '', '', 'Sapporo', 'Hokkaido', 'confirmed', '2027-02-04', '2027-02-11', NULL, 'tba', NULL, 'none', NULL, NULL, 'Free entry to main sites', 1, 'https://sapporo.travel', 'published', 'Sapporo Snow Festival Executive Committee', NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('chiang-mai-flower-festival-2027', 'chiang-mai-flower-festival', 2027, 'festival', 'Chiang Mai Flower Festival', 'Flower festival', 'seasonal', NULL, 'Flower-covered floats parade round the old city; gardens fill the park.', 'th', 'address', 'Nong Buak Haad Park', '', '', 'Chiang Mai', 'Chiang Mai', 'expected', '2027-02-05', '2027-02-07', NULL, 'all_day', NULL, 'none', NULL, NULL, 'Free', 1, 'https://tourismthailand.org', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('otaru-snow-light-path-2027', 'otaru-snow-light-path', 2027, 'event', 'Otaru Snow Light Path', 'Light show', 'lights', NULL, 'Candles and snow lanterns line the old canal town after dark.', 'jp', 'area', 'Otaru Canal and around town', '', '', 'Otaru', 'Hokkaido', 'confirmed', '2027-02-06', '2027-02-13', NULL, 'all_day', NULL, 'none', NULL, NULL, 'See official site', 0, 'https://sapporo.travel', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('symphony-in-the-gardens', NULL, NULL, 'event', 'Symphony in the Gardens', 'Concert', 'music', NULL, 'The Singapore Symphony Orchestra outdoors by the lake. Bring a picnic mat.', 'sg', 'address', 'Symphony Stage, Singapore Botanic Gardens', '1 Cluny Road', '259569', 'Singapore', '', 'confirmed', '2027-02-20', NULL, NULL, 'start_end', NULL, 'none', NULL, NULL, 'Free', 1, 'https://sso.org.sg', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('chingay-parade-2027', 'chingay-parade', 2027, 'festival', 'Chingay Parade', 'Street parade', 'street', NULL, 'Singapore’s big multicultural street parade, held around Chinese New Year.', 'sg', 'country', '', '', '', '', '', 'tba', NULL, NULL, NULL, 'tba', NULL, 'none', NULL, NULL, 'Ticketed last year', 0, 'https://chingay.gov.sg', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('songkran-chiang-mai-2027', 'songkran-chiang-mai', 2027, 'festival', 'Songkran', 'New Year festival', 'heritage', NULL, 'Thai New Year: temple blessings in the morning, water fights by afternoon.', 'th', 'area', 'Around the old city moat', '', '', 'Chiang Mai', 'Chiang Mai', 'confirmed', '2027-04-13', '2027-04-15', NULL, 'all_day', NULL, 'none', NULL, NULL, 'Free', 1, 'https://tourismthailand.org', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('borneo-cultural-festival-2027', 'borneo-cultural-festival', 2027, 'festival', 'Borneo Cultural Festival', 'Cultural festival', 'cultural', NULL, 'Food, music and dance from across Borneo in Sibu’s town square.', 'my', 'address', 'Sibu Town Square', '', '', 'Sibu', 'Sarawak', 'tba', NULL, NULL, NULL, 'tba', NULL, 'none', NULL, NULL, 'See official site', 0, 'https://smc.gov.my', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('great-christmas-eve-street-party', NULL, NULL, 'event', 'The Great Christmas Eve Street Party', 'Street party', 'street', 'christmas-on-a-great-street-2026', 'Orchard Road closes to traffic for a night of live music.', 'sg', 'area', 'Orchard Road, ION to Ngee Ann City', '', '', 'Singapore', '', 'confirmed', '2026-12-24', NULL, NULL, 'start_end', NULL, 'none', NULL, NULL, 'See official site', 0, 'https://christmas.orchardroad.org', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('light-to-night-singapore-2027', 'light-to-night-singapore', 2027, 'event', 'Light to Night Singapore', 'Art & light trail', 'lights', 'singapore-art-week-2027', 'Art and light installations across the Civic District’s museums and lawns.', 'sg', 'area', 'Civic District', '', '', 'Singapore', '', 'confirmed', '2027-01-15', '2027-01-31', NULL, 'all_day', NULL, 'none', NULL, NULL, 'See official site', 0, 'https://artweek.sg', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z'),
('art-sg-2027', 'art-sg', 2027, 'event', 'ART SG', 'Art fair', 'cultural', 'singapore-art-week-2027', 'Southeast Asia’s big contemporary art fair, at Marina Bay Sands.', 'sg', 'address', 'Sands Expo & Convention Centre, Marina Bay Sands', '10 Bayfront Avenue', '018956', 'Singapore', '', 'confirmed', '2027-01-22', '2027-01-24', NULL, 'all_day', NULL, 'none', NULL, NULL, 'Ticketed', 0, 'https://artsg.com', 'published', NULL, NULL, NULL, '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z');

INSERT INTO listing_times (listing_id, days, start_time, end_time, last_entry, sort) VALUES
('great-christmas-eve-street-party', 'all', '20:00', '00:15', NULL, 0),
('symphony-in-the-gardens', 'all', '18:00', NULL, NULL, 0);

INSERT INTO listing_sources (listing_id, url, domain, note, last_checked, is_primary) VALUES
('christmas-on-a-great-street-2026', 'https://christmas.orchardroad.org', 'christmas.orchardroad.org', 'dates, venue', '2026-11-27', 1),
('christmas-wonderland-2026', 'https://gardensbythebay.com.sg', 'gardensbythebay.com.sg', 'dates, venue', '2026-11-27', 1),
('gardens-a-glow-2026', 'https://nparks.gov.sg', 'nparks.gov.sg', 'dates, venue', '2026-11-27', 1),
('seoul-lantern-festival-2026', 'https://visitkorea.or.kr', 'visitkorea.or.kr', 'dates, venue', '2026-11-27', 1),
('great-christmas-eve-street-party', 'https://christmas.orchardroad.org', 'christmas.orchardroad.org', 'dates, venue', '2026-11-27', 1),
('hwacheon-sancheoneo-ice-festival-2027', 'https://visitkorea.or.kr', 'visitkorea.or.kr', 'dates, venue', '2026-11-27', 1),
('light-to-night-singapore-2027', 'https://artweek.sg', 'artweek.sg', 'dates, venue', '2026-11-27', 1),
('singapore-art-week-2027', 'https://nac.gov.sg', 'nac.gov.sg', 'dates, venue', '2026-11-27', 1),
('thaipusam-singapore-2027', 'https://visitsingapore.com', 'visitsingapore.com', 'dates, venue', '2026-11-27', 1),
('thaipusam-batu-caves-2027', 'https://malaysia.travel', 'malaysia.travel', 'dates, venue', '2026-11-27', 1),
('art-sg-2027', 'https://artsg.com', 'artsg.com', 'dates, venue', '2026-11-27', 1),
('sapporo-snow-festival-2027', 'https://sapporo.travel', 'sapporo.travel', 'dates, venue', '2026-11-27', 1),
('chiang-mai-flower-festival-2027', 'https://tourismthailand.org', 'tourismthailand.org', 'dates, venue', '2026-11-27', 1),
('otaru-snow-light-path-2027', 'https://sapporo.travel', 'sapporo.travel', 'dates, venue', '2026-11-27', 1),
('symphony-in-the-gardens', 'https://sso.org.sg', 'sso.org.sg', 'dates, venue', '2026-11-27', 1),
('chingay-parade-2027', 'https://chingay.gov.sg', 'chingay.gov.sg', 'dates, venue', '2026-11-27', 1),
('songkran-chiang-mai-2027', 'https://tourismthailand.org', 'tourismthailand.org', 'dates, venue', '2026-11-27', 1),
('borneo-cultural-festival-2027', 'https://smc.gov.my', 'smc.gov.my', 'dates, venue', '2026-11-27', 1);
