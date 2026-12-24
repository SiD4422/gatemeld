#!/usr/bin/env node
/* Generates backend/supabase/migrations/0003_challenge_catalogue.sql from challenges.json (the server's points / tiers / titles).
 *   node scripts/gen-challenge-sql.mjs [--check] */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bank = JSON.parse(fs.readFileSync(path.join(root, 'challenges.json'), 'utf8'));
const q = s => "'" + String(s).replace(/'/g, "''") + "'";
const rows = bank.challenges.map((c, i) => `  (${q(c.id)}, ${q(c.title)}, ${q(c.tier)}, ${bank.points[c.tier]}, ${i + 1})`).join(',\n');
const sql = `-- GENERATED from challenges.json by scripts/gen-challenge-sql.mjs — do not edit by hand. Re-run it and apply the new file when challenges change.
insert into public.challenges (id, title, tier, points, position) values
${rows}
on conflict (id) do update set title = excluded.title, tier = excluded.tier, points = excluded.points, position = excluded.position;
-- challenges that no longer exist in challenges.json are NOT deleted here (people may already have solved them); remove them deliberately if needed.
select public.refresh_profile_progress(id) from public.profiles;   -- tiers depend on the total number of challenges
`;
const f = path.join(root, 'backend/supabase/migrations/0003_challenge_catalogue.sql');
if (process.argv.includes('--check')) { if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== sql) { console.error('0003_challenge_catalogue.sql is out of date: run node scripts/gen-challenge-sql.mjs'); process.exit(1); } console.log('0003_challenge_catalogue.sql is up to date'); }
else { fs.writeFileSync(f, sql); console.log('wrote', path.relative(root, f), '(' + bank.challenges.length + ' challenges)'); }
