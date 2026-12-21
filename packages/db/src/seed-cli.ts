import { resolve } from "node:path";
import { connect } from "./client.ts";
import { loadEnv } from "./env.ts";
import { seed } from "./seed.ts";

loadEnv();
const { db, close } = await connect(process.env.DATABASE_URL);
try {
  // npm runs this in packages/db; INIT_CWD is where the user typed the command.
  const dir = process.argv[2];
  const counts = await seed(db, dir ? resolve(process.env.INIT_CWD ?? ".", dir) : undefined);
  console.log(`Seeded ${counts.restaurants} restaurants and ${counts.dishes} dishes.`);
} finally {
  await close();
}
