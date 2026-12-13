// Idempotent seed for crop_reporting.crops (demo crops: Maize, Tomato, Wheat).
const CROPS = [
  ['00000000-0000-4000-8000-000000000101', 'Maize'],
  ['00000000-0000-4000-8000-000000000102', 'Tomato'],
  ['00000000-0000-4000-8000-000000000103', 'Wheat'],
];

export default async function seedCrops(client) {
  for (const [id, name] of CROPS) {
    await client.query(
      `INSERT INTO crop_reporting.crops (id, name)
       VALUES ($1, $2)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`,
      [id, name],
    );
  }
}
