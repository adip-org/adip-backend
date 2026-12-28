// Synthetic demo accounts for local/disposable databases only.
// IDs are the shared fixture IDs (docs/contracts/README.md). Woredas come from
// 000_admin_areas.mjs: woreda-a (…0011) = Ada'a, woreda-b (…0012) = Dugda.
// Phone numbers are synthetic. Passwords are NOT in the repo: they come from
// DEMO_PASSWORD (one shared demo password) and are hashed here at seed time.
// Safe to run twice: existing rows keep their data, passwords are refreshed.
import bcrypt from 'bcryptjs';

const ID = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;

const USERS = [
  { alias: 'farmer-a', name: 'Demo Farmer A', id: ID(1), phone: '+251900000001', role: 'farmer', woreda: ID(11) },
  { alias: 'farmer-b', name: 'Demo Farmer B', id: ID(2), phone: '+251900000002', role: 'farmer', woreda: ID(12) },
  { alias: 'expert-a', name: 'Demo Expert A', id: ID(3), phone: '+251900000003', role: 'extension_worker', areas: [ID(11)], staffId: 'EW-DEMO-0003' },
  { alias: 'expert-b', name: 'Demo Expert B', id: ID(4), phone: '+251900000004', role: 'extension_worker', areas: [ID(12)], staffId: 'EW-DEMO-0004' },
];

export default async function seed(client) {
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 12) {
    throw new Error('Set DEMO_PASSWORD (12+ characters) in .env before seeding');
  }
  const rounds = Number(process.env.BCRYPT_ROUNDS ?? 12);

  for (const user of USERS) {
    const hash = await bcrypt.hash(password, rounds);
    await client.query(
      `INSERT INTO auth.users (id, full_name, phone_normalized, password_hash, role, woreda_id, status, staff_id)
       VALUES ($1, $2, $3, $4, $5, $6, 'active', $7)
       ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash,
         staff_id = COALESCE(auth.users.staff_id, EXCLUDED.staff_id)`,
      [user.id, user.name, user.phone, hash, user.role, user.woreda ?? null, user.staffId ?? null],
    );
    for (const area of user.areas ?? []) {
      await client.query(
        `INSERT INTO auth.worker_assignments (worker_id, area_id) VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [user.id, area],
      );
    }
  }
}
