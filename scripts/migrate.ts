import { migrate } from "./migrate-lib";

// Prefer a direct (unpooled) connection for DDL when the host provides one, as Neon does.
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
migrate(url)
  .then(() => console.log("migrations up to date"))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
