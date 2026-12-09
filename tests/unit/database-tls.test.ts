import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { createDb, databaseTls } from "@/db/runtime.mjs";
import { checkConfig } from "@/lib/env";

const PEM = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n";
const noFile = () => {
  throw new Error("no file expected");
};

describe("database encryption settings", () => {
  it("verifies the server certificate whenever the connection is encrypted", () => {
    for (const url of [
      "postgres://u:p@db.example.com/app?sslmode=require",
      "postgres://u:p@db.example.com/app?sslmode=verify-ca",
      "postgres://u:p@db.example.com/app?sslmode=verify-full",
      "postgres://u:p@db.example.com/app?sslmode=prefer",
      "postgres://u:p@db.example.com/app?ssl=true",
      "postgres://u:p@ep-cool-name.eu-central-1.aws.neon.tech/app",
      "postgres://u:p@db.abcdefgh.supabase.co:5432/postgres",
    ]) {
      expect(databaseTls(url, {}, noFile).ssl, url).toEqual({ rejectUnauthorized: true });
    }
  });

  it("uses a CA from the environment, a file, or the address, and refuses one that is not a certificate", () => {
    const url = "postgres://u:p@db.internal/app";
    expect(databaseTls(url, { DATABASE_CA_CERT: PEM }, noFile).ssl).toEqual({ rejectUnauthorized: true, ca: PEM });
    expect(databaseTls(url, { DATABASE_CA_CERT: PEM.replace(/\n/g, "\\n") }, noFile).ssl).toEqual({ rejectUnauthorized: true, ca: PEM });
    expect(databaseTls(url, { DATABASE_CA_CERT: Buffer.from(PEM).toString("base64") }, noFile).ssl).toEqual({ rejectUnauthorized: true, ca: PEM });
    const read: string[] = [];
    const fromFile = (p: string) => (read.push(p), PEM);
    expect(databaseTls(url, { DATABASE_CA_FILE: "/etc/ssl/db-ca.pem" }, fromFile).ssl).toEqual({ rejectUnauthorized: true, ca: PEM });
    expect(databaseTls(`${url}?sslmode=verify-full&sslrootcert=/run/secrets/ca.pem`, {}, fromFile).ssl).toEqual({ rejectUnauthorized: true, ca: PEM });
    expect(read).toEqual(["/etc/ssl/db-ca.pem", "/run/secrets/ca.pem"]);
    expect(() => databaseTls(url, { DATABASE_CA_CERT: "not a certificate" }, noFile)).toThrow(/not a PEM certificate/);
  });

  it("leaves a private-network address unencrypted only when nothing asks for encryption", () => {
    expect(databaseTls("postgres://u:p@db:5432/app", {}, noFile).ssl).toBe(false);
    expect(databaseTls("postgres://u:p@localhost/app?sslmode=disable", { DATABASE_CA_CERT: PEM }, noFile).ssl).toBe(false);
  });

  it("hands the driver an address without encryption settings, so they cannot replace the checked options", () => {
    const out = databaseTls("postgres://user:p%40ss%2Fword@db.example.com:6543/app?sslmode=require&application_name=shop&sslrootcert=/x.pem&uselibpqcompat=true", {}, () => PEM);
    expect(out.connectionString).toBe("postgres://user:p%40ss%2Fword@db.example.com:6543/app?application_name=shop");
  });

  it("skips verification only outside production and staging, and only when asked", () => {
    const url = "postgres://u:p@db.example.com/app?sslmode=no-verify";
    expect(databaseTls(url, { APP_ENV: "development" }, noFile).ssl).toEqual({ rejectUnauthorized: false });
    expect(databaseTls("postgres://u:p@db.example.com/app?sslmode=require", { APP_ENV: "test", DATABASE_TLS_INSECURE: "true" }, noFile).ssl).toEqual({ rejectUnauthorized: false });
    for (const env of [{ APP_ENV: "production" }, { APP_ENV: "staging" }, { NODE_ENV: "production" }]) {
      expect(() => databaseTls(url, env, noFile), JSON.stringify(env)).toThrow(/must be verified/);
      expect(() => databaseTls("postgres://u:p@db.example.com/app?sslmode=require", { ...env, DATABASE_TLS_INSECURE: "true" }, noFile)).toThrow(/must be verified/);
    }
  });

  it("is checked when the server starts", () => {
    const base = { APP_ENV: "production", NEXT_PUBLIC_SITE_URL: "https://shop.example", SESSION_SECRET: "x".repeat(40), JOBS_SECRET: "j".repeat(30), SMTP_HOST: "smtp.example" };
    const run = (extra: Record<string, string>) => checkConfig({ ...base, ...extra });
    expect(run({ DATABASE_URL: "postgres://u:p@db.example.com/app?sslmode=verify-full" }).errors).toEqual([]);
    expect(run({ DATABASE_URL: "postgres://u:p@db.example.com/app?sslmode=verify-full" }).warnings.join(" ")).not.toContain("not encrypted");
    expect(run({ DATABASE_URL: "postgres://u:p@db.example.com/app?sslmode=no-verify" }).errors.join(" ")).toContain("sslmode=no-verify");
    expect(run({ DATABASE_URL: "postgres://u:p@db.example.com/app?sslmode=require", DATABASE_TLS_INSECURE: "true" }).errors.join(" ")).toContain("DATABASE_TLS_INSECURE");
    expect(run({ DATABASE_URL: "postgres://u:p@db:5432/app" }).warnings.join(" ")).toContain("not encrypted");
    expect(run({ DATABASE_URL: "postgres://u:p@db:5432/app", DATABASE_CA_FILE: "/ca.pem" }).warnings.join(" ")).not.toContain("not encrypted");
  });
});

