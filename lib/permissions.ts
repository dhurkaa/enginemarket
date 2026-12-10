// Who may do what in the admin. Pure data, shared by the server checks, the navigation and the tests.
// Every server action and admin page checks a permission; hiding a button is never the protection.

export const ROLES = ["owner", "admin", "sales", "warehouse", "finance", "staff"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "inventory.read",
  "inventory.write", // edit listings, photos, stock status
  "inventory.publish", // publish, archive, delete listings
  "orders.read",
  "orders.manage", // confirm, cancel
  "orders.fulfil", // ship, deliver
  "payments.record", // record a bank transfer as received
  "payments.refund",
  "leads.read",
  "leads.write",
  "reviews.moderate",
  "settings.read",
  "settings.write", // contact, company, ordering
  "settings.bank", // the account customers pay into
  "users.manage", // team accounts, roles, two-factor resets
  "customers.privacy", // export or erase one customer's personal data
  "reports.read",
  "audit.read", // the log of who changed what
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL = PERMISSIONS;

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  // The business owner: everything, including where money is paid to and who has access.
  owner: ALL,
  // Runs the shop day to day; cannot change the bank account or the team.
  admin: ALL.filter((p) => p !== "settings.bank" && p !== "users.manage"),
  sales: ["inventory.read", "orders.read", "orders.manage", "leads.read", "leads.write", "reviews.moderate", "reports.read"],
  warehouse: ["inventory.read", "inventory.write", "orders.read", "orders.fulfil"],
  finance: ["orders.read", "payments.record", "payments.refund", "settings.read", "reports.read", "audit.read"],
  staff: ["inventory.read", "orders.read", "leads.read", "leads.write"],
};

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  admin: "Administrator",
  sales: "Sales",
  warehouse: "Warehouse",
  finance: "Finance",
  staff: "Staff (read and enquiries)",
};

export const isRole = (v: unknown): v is Role => typeof v === "string" && (ROLES as readonly string[]).includes(v);

export function can(role: Role | string | null | undefined, permission: Permission): boolean {
  return isRole(role) && ROLE_PERMISSIONS[role].includes(permission);
}
