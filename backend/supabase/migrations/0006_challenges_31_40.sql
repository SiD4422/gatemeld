-- Sync challenges #31-#40 from challenges.json into existing remote databases where 0003 already ran.
insert into public.challenges (id, title, tier, points, position) values
  ('or-nor', 'OR Gate from NOR Gates Only', 'bronze', 10, 31),
  ('xnor-nand', 'XNOR Gate from NAND Gates Only', 'bronze', 10, 32),
  ('half-subtractor', 'Half Subtractor', 'bronze', 10, 33),
  ('demux1to4', '1-to-4 Demultiplexer (Gate-Level)', 'silver', 25, 34),
  ('decoder2to4-en', '2-to-4 Decoder with Enable', 'silver', 25, 35),
  ('even-parity4', '4-bit Even Parity Generator', 'silver', 25, 36),
  ('inc3', '3-bit Binary Incrementer (+1)', 'silver', 25, 37),
  ('comparator2', '2-bit Magnitude Comparator', 'gold', 50, 38),
  ('bcd-7seg', 'BCD to 7-Segment Display Decoder', 'gold', 50, 39),
  ('updown2', '2-bit Synchronous Up/Down Counter', 'gold', 50, 40)
on conflict (id) do update set title = excluded.title, tier = excluded.tier, points = excluded.points, position = excluded.position;
select public.refresh_profile_progress(id) from public.profiles;