// A stand-in for a PostgreSQL server that speaks just enough of the protocol to start encryption, with a
// certificate no authority has signed. The real driver connects to it through createDb().
function selfSigned(): { key: string; cert: string } | null {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "em-tls-"));
  try {
    const key = path.join(dir, "key.pem");
    const cert = path.join(dir, "cert.pem");
    execFileSync(
      "openssl",
      ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"],
      {
        stdio: "ignore",
      },
    );
    return { key: fs.readFileSync(key, "utf8"), cert: fs.readFileSync(cert, "utf8") };
  } catch {
    return null;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const pair = selfSigned();

describe.skipIf(!pair)("database connection against a server with an unknown certificate", () => {
  let server: net.Server;
  let port = 0;
  let handshakes = 0;

  beforeAll(async () => {
    const context = tls.createSecureContext({ key: pair!.key, cert: pair!.cert });
    server = net.createServer((socket) => {
      socket.on("error", () => {});
      // The driver first asks, in the clear, whether the server will encrypt; "S" says yes.
      socket.once("data", () => {
        socket.write("S");
        const secure = new tls.TLSSocket(socket, { isServer: true, secureContext: context });
        secure.on("error", () => {});
        secure.on("secure", () => {
          handshakes += 1;
          secure.destroy();
        });
      });
    });
    await new Promise<void>((done) => server.listen(0, done));
    port = (server.address() as net.AddressInfo).port;
  });
  afterAll(() => new Promise<void>((done) => server.close(() => done())));

  const attempt = async (host: string, env: Record<string, string>, query = "?sslmode=verify-full") => {
    const db = await createDb({ url: `postgres://u:p@${host}:${port}/app${query}`, env, connectionTimeoutMillis: 5000 });
    try {
      await db.query("select 1");
      return "connected";
    } catch (err) {
      return String((err as { code?: string }).code ?? (err as Error).message);
    } finally {
      await db.close().catch(() => {});
    }
  };

  it("refuses the connection when nothing vouches for the certificate", async () => {
    const before = handshakes;
    expect(await attempt("localhost", {})).toBe("DEPTH_ZERO_SELF_SIGNED_CERT");
    // The same address the old code accepted without checking.
    expect(await attempt("localhost", {}, "?sslmode=require")).toBe("DEPTH_ZERO_SELF_SIGNED_CERT");
    expect(handshakes).toBe(before);
  });

  it("connects once the certificate's authority is configured, and only to the host it was issued for", async () => {
    const before = handshakes;
    // The stand-in hangs up after the handshake; what matters is that encryption was established.
    expect(await attempt("localhost", { DATABASE_CA_CERT: pair!.cert })).not.toMatch(/CERT|ALTNAME/);
    expect(handshakes).toBe(before + 1);
    expect(await attempt("127.0.0.1", { DATABASE_CA_CERT: pair!.cert })).toBe("ERR_TLS_CERT_ALTNAME_INVALID");
    expect(handshakes).toBe(before + 1);
  });

  it("can skip the check for a local experiment, never in production", async () => {
    const before = handshakes;
    expect(await attempt("localhost", { APP_ENV: "development", DATABASE_TLS_INSECURE: "true" })).not.toMatch(/CERT|ALTNAME/);
    expect(handshakes).toBe(before + 1);
    await expect(attempt("localhost", { APP_ENV: "production", DATABASE_TLS_INSECURE: "true" })).rejects.toThrow(/must be verified/);
  });
});
