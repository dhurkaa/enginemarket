// Environment for the integration tests: an in-memory database (PGlite) by default, or a real, empty
// PostgreSQL database when TEST_DATABASE_URL is set (CI does this; see .github/workflows/ci.yml).
process.env.APP_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-0123456789abcdef";
process.env.PAYMENTS_SANDBOX = "true";
process.env.STRIPE_SECRET_KEY = "";
process.env.STRIPE_WEBHOOK_SECRET = "";
process.env.RESEND_API_KEY = "";
process.env.SMTP_HOST = "";
process.env.MAIL_TO = "";
process.env.NEXT_PUBLIC_SITE_URL = "https://enginemarket.test";
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.DB_AUTO_MIGRATE = "true";
} else {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = "memory://";
}
