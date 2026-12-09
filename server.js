const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const { Pool } = require("pg");

const app = express();
const PORT = process.env.PORT || 3001;
const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "activities.json");
const DATABASE_URL = process.env.DATABASE_URL || "";
const INGEST_API_TOKEN = process.env.INGEST_API_TOKEN || "";
const bcrypt = require("bcryptjs");

// Secrets and bootstrap credentials come from the environment only.
// SESSION_SECRET signs login tokens; if unset, a random one is generated per boot
// (sessions then end on restart). ADMIN_EMAIL / ADMIN_PASSWORD create the first
// admin account once, only when no users exist yet.
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const SESSION_TTL_MS = Number(process.env.SESSION_TTL_HOURS || 12) * 60 * 60 * 1000;
const ADMIN_EMAIL = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const ADMIN_NAME = process.env.ADMIN_NAME || "Administrator";
const DEFAULT_REGION = process.env.DEFAULT_REGION || "region_default";
const TAXONOMY_FILE = path.join(__dirname, "config", "taxonomies.json");
const ROLES = ["admin", "presales", "sales"];

const ENUMS = {
  category: ["external", "internal"],
  sourceType: ["superagent", "manual"],
  joinedCall: ["yes", "no"],
  participationRole: ["lead", "contributor"],
  evidenceAvailable: ["yes", "no"],
  crmLinkStatus: ["no_account", "account_matched_no_opp", "opportunity_linked"],
  dealOutcome: ["open", "win", "loss"],
  commitStatus: ["not_committed", "committed"],
  recordStatus: ["active", "archived"]
};

const TAXONOMIES = {
  activityTypes: [
    { id: "at_customer_call", label: "Customer Call", is_active: true, sort_order: 1 },
    { id: "at_sow", label: "SOW", is_active: true, sort_order: 2 },
    { id: "at_poc", label: "POC", is_active: true, sort_order: 3 },
    { id: "at_rfx", label: "RFx", is_active: true, sort_order: 4 },
    { id: "at_pricing", label: "Pricing", is_active: true, sort_order: 5 },
    { id: "at_other", label: "Other", is_active: true, sort_order: 6 }
  ],
  callTypes: [
    { id: "ct_demo", label: "Demo", is_active: true, sort_order: 1 },
    { id: "ct_discovery", label: "Discovery", is_active: true, sort_order: 2 },
    { id: "ct_follow_up", label: "Follow-up", is_active: true, sort_order: 3 },
    { id: "ct_qbr", label: "QBR / Review", is_active: true, sort_order: 4 },
    { id: "ct_solutioning", label: "Solutioning", is_active: true, sort_order: 5 },
    { id: "ct_poc_working_session", label: "POC Working Session", is_active: true, sort_order: 6 },
    { id: "ct_other", label: "Other", is_active: true, sort_order: 7 }
  ],
  industries: [
    { id: "ind_bfsi", label: "BFSI", is_active: true, sort_order: 1 },
    { id: "ind_retail_ecom", label: "Retail & eCommerce", is_active: true, sort_order: 2 },
    { id: "ind_healthcare", label: "Healthcare", is_active: true, sort_order: 3 },
    { id: "ind_telecom", label: "Telecom", is_active: true, sort_order: 4 },
    { id: "ind_travel_hospitality", label: "Travel & Hospitality", is_active: true, sort_order: 5 },
    { id: "ind_media_entertainment", label: "Media & Entertainment", is_active: true, sort_order: 6 },
    { id: "ind_education", label: "Education", is_active: true, sort_order: 7 },
    { id: "ind_public_sector", label: "Public Sector / Government", is_active: true, sort_order: 8 },
    { id: "ind_manufacturing", label: "Manufacturing", is_active: true, sort_order: 9 },
    { id: "ind_logistics_supply", label: "Logistics & Supply Chain", is_active: true, sort_order: 10 },
    { id: "ind_saas_tech", label: "SaaS / Technology", is_active: true, sort_order: 11 },
    { id: "ind_other", label: "Other", is_active: true, sort_order: 99 }
  ],
  useCases: [
    { id: "uc_customer_support", label: "Customer Support", is_active: true, sort_order: 1 },
    { id: "uc_sales_enablement", label: "Sales Enablement", is_active: true, sort_order: 2 },
    { id: "uc_marketing", label: "Marketing & Engagement", is_active: true, sort_order: 3 },
    { id: "uc_digital_commerce", label: "Digital Commerce", is_active: true, sort_order: 4 },
    { id: "uc_operations", label: "Operations & Workflow", is_active: true, sort_order: 5 },
    { id: "uc_internal_enablement", label: "Internal Enablement", is_active: true, sort_order: 6 },
    { id: "uc_other", label: "Other", is_active: true, sort_order: 99 }
  ],
  channels: [
    { id: "ch_email", label: "Email", is_active: true, sort_order: 1 },
    { id: "ch_voice", label: "Phone / Voice", is_active: true, sort_order: 2 },
    { id: "ch_messaging", label: "Messaging", is_active: true, sort_order: 3 },
    { id: "ch_web", label: "Web / In-app", is_active: true, sort_order: 4 },
    { id: "ch_other", label: "Other", is_active: true, sort_order: 99 }
  ],
  products: [
    { id: "prd_core_platform", label: "Core Platform", is_active: true, sort_order: 1 },
    { id: "prd_analytics", label: "Analytics Module", is_active: true, sort_order: 2 },
    { id: "prd_automation", label: "Automation Module", is_active: true, sort_order: 3 },
    { id: "prd_integrations", label: "Integrations", is_active: true, sort_order: 4 },
    { id: "prd_professional_services", label: "Professional Services", is_active: true, sort_order: 5 },
    { id: "prd_other", label: "Other", is_active: true, sort_order: 99 }
  ]
};

