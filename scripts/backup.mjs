/**
 * Database backups.
 *
 *   npm run db:backup                 write a backup into ./backups (or BACKUP_DIR)
 *   npm run db:restore -- <file>      PGlite only: restore a local backup into an EMPTY PGLITE_DIR
 *
 * PostgreSQL (DATABASE_URL): runs `pg_dump --format=custom`, so pg_dump (same major version as the server)
 * must be installed where this runs. Restore with `pg_restore --clean --if-exists -d "$DATABASE_URL" <file>`.
 * Managed databases (Neon, Supabase, RDS) also keep their own point-in-time backups: switch those on as well;
 * this script is the off-site copy you control.
 *
 * PGlite (local, single server): writes a gzipped copy of the data directory. Stop the app first, one
 * process at a time.
 *
 * Keeps the newest BACKUP_KEEP files (default 30) and deletes older ones from the backup folder only.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.resolve(process.env.BACKUP_DIR ?? path.join(root, "backups"));
const keep = Number(process.env.BACKUP_KEEP ?? 30);
const [cmd, file] = process.argv.slice(2);
const stamp = new Date().toISOString().replace(/[:.]/g, "-");

async function prune(ext) {
  const files = (await fs.readdir(dir)).filter((f) => f.startsWith("enginemarket-") && f.endsWith(ext)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - keep))) await fs.rm(path.join(dir, f));
}

try {
  if (cmd === "restore") {
    if (process.env.DATABASE_URL) throw new Error("For PostgreSQL use pg_restore (see the header of this file).");
    if (!file) throw new Error("Usage: npm run db:restore -- backups/enginemarket-….tar.gz");
    const target = process.env.PGLITE_DIR ?? path.join(root, ".data", "pglite");
    const existing = await fs.readdir(target).catch(() => []);
    if (existing.length) throw new Error(`${target} is not empty. Move it away first; the restore never overwrites data.`);
    const { PGlite } = await import("@electric-sql/pglite");
    const blob = new Blob([await fs.readFile(path.resolve(file))]);
    const db = await PGlite.create(target, { loadDataDir: blob });
    const { rows } = await db.query("select count(*)::int as n from engines");
    await db.close();
    console.log(`[backup] restored ${file} into ${target} (${rows[0].n} listings)`);
  } else {
    await fs.mkdir(dir, { recursive: true });
    if (process.env.DATABASE_URL) {
      const out = path.join(dir, `enginemarket-${stamp}.dump`);
      await new Promise((resolve, reject) => {
        const p = spawn("pg_dump", ["--format=custom", "--no-owner", "--file", out, process.env.DATABASE_URL], { stdio: "inherit" });
        p.on("error", (e) => reject(new Error(`pg_dump could not start (${e.message}). Install the PostgreSQL client tools.`)));
        p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`pg_dump exited with ${code}`))));
      });
      await prune(".dump");
      console.log(`[backup] PostgreSQL → ${out}`);
    } else {
      const { PGlite } = await import("@electric-sql/pglite");
      const src = process.env.PGLITE_DIR ?? path.join(root, ".data", "pglite");
      const db = await PGlite.create(src);
      const dump = await db.dumpDataDir("gzip");
      await db.close();
      const out = path.join(dir, `enginemarket-${stamp}.tar.gz`);
      await fs.writeFile(out, Buffer.from(await dump.arrayBuffer()));
      await prune(".tar.gz");
      console.log(`[backup] PGlite ${src} → ${out}`);
    }
  }
} catch (err) {
  console.error(`[backup] ${err.message}`);
  process.exitCode = 1;
}
