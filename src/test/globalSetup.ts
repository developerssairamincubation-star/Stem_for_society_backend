import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { testDbUrl } from "./testDbUrl";

/** Brings the local test database up to the latest migration once per run. */
export default async function setup() {
  const pool = new Pool({ connectionString: testDbUrl() });
  try {
    await migrate(drizzle(pool), { migrationsFolder: "src/db/migrations" });
  } finally {
    await pool.end();
  }
}