// Teams can swap in their own product / industry lists without touching code.
if (fs.existsSync(TAXONOMY_FILE)) {
  try {
    Object.assign(TAXONOMIES, JSON.parse(fs.readFileSync(TAXONOMY_FILE, "utf8")));
  } catch (e) {
    console.error("Ignoring invalid config/taxonomies.json:", e.message);
  }
}

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

let pool = null;
let storageMode = "file";

function isRequired(value) {
  return value !== undefined && value !== null && String(value).trim() !== "";
}

function validateRequired(record) {
  const required = ["meetingKey", "date", "ownerUserId", "category", "activityTypeId", "summary", "sourceType"];
  return required.filter((key) => !isRequired(record[key]));
}

function cleanArray(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((v) => isRequired(v)).map((v) => String(v));
}

function hasOwnerUser(ownerUserId, users) {
  return users.some((u) => u.userId === ownerUserId && u.active !== false);
}

function normalizeRecord(input, nowIso) {
  const record = { ...input };
  record.id = record.id || crypto.randomUUID();
  record.meetingKey = String(record.meetingKey || "").trim();
  record.summary = String(record.summary || "").trim();
  record.sourceType = record.sourceType || "manual";
  record.category = record.category || "external";
  record.activityTypeId = record.activityTypeId || "";
  record.callTypeId = record.callTypeId || "";
  record.joinedCall = record.joinedCall || "yes";
  record.participationRole = record.participationRole || "contributor";
  record.useCaseIds = cleanArray(record.useCaseIds);
  record.channelIds = cleanArray(record.channelIds);
  record.productIds = cleanArray(record.productIds);
  record.coParticipants = cleanArray(record.coParticipants);
  record.evidenceAvailable = record.evidenceAvailable || "yes";
  record.linkedSourceCount = Number(record.linkedSourceCount || 0);
  record.crmLinkStatus = record.crmLinkStatus || "no_account";
  record.dealOutcome = record.dealOutcome || "open";
  record.sowLinked = Boolean(record.sowLinked);
  record.tagInternalToAccount = Boolean(record.tagInternalToAccount);
  record.customerEmailsSent = Number(record.customerEmailsSent || 0);
  record.commitStatus = record.commitStatus || "not_committed";
  record.recordStatus = record.recordStatus || "active";
  record.externalFingerprint = String(record.externalFingerprint || "");
  record.ingestBatchId = record.ingestBatchId || "manual";
  record.ingestReceivedAt = record.ingestReceivedAt || nowIso;
  record.sourcePayloadHash = record.sourcePayloadHash || "";
  record.updatedAt = nowIso;
  record.createdAt = record.createdAt || nowIso;
  return record;
}

