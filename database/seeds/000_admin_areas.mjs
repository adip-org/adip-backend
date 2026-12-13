// Ethiopian administrative divisions: region › zone › woreda.
// Source: OCHA COD-AB "Ethiopia - Subnational Administrative Boundaries"
// (eth_admin_boundaries.xlsx, updated 2026-12-08), license CC BY-IGO,
// https://data.humdata.org/dataset/cod-ab-eth. Converted to
// database/reference/eth_admin_areas.csv (level, pcode, name, parent_pcode).
//
// IDs are derived from the official P-code, so every machine gets the same UUIDs.
// The two demo fixture woredas keep their shared fixture IDs (docs/contracts).
// Safe to run twice.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CSV = join(dirname(fileURLToPath(import.meta.url)), '..', 'reference', 'eth_admin_areas.csv');

/** OCHA groups disputed areas under "Contested": not a region a user can pick. */
const EXCLUDED_ROOTS = new Set(['ETH.015']);

/** Fixture IDs used by contracts, mocks and tests → real woredas (East Shewa, Oromia). */
export const FIXTURE_WOREDAS = {
  'ETH.004.007.006': '00000000-0000-4000-8000-000000000011', // woreda-a: Ada'a
  'ETH.004.007.007': '00000000-0000-4000-8000-000000000012', // woreda-b: Dugda
};

/** Deterministic UUID (v4 layout) from a P-code. */
export function areaId(pcode) {
  if (FIXTURE_WOREDAS[pcode]) return FIXTURE_WOREDAS[pcode];
  const h = createHash('sha256').update(`farmwise:admin-area:${pcode}`).digest('hex');
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function parseCsv(text) {
  const rows = [];
  for (const line of text.trim().split(/\r?\n/).slice(1)) {
    const cells = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quoted) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') quoted = false;
        else cur += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') { cells.push(cur); cur = ''; }
      else cur += c;
    }
    cells.push(cur);
    const [level, pcode, name, parent] = cells;
    rows.push({ level, pcode, name, parent: parent || null });
  }
  return rows;
}

export default async function seed(client) {
  const rows = parseCsv(readFileSync(CSV, 'utf8')).filter(
    (r) => !EXCLUDED_ROOTS.has(r.pcode.split('.').slice(0, 2).join('.')),
  );
  const order = { region: 0, zone: 1, woreda: 2 };
  rows.sort((a, b) => order[a.level] - order[b.level]);

  for (const r of rows) {
    const id = areaId(r.pcode);
    const parentId = r.parent ? areaId(r.parent) : null;
    await client.query(
      `INSERT INTO auth.admin_areas (id, name, level, parent_id, pcode)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name, level = EXCLUDED.level,
             parent_id = EXCLUDED.parent_id, pcode = EXCLUDED.pcode`,
      [id, r.name, r.level, parentId, r.pcode],
    );
  }
  // Every existing row now satisfies the hierarchy rule.
  await client.query('ALTER TABLE auth.admin_areas VALIDATE CONSTRAINT admin_areas_parent_by_level');
}