function enforceLeadConstraint(record, activities) {
  if (record.participationRole !== "lead") return;
  const existingLead = activities.find(
    (a) =>
      a.id !== record.id &&
      a.recordStatus !== "archived" &&
      a.meetingKey === record.meetingKey &&
      a.participationRole === "lead"
  );
  if (existingLead) {
    record.participationRole = "contributor";
    record.roleConflictReason = `Lead already assigned to ${existingLead.ownerUserId} (FCFS).`;
  } else {
    record.roleConflictReason = "";
  }
}

function applySfdcConflict(record, users) {
  const user = users.find((u) => u.userId === record.ownerUserId);
  const ownerName = (user?.displayName || "").trim().toLowerCase();
  const sfdcName = String(record.sfdcPresalesRepName || "").trim().toLowerCase();
  if (ownerName && sfdcName && ownerName !== sfdcName) {
    record.sfdcConflictReason = `SFDC rep (${record.sfdcPresalesRepName}) != owner (${user.displayName})`;
  } else {
    record.sfdcConflictReason = "";
  }
}

function upsertByFingerprint(activities, incoming) {
  if (!incoming.externalFingerprint) return { action: "insert", idx: -1 };
  const idx = activities.findIndex((a) => a.externalFingerprint && a.externalFingerprint === incoming.externalFingerprint);
  if (idx === -1) return { action: "insert", idx: -1 };
  return { action: "update", idx };
}

function makeUserIdFromEmail(email) {
  const local = String(email || "")
    .toLowerCase()
    .split("@")[0]
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `u-${local || "user"}`;
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

// Machine-to-machine auth for the ingest agent. Fails closed: with no token
// configured, ingest is disabled rather than open.
function requireIngestAuth(req, res, next) {
  if (!INGEST_API_TOKEN) return res.status(503).json({ error: "Ingest is disabled: set INGEST_API_TOKEN" });
  const authHeader = String(req.headers.authorization || "");
  if (!safeEqual(authHeader, `Bearer ${INGEST_API_TOKEN}`)) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  return next();
}

// ---------- Session tokens (stateless, HMAC-signed) ----------

function signSession(user) {
  const payload = Buffer.from(
    JSON.stringify({ uid: user.userId, exp: Date.now() + SESSION_TTL_MS })
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifySession(token) {
  const [payload, sig] = String(token || "").split(".");
  if (!payload || !sig) return null;
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  if (!safeEqual(sig, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data.exp || data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

async function requireAuth(req, res, next) {
  const header = String(req.headers.authorization || "");
  const session = verifySession(header.startsWith("Bearer ") ? header.slice(7) : "");
  if (!session) return res.status(401).json({ error: "Login required" });
  const user = await findUser({ userId: session.uid });
  if (!user || !user.active) return res.status(401).json({ error: "Login required" });
  req.user = user;
  return next();
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "Admin only" });
  return next();
}

// Users may only touch their own records; admins can see the whole team.
function scopeOwner(req, requested) {
  if (req.user.role === "admin") return requested || "";
  return req.user.userId;
}

function canEdit(req, activity) {
  return req.user.role === "admin" || activity.ownerUserId === req.user.userId;
}

function temporaryPassword() {
  return crypto.randomBytes(9).toString("base64url");
}

// ---------- Storage ----------

function readFileStore() {
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return {
      activities: Array.isArray(data.activities) ? data.activities : [],
      users: Array.isArray(data.users) ? data.users : []
    };
  } catch {
    return { activities: [], users: [] };
  }
}

function writeFileStore(store) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), "utf8");
}

function fromFileUser(u) {
  return {
    userId: u.userId,
    displayName: u.displayName,
    email: u.email,
    role: ROLES.includes(u.role) ? u.role : "presales",
    active: u.active !== false,
    presalesRegionId: u.presalesRegionId || "",
    homeRegionId: u.homeRegionId || "",
    passwordHash: u.password_hash || "",
    needsPasswordReset: Boolean(u.force_password_change)
  };
}

function fromRow(r) {
  return {
    userId: r.user_id,
    displayName: r.display_name,
    email: r.email,
    role: ROLES.includes(r.role) ? r.role : "presales",
    active: r.active,
    presalesRegionId: r.presales_region_id || "",
    homeRegionId: r.home_region_id || "",
    passwordHash: r.password_hash || "",
    needsPasswordReset: Boolean(r.force_password_change)
  };
}

// Never send password hashes to the browser.
function publicUser(u) {
  const { passwordHash, ...rest } = u;
  return rest;
}

async function findUser({ userId, email }) {
  if (storageMode === "file") {
    const u = readFileStore().users.find((x) =>
      userId ? x.userId === userId : String(x.email || "").toLowerCase() === String(email || "").toLowerCase()
    );
    return u ? fromFileUser(u) : null;
  }
  const result = userId
    ? await pool.query("SELECT * FROM users WHERE user_id = $1 LIMIT 1", [userId])
    : await pool.query("SELECT * FROM users WHERE lower(email) = lower($1) LIMIT 1", [email]);
  return result.rowCount ? fromRow(result.rows[0]) : null;
}

async function setPassword(userId, plain, forceChange) {
  const hashed = await bcrypt.hash(plain, 10);
  if (storageMode === "file") {
    const store = readFileStore();
    const u = store.users.find((x) => x.userId === userId);
    if (!u) return false;
    u.password_hash = hashed;
    u.force_password_change = forceChange;
    writeFileStore(store);
    return true;
  }
  const result = await pool.query(
    "UPDATE users SET password_hash = $1, force_password_change = $2, updated_at = NOW() WHERE user_id = $3",
    [hashed, forceChange, userId]
  );
  return result.rowCount > 0;
}

async function countUsers() {
  if (storageMode === "file") return readFileStore().users.length;
  const result = await pool.query("SELECT COUNT(*)::int AS n FROM users");
  return result.rows[0].n;
}

// Creates the first admin from env vars, once. Existing users and passwords are
// never touched on restart.
async function bootstrapAdmin() {
  if ((await countUsers()) > 0) return;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    console.warn("No users yet. Set ADMIN_EMAIL and ADMIN_PASSWORD to create the first admin account.");
    return;
  }
  const created = await createUser({ displayName: ADMIN_NAME, email: ADMIN_EMAIL, role: "admin" }, ADMIN_PASSWORD);
  if (created.error) throw new Error(`Admin bootstrap failed: ${created.error}`);
  console.log("Created first admin account from ADMIN_EMAIL.");
}

async function initStorage() {
  if (!DATABASE_URL) {
    storageMode = "file";
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(DATA_FILE)) writeFileStore({ activities: [], users: [] });
    await bootstrapAdmin();
    return;
  }

  storageMode = "postgres";
  pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: DATABASE_URL.includes("localhost") ? false : { rejectUnauthorized: false }
  });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS activities (
      id TEXT PRIMARY KEY,
      external_fingerprint TEXT UNIQUE,
      data JSONB NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL DEFAULT 'presales',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      presales_region_id TEXT,
      home_region_id TEXT,
      password_hash TEXT,
      force_password_change BOOLEAN DEFAULT TRUE,
      data JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  // Forward-compatible migrations for databases created by earlier versions.
  await pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'presales'");
  await pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT");
  await pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS force_password_change BOOLEAN DEFAULT TRUE");
  await bootstrapAdmin();
}

async function readStore() {
  if (storageMode === "file") {
    try {
      const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
      return Array.isArray(data.activities) ? data.activities : [];
    } catch {
      return [];
    }
  }
  const result = await pool.query("SELECT data FROM activities ORDER BY updated_at DESC");
  return result.rows.map((r) => r.data);
}

async function readUsers() {
  if (storageMode === "file") return readFileStore().users.map(fromFileUser).map(publicUser);
  const result = await pool.query("SELECT * FROM users ORDER BY display_name ASC");
  return result.rows.map(fromRow).map(publicUser);
}

async function createUser({ displayName, email, role }, password) {
  const cleanName = String(displayName || "").trim();
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanRole = ROLES.includes(role) ? role : "presales";
  if (!cleanName || !cleanEmail) return { error: "displayName and email are required" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return { error: "Invalid email format" };
  if (await findUser({ email: cleanEmail })) return { error: "User with this email already exists" };

  const base = makeUserIdFromEmail(cleanEmail);
  let userId = base;
  let suffix = 2;
  while (await findUser({ userId })) userId = `${base}-${suffix++}`;

  // A user created with a generated password must change it at first login.
  const forceChange = !password;
  const plain = password || temporaryPassword();
  const passwordHash = await bcrypt.hash(plain, 10);

  if (storageMode === "file") {
    const store = readFileStore();
    store.users.push({
      userId,
      displayName: cleanName,
      email: cleanEmail,
      role: cleanRole,
      active: true,
      presalesRegionId: DEFAULT_REGION,
      homeRegionId: DEFAULT_REGION,
      password_hash: passwordHash,
      force_password_change: forceChange
    });
    writeFileStore(store);
  } else {
    await pool.query(
      `INSERT INTO users (user_id, display_name, email, role, active, presales_region_id, home_region_id, password_hash, force_password_change)
       VALUES ($1, $2, $3, $4, TRUE, $5, $5, $6, $7)`,
      [userId, cleanName, cleanEmail, cleanRole, DEFAULT_REGION, passwordHash, forceChange]
    );
  }
  const user = publicUser(await findUser({ userId }));
  return forceChange ? { user, temporaryPassword: plain } : { user };
}

async function deleteUser(userId, actorId) {
  const id = String(userId || "").trim();
  if (!id) return { error: "userId is required" };
  if (id === actorId) return { error: "You cannot delete your own account" };

  if (storageMode === "file") {
    const store = readFileStore();
    const before = store.users.length;
    store.users = store.users.filter((u) => u.userId !== id);
    if (store.users.length === before) return { error: "User not found" };
    writeFileStore(store);
    return { deleted: true };
  }

  const result = await pool.query("DELETE FROM users WHERE user_id = $1", [id]);
  if (!result.rowCount) return { error: "User not found" };
  return { deleted: true };
}

async function writeStore(activities) {
  if (storageMode === "file") {
    const store = readFileStore();
    store.activities = activities;
    writeFileStore(store);
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("TRUNCATE TABLE activities");
    for (const a of activities) {
      await client.query(
        `INSERT INTO activities (id, external_fingerprint, data, created_at, updated_at)
         VALUES ($1, $2, $3::jsonb, COALESCE($4::timestamptz, NOW()), COALESCE($5::timestamptz, NOW()))`,
        [a.id, a.externalFingerprint || null, JSON.stringify(a), a.createdAt || null, a.updatedAt || null]
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// ---------- Routes ----------

app.get("/api/health", async (req, res) => {
  res.json({ status: "ok", app: "presight", storageMode });
});

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: "Email and password required" });

  const user = await findUser({ email: String(email).trim() });
  const ok = user && user.active && (await bcrypt.compare(String(password), user.passwordHash || ""));
  if (!ok) return res.status(401).json({ error: "Invalid credentials" });

  res.json({ token: signSession(user), user: publicUser(user) });
});

// Everything below needs a valid session, except the ingest endpoint, which
// has its own machine token.
app.use("/api", (req, res, next) => {
  if (req.path.startsWith("/superagent/")) return next();
  return requireAuth(req, res, next);
});

app.get("/api/auth/me", (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.post("/api/auth/change-password", async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!newPassword || String(newPassword).length < 8) {
    return res.status(400).json({ error: "Password must be at least 8 characters" });
  }
  // A forced reset (first login) skips the current-password check; a voluntary change does not.
  if (!req.user.needsPasswordReset) {
    const match = await bcrypt.compare(String(currentPassword || ""), req.user.passwordHash || "");
    if (!match) return res.status(401).json({ error: "Current password is incorrect" });
  }
  await setPassword(req.user.userId, String(newPassword), false);
  res.json({ success: true });
});

app.get("/api/config/taxonomies", async (req, res) => {
  const users = await readUsers();
  res.json({ enums: ENUMS, taxonomies: TAXONOMIES, users });
});

app.use("/api/admin", requireAdmin);

app.get("/api/admin/users", async (req, res) => {
  res.json({ items: await readUsers() });
});

app.post("/api/admin/users", async (req, res) => {
  const created = await createUser(req.body || {});
  if (created.error) return res.status(400).json({ error: created.error });
  return res.status(201).json(created);
});

app.delete("/api/admin/users/:userId", async (req, res) => {
  const result = await deleteUser(req.params.userId, req.user.userId);
  if (result.error) return res.status(400).json({ error: result.error });
  return res.json(result);
});

// Issues a one-time temporary password, shown once to the admin and never logged.
app.post("/api/admin/users/:userId/reset-password", async (req, res) => {
  const plain = temporaryPassword();
  const ok = await setPassword(req.params.userId, plain, true);
  if (!ok) return res.status(404).json({ error: "User not found" });
  res.json({
    success: true,
    temporaryPassword: plain,
    message: "Share this temporary password securely. The user must change it at next login."
  });
});

app.get("/api/activities", async (req, res) => {
  const activities = await readStore();
  const { month, commitStatus, sourceType } = req.query;
  const ownerUserId = scopeOwner(req, req.query.ownerUserId);
  let list = activities;
  if (month) list = list.filter((a) => String(a.date || "").startsWith(`${month}`));
  if (ownerUserId) list = list.filter((a) => a.ownerUserId === ownerUserId);
  if (commitStatus) list = list.filter((a) => a.commitStatus === commitStatus);
  if (sourceType) list = list.filter((a) => a.sourceType === sourceType);
  res.json({ items: list });
});

app.get("/api/reports/wins-losses", async (req, res) => {
  const { month } = req.query;
  const ownerUserId = scopeOwner(req, req.query.ownerUserId);
  let list = (await readStore()).filter((a) => a.recordStatus !== "archived");
  if (month) list = list.filter((a) => String(a.date || "").startsWith(`${month}`));
  if (ownerUserId) list = list.filter((a) => a.ownerUserId === ownerUserId);

  const wins = list.filter((a) => a.crmLinkStatus === "opportunity_linked" && a.dealOutcome === "win").length;
  const losses = list.filter((a) => a.dealOutcome === "loss").length;
  const totalEmailsSent = list.reduce((sum, a) => sum + (a.customerEmailsSent || 0), 0);
  const total = wins + losses;
  const winRate = total ? Number(((wins / total) * 100).toFixed(2)) : 0;
  res.json({ wins, losses, winRate, totalEmailsSent });
});

app.post("/api/activities", async (req, res) => {
  const nowIso = new Date().toISOString();
  const activities = await readStore();
  const users = await readUsers();
  const record = normalizeRecord(req.body || {}, nowIso);
  if (req.user.role !== "admin") record.ownerUserId = req.user.userId;
  const missing = validateRequired(record);
  if (missing.length) return res.status(400).json({ error: "Missing required fields", missing });
  if (!hasOwnerUser(record.ownerUserId, users)) return res.status(400).json({ error: "Invalid ownerUserId" });

  enforceLeadConstraint(record, activities);
  applySfdcConflict(record, users);
  activities.push(record);
  await writeStore(activities);
  return res.status(201).json({ item: record });
});

// Declared before "/:id" routes so Express does not treat "bulk-commit" as an id.
app.patch("/api/activities/bulk-commit", async (req, res) => {
  const { month } = req.body || {};
  const ownerUserId = scopeOwner(req, req.body?.ownerUserId);
  if (!month || !ownerUserId) return res.status(400).json({ error: "month and ownerUserId are required" });

  const activities = await readStore();
  let count = 0;
  const nowIso = new Date().toISOString();

  activities.forEach((a) => {
    if (
      a.ownerUserId === ownerUserId &&
      String(a.date || "").startsWith(month) &&
      a.recordStatus !== "archived" &&
      a.commitStatus !== "committed"
    ) {
      a.commitStatus = "committed";
      a.updatedAt = nowIso;
      count += 1;
    }
  });

  if (count > 0) await writeStore(activities);
  res.json({ success: true, count });
});

app.patch("/api/activities/:id", async (req, res) => {
  const activities = await readStore();
  const users = await readUsers();
  const idx = activities.findIndex((a) => a.id === req.params.id);
  if (idx === -1 || !canEdit(req, activities[idx])) return res.status(404).json({ error: "Activity not found" });

  const nowIso = new Date().toISOString();
  const merged = normalizeRecord({ ...activities[idx], ...req.body, id: activities[idx].id, createdAt: activities[idx].createdAt }, nowIso);
  if (req.user.role !== "admin") merged.ownerUserId = req.user.userId;
  const missing = validateRequired(merged);
  if (missing.length) return res.status(400).json({ error: "Missing required fields", missing });
  if (!hasOwnerUser(merged.ownerUserId, users)) return res.status(400).json({ error: "Invalid ownerUserId" });

  enforceLeadConstraint(merged, activities);
  applySfdcConflict(merged, users);
  activities[idx] = merged;
  await writeStore(activities);
  return res.json({ item: merged });
});

app.patch("/api/activities/:id/commit", async (req, res) => {
  const activities = await readStore();
  const idx = activities.findIndex((a) => a.id === req.params.id);
  if (idx === -1 || !canEdit(req, activities[idx])) return res.status(404).json({ error: "Activity not found" });

  const status = req.body?.commitStatus || (activities[idx].commitStatus === "committed" ? "not_committed" : "committed");
  if (!ENUMS.commitStatus.includes(status)) return res.status(400).json({ error: "Invalid commitStatus" });

  activities[idx].commitStatus = status;
  activities[idx].updatedAt = new Date().toISOString();
  await writeStore(activities);
  return res.json({ item: activities[idx] });
});

app.post("/api/activities/:id/reject", async (req, res) => {
  const activities = await readStore();
  const idx = activities.findIndex((a) => a.id === req.params.id);
  if (idx === -1 || !canEdit(req, activities[idx])) return res.status(404).json({ error: "Activity not found" });

  activities[idx].recordStatus = "archived";
  activities[idx].rejectedAt = new Date().toISOString();
  activities[idx].updatedAt = activities[idx].rejectedAt;
  await writeStore(activities);
  return res.json({ item: activities[idx] });
});

app.delete("/api/activities/:id", async (req, res) => {
  const activities = await readStore();
  const idx = activities.findIndex((a) => a.id === req.params.id);
  if (idx === -1 || !canEdit(req, activities[idx])) return res.status(404).json({ error: "Activity not found" });

  const removed = activities.splice(idx, 1)[0];
  await writeStore(activities);
  return res.json({ deleted: true, item: removed });
});

app.post("/api/superagent/ingest-batch", requireIngestAuth, async (req, res) => {
  const body = req.body || {};
  const records = Array.isArray(body.records) ? body.records : [];
  if (!records.length) return res.status(400).json({ error: "records[] is required" });

  const nowIso = new Date().toISOString();
  const activities = await readStore();
  const users = await readUsers();
  let inserted = 0;
  let updated = 0;
  let conflicts = 0;
  const errors = [];
  const previewItems = [];

  records.forEach((raw, i) => {
    const normalized = normalizeRecord(
      {
        ...raw,
        sourceType: "superagent",
        ingestBatchId: body.ingestBatchId || raw.ingestBatchId || `batch-${nowIso}`
      },
      nowIso
    );

    const missing = validateRequired(normalized);
    if (missing.length) {
      errors.push({ index: i, error: "Missing required fields", missing });
      return;
    }
    if (!normalized.externalFingerprint) {
      errors.push({ index: i, error: "externalFingerprint is required for ingest upsert" });
      return;
    }
    if (!hasOwnerUser(normalized.ownerUserId, users)) {
      errors.push({ index: i, error: "Invalid ownerUserId" });
      return;
    }

    const { action, idx } = upsertByFingerprint(activities, normalized);
    if (action === "update") {
      normalized.id = activities[idx].id;
      normalized.createdAt = activities[idx].createdAt || nowIso;
    }

    enforceLeadConstraint(normalized, activities);
    applySfdcConflict(normalized, users);
    if (normalized.roleConflictReason || normalized.sfdcConflictReason) conflicts += 1;

    if (action === "update") {
      activities[idx] = normalized;
      updated += 1;
      previewItems.push({ index: i, action: "updated", id: normalized.id, externalFingerprint: normalized.externalFingerprint });
    } else {
      activities.push(normalized);
      inserted += 1;
      previewItems.push({ index: i, action: "inserted", id: normalized.id, externalFingerprint: normalized.externalFingerprint });
    }
  });

  if (body.dryRun === true) {
    return res.json({
      dryRun: true,
      ingestBatchId: body.ingestBatchId || `batch-${nowIso}`,
      attempted: records.length,
      inserted,
      updated,
      conflicts,
      errors,
      previewItems
    });
  }

  await writeStore(activities);
  return res.status(errors.length ? 207 : 200).json({
    ingestBatchId: body.ingestBatchId || `batch-${nowIso}`,
    attempted: records.length,
    inserted,
    updated,
    conflicts,
    errors,
    items: previewItems
  });
});

app.use((req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

initStorage()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Presales Impact Console running on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error("Failed to initialize storage:", err);
    process.exit(1);
  });
