/* Ledgerline — app.js
   Offline, encrypted money & time tracker. Vanilla JS only.
   - State is encrypted with AES-GCM-256; the key is derived from the user's
     passphrase with PBKDF2-SHA-256 (600,000 rounds) and lives only in memory.
   - IndexedDB stores ciphertext only (salt + iv + data).
   - No network calls. No frameworks. User text is added via text nodes only. */

"use strict";

/* ============================== tiny helpers ============================== */

const $ = (sel, root) => (root || document).querySelector(sel);

function h(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const key of Object.keys(attrs)) {
      const val = attrs[key];
      if (val === null || val === undefined || val === false) continue;
      if (key === "class") node.className = val;
      else if (key === "style") node.style.cssText = val; /* CSSOM: allowed under strict CSP */
      else if (key === "html") node.innerHTML = val; /* trusted SVG icons only */
      else if (key.slice(0, 2) === "on" && typeof val === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), val);
      } else node.setAttribute(key, String(val));
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function uid() {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  let out = "";
  for (const b of bytes) out += b.toString(36).padStart(2, "0");
  return out;
}

function slug(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function escAttr(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function bytesToB64(bytes) {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function pad2(n) { return String(n).padStart(2, "0"); }

function todayStr(d) {
  d = d || new Date();
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}

function ymStr(d) {
  d = d || new Date();
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1);
}

function isoDay(iso) { return todayStr(new Date(iso)); }

function localTimeStr(iso) {
  const d = new Date(iso);
  return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
}

function fullDateStr(iso) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
  });
}

function dayLabel(day) {
  if (day === todayStr()) return "Today";
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (day === todayStr(y)) return "Yesterday";
  return new Date(day + "T12:00:00").toLocaleDateString("en-GB",
    { weekday: "short", day: "numeric", month: "short" });
}

function monthLabel(ym) {
  return new Date(ym + "-01T12:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

function fmtClock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hh = Math.floor(total / 3600);
  const mm = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  return pad2(hh) + ":" + pad2(mm) + ":" + pad2(ss);
}

function fmtDur(min) {
  const m = Math.max(0, Math.round(min));
  const hh = Math.floor(m / 60);
  return (hh ? hh + "h " : "") + (m % 60) + "m";
}

/* Amounts are integer minor units (cents). Display uses the chosen currency. */
function fmtMoney(minor, withCode) {
  const cur = state ? state.settings.currency : "ETB";
  const neg = minor < 0;
  const abs = Math.abs(minor) / 100;
  const body = abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (neg ? "-" : "") + (withCode ? cur + " " : "") + body;
}

function parseAmount(text) {
  const cleaned = String(text || "").replace(/[,\s]/g, "");
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const minor = Math.round(parseFloat(cleaned) * 100);
  if (!isFinite(minor) || minor <= 0 || minor > 900000000000) return null;
  return minor;
}

function parseOpening(text) {
  const s = String(text || "").trim();
  if (s === "") return 0;
  const cleaned = s.replace(/[,\s]/g, "").replace(/^-/, "-");
  if (!/^-?\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const minor = Math.round(parseFloat(cleaned) * 100);
  if (!isFinite(minor) || Math.abs(minor) > 900000000000) return null;
  return minor;
}

/* ================================ icons ================================= */

const svgWrap = (paths) =>
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + "</svg>";

const ICON = {
  logo: '<svg viewBox="0 0 64 64" width="26" height="26" aria-hidden="true">' +
    '<rect width="64" height="64" rx="16" fill="#141821"/>' +
    '<path d="M22 18v28h20" stroke="#2ED598" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>' +
    '<circle cx="42" cy="22" r="5" fill="#4D7CFE"/></svg>',
  back: svgWrap('<path d="M15 5l-7 7 7 7"/>'),
  home: svgWrap('<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>'),
  list: svgWrap('<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>'),
  plus: svgWrap('<path d="M12 5v14M5 12h14"/>'),
  card: svgWrap('<rect x="2.5" y="5" width="19" height="14" rx="3"/><path d="M2.5 10h19"/>'),
  chart: svgWrap('<path d="M4 20v-6M10 20V6M16 20v-9M21 20H3"/>'),
  out: svgWrap('<path d="M18 6L6 18M6 10v8h8"/>'),
  inc: svgWrap('<path d="M6 18L18 6M10 6h8v8"/>'),
  swap: svgWrap('<path d="M7 8h10M14 5l3 3-3 3M17 16H7M10 19l-3-3 3-3"/>'),
  timer: svgWrap('<circle cx="12" cy="13" r="8"/><path d="M12 13V9M10 2h4"/>'),
  play: svgWrap('<path d="M8 5.5v13l11-6.5z"/>'),
  stop: svgWrap('<rect x="7" y="7" width="10" height="10" rx="1.5"/>'),
  down: svgWrap('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  up: svgWrap('<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>'),
  doc: svgWrap('<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>'),
  chevL: svgWrap('<path d="M14 6l-6 6 6 6"/>'),
  chevR: svgWrap('<path d="M10 6l6 6-6 6"/>'),
  flip: svgWrap('<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>'),
  trash: svgWrap('<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13"/>'),
  edit: svgWrap('<path d="M4 20l4-1L20 7.5 16.5 4 5 15.5 4 20z"/>'),
  lock: svgWrap('<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  shield: svgWrap('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>'),
  user: svgWrap('<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>')
};

/* ============================== constants =============================== */

const PBKDF2_ROUNDS = 600000;
const IDLE_LOCK_MS_DEFAULT = 5 * 60 * 1000;
const BG_LOCK_MS = 60 * 1000;
const UNDO_MS = 6000;
const HOLD_MS = 2000;

const CURRENCIES = [
  ["ETB", "Ethiopian Birr"], ["USD", "US Dollar"], ["EUR", "Euro"], ["GBP", "British Pound"],
  ["KES", "Kenyan Shilling"], ["NGN", "Nigerian Naira"], ["GHS", "Ghanaian Cedi"], ["ZAR", "South African Rand"],
  ["TZS", "Tanzanian Shilling"], ["UGX", "Ugandan Shilling"], ["INR", "Indian Rupee"], ["AED", "UAE Dirham"],
  ["SAR", "Saudi Riyal"], ["CNY", "Chinese Yuan"], ["CAD", "Canadian Dollar"], ["AUD", "Australian Dollar"]
];

const EXPENSE_CATEGORIES = [
  "Food & drink", "Groceries", "Transport", "Fuel", "Airtime", "Data bundle",
  "Rent", "Utilities", "Electricity", "Water", "Internet", "Phone",
  "Health", "Medicine", "Education", "School fees", "Clothing", "Beauty",
  "Entertainment", "Subscriptions", "Charity", "Family support", "Travel",
  "Repairs", "Fees & charges", "Other"
];

const INCOME_CATEGORIES = [
  "Salary", "Business sales", "Freelance", "Gifts", "Interest", "Remittance", "Other income"
];

const TIME_CATEGORIES = [
  "Work", "Study", "Reading", "Exercise", "Family", "Chores",
  "Prayer", "Side project", "Volunteering", "Rest"
];

const ACCOUNT_TYPES = [
  ["cash", "Cash"], ["bank", "Bank"], ["mobile", "Mobile money"], ["savings", "Savings"]
];

/* ============================ state + vault ============================= */

let db = null;
let vault = null;        // encrypted record as stored in IndexedDB
let state = null;        // decrypted state (memory only)
let sessionKey = null;   // AES-GCM key (memory only, never persisted)
let vaultSalt = null;
let saveChain = Promise.resolve();
let idleTimer = 0;
let bgTimer = 0;
let undoSnapshot = null;
let undoTimer = 0;
let toastTimers = [];

const ui = {
  screen: "lock",
  addTab: "expense",
  month: ymStr(),
  accIndex: 0,
  accFlipped: false,
  filters: { activity: "all" },
  form: null
};

function seedState() {
  const now = Date.now();
  const mk = (label) => ({ id: slug(label), label });
  const acc = (name, type) => ({ id: uid(), name, type, opening: 0, frozen: false, archived: false, createdAt: now });
  return {
    v: 1,
    createdAt: now,
    updatedAt: now,
    settings: { currency: "ETB", name: "", lockIdleMin: 5, lastAccountId: null },
    accounts: [
      acc("Cash", "cash"),
      acc("Bank", "bank"),
      acc("Mobile money", "mobile"),
      acc("Savings", "savings")
    ],
    txns: [],
    time: [],
    timer: null,
    cat: {
      expense: EXPENSE_CATEGORIES.map(mk),
      income: INCOME_CATEGORIES.map(mk),
      time: TIME_CATEGORIES.map(mk)
    }
  };
}

/* ---------- IndexedDB: ciphertext only ---------- */

function idbOpen() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("ledgerline", 1);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains("vault")) database.createObjectStore("vault");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB unavailable"));
  });
}

function idbGet(key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("vault", "readonly");
    const req = tx.objectStore("vault").get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("vault", "readwrite");
    tx.objectStore("vault").put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function idbDelete(key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("vault", "readwrite");
    tx.objectStore("vault").delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/* ---------- crypto ---------- */

async function deriveKey(pass, salt, rounds) {
  const material = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt, iterations: rounds, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function decryptVault(pass, record) {
  const salt = b64ToBytes(record.salt);
  const iv = b64ToBytes(record.iv);
  const data = b64ToBytes(record.data);
  const rounds = record.rounds || PBKDF2_ROUNDS;
  const key = await deriveKey(pass, salt, rounds);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv }, key, data);
  return {
    state: JSON.parse(new TextDecoder().decode(plain)),
    key: key,
    salt: salt
  };
}

async function verifyPassphrase(pass, record) {
  try { await decryptVault(pass, record); return true; } catch (err) { return false; }
}

async function encryptState() {
  if (!sessionKey || !state) return;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(state));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, sessionKey, plain);
  vault = {
    v: 1,
    rounds: PBKDF2_ROUNDS,
    salt: bytesToB64(vaultSalt),
    iv: bytesToB64(iv),
    data: bytesToB64(new Uint8Array(cipher)),
    updatedAt: Date.now()
  };
  await idbPut("vault", vault);
}

function saveSoon() {
  saveChain = saveChain
    .catch(() => {})
    .then(() => encryptState())
    .catch((err) => toast("Could not save: " + err.message));
}

/* ---------- state mutations + undo ---------- */

function updateState(mutator, undoLabel) {
  if (undoLabel) {
    undoSnapshot = JSON.stringify(state);
    if (undoTimer) clearTimeout(undoTimer);
    undoTimer = setTimeout(() => { undoSnapshot = null; }, UNDO_MS);
  }
  mutator(state);
  state.updatedAt = Date.now();
  render();
  saveSoon();
  if (undoLabel) {
    toast(undoLabel, {
      undo: () => {
        if (!undoSnapshot) return;
        state = JSON.parse(undoSnapshot);
        undoSnapshot = null;
        clearTimeout(undoTimer);
        render();
        saveSoon();
      }
    });
  }
}

/* ---------- data helpers ---------- */

function accountById(id) {
  return state.accounts.find((a) => a.id === id) || null;
}

function accountUsable(a) { return !!a && !a.frozen && !a.archived; }

function usableAccount(id) {
  const a = accountById(id);
  return accountUsable(a) ? a : null;
}

function firstUsableAccount() {
  return state.accounts.find((a) => accountUsable(a)) || null;
}

function activeAccounts() { return state.accounts.filter((a) => !a.archived); }

function accountBalance(id) {
  const acc = accountById(id);
  let sum = acc && acc.opening ? acc.opening : 0;
  for (const t of state.txns) {
    if (t.kind === "expense") { if (t.from === id) sum -= t.amount; }
    else if (t.kind === "income") { if (t.to === id) sum += t.amount; }
    else {
      if (t.from === id) sum -= t.amount;
      if (t.to === id) sum += t.amount;
    }
  }
  return sum;
}

function totalBalance() {
  return activeAccounts().reduce((sum, a) => sum + accountBalance(a.id), 0);
}

function accountName(id) {
  const acc = accountById(id);
  return acc ? acc.name : "Unknown";
}

function catLabel(kind, id) {
  const list = state.cat[kind] || [];
  const cat = list.find((c) => c.id === id);
  return cat ? cat.label : "Other";
}

/* ============================ toasts + sheets =========================== */

function toast(message, opts) {
  opts = opts || {};
  const box = $("#toasts");
  const t = h("div", { class: "toast", role: "status" }, h("span", null, message));
  const dismiss = () => {
    t.classList.remove("show");
    setTimeout(() => t.remove(), 240);
  };
  if (opts.undo) {
    t.append(h("button", {
      class: "toast-undo",
      onclick: () => { dismiss(); opts.undo(); }
    }, "Undo"));
  }
  box.append(t);
  requestAnimationFrame(() => t.classList.add("show"));
  const life = setTimeout(dismiss, opts.undo ? UNDO_MS : 2600);
  toastTimers.push(life);
}

function openSheet(children) {
  const backdrop = h("div", { class: "sheet-backdrop" });
  const sheet = h("div", { class: "sheet", role: "dialog", "aria-modal": "true" }, ...children);
  backdrop.append(sheet);
  const close = () => {
    backdrop.remove();
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  backdrop.addEventListener("click", (e) => { if (e.target === backdrop) close(); });
  document.addEventListener("keydown", onKey);
  $("#sheets").append(backdrop);
  return close;
}

function confirmSheet(opts) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      close();
      resolve(val);
    };
    const close = openSheet([
      h("div", { class: "sheet-grab" }),
      h("h3", { class: "sheet-title" }, opts.title),
      opts.body ? h("p", { class: "sheet-body" }, opts.body) : null,
      h("div", { class: "sheet-actions" },
        h("button", {
          class: "btn " + (opts.danger ? "btn-danger" : "btn-primary") + " btn-block",
          onclick: () => finish(true)
        }, opts.confirmLabel || "Confirm"),
        h("button", { class: "btn btn-ghost btn-block", onclick: () => finish(false) }, "Cancel"))
    ]);
  });
}

function holdToConfirm(node, onDone) {
  let raf = 0;
  let start = 0;
  const setProgress = (p) => node.style.setProperty("--hold", (p * 100).toFixed(1) + "%");
  const cancel = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    node.classList.remove("holding");
    setProgress(0);
  };
  node.addEventListener("contextmenu", (e) => e.preventDefault());
  node.addEventListener("pointerdown", () => {
    start = performance.now();
    node.classList.add("holding");
    const step = (now) => {
      const p = (now - start) / HOLD_MS;
      if (p >= 1) { cancel(); onDone(); return; }
      setProgress(p);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => node.addEventListener(ev, cancel));
}

/* ============================== chrome ================================== */

function backBtn() {
  return h("button", { class: "icon-btn", "aria-label": "Back", onclick: () => go("home") },
    h("span", { html: ICON.back }));
}

function topBar(title, left, right) {
  return h("header", { class: "screen-head" },
    left || null,
    h("h1", null, title),
    right || null);
}

function navBar() {
  const item = (id, label, icon) => h("button", {
    class: "nav-btn" + (ui.screen === id ? " active" : ""),
    "aria-label": label,
    onclick: () => go(id)
  }, h("span", { html: icon }), h("span", null, label));
  return h("nav", { class: "navbar", "aria-label": "Main" },
    item("home", "Home", ICON.home),
    item("activity", "Activity", ICON.list),
    h("button", { class: "nav-add", "aria-label": "Add", onclick: () => goAdd(ui.addTab) },
      h("span", { class: "nav-plus", html: ICON.plus })),
    item("accounts", "Accounts", ICON.card),
    item("reports", "Reports", ICON.chart));
}

function timerBanner() {
  if (!state || !state.timer) return null;
  const t = state.timer;
  return h("button", { class: "timer-banner", onclick: () => goAdd("time") },
    h("span", { class: "timer-dot" }),
    h("div", { class: "timer-main" },
      h("div", { class: "timer-title" }, "Recording · " + catLabel("time", t.activityId)),
      h("div", { class: "timer-time" }, fmtClock(Date.now() - t.startedAt))),
    h("span", {
      class: "btn btn-danger", role: "button",
      onclick: (e) => { e.stopPropagation(); stopTimer(); }
    }, h("span", { html: ICON.stop }), "Stop"));
}

/* ============================== router ================================== */

function go(screen) {
  ui.screen = screen;
  if (screen === "home") ui.form = null;
  render();
  window.scrollTo(0, 0);
}

function goAdd(tab) {
  ui.screen = "add";
  ui.addTab = tab || ui.addTab || "expense";
  resetForm();
  render();
  window.scrollTo(0, 0);
}

function defaultForm() {
  const acc = usableAccount(state.settings.lastAccountId) || firstUsableAccount();
  return {
    editId: null,
    amount: "",
    accountId: acc ? acc.id : null,
    toAccountId: null,
    catId: state.cat.expense[0].id,
    activityId: state.cat.time[0].id,
    note: "",
    date: todayStr(),
    minutes: "",
    mode: state.timer ? "manual" : "timer"
  };
}

function resetForm() {
  ui.form = defaultForm();
}

function lockNow() {
  clearTimeout(idleTimer);
  clearTimeout(bgTimer);
  sessionKey = null;
  state = null;
  ui.screen = "lock";
  ui.form = null;
  ui.accFlipped = false;
  render();
}

function resetIdleLock() {
  if (!state || !sessionKey) return;
  clearTimeout(idleTimer);
  const minutes = (state.settings && state.settings.lockIdleMin) || 5;
  idleTimer = setTimeout(lockNow, minutes * 60 * 1000);
}

function tickTimers() {
  if (!state || !state.timer) return;
  const text = fmtClock(Date.now() - state.timer.startedAt);
  document.querySelectorAll(".timer-time").forEach((node) => { node.textContent = text; });
}

/* ============================ lock screen =============================== */

function renderLock() {
  const setup = !vault;
  const p1 = h("input", { class: "lock-input", type: "password", autocomplete: "new-password",
    placeholder: setup ? "Create a passphrase" : "Passphrase", id: "lp1" });
  const p2 = setup ? h("input", { class: "lock-input", type: "password", autocomplete: "new-password",
    placeholder: "Repeat passphrase", id: "lp2" }) : null;
  const err = h("div", { class: "lock-err", "aria-live": "polite" });
  const btn = h("button", { class: "btn btn-primary btn-block", onclick: submit },
    setup ? "Create encrypted vault" : "Unlock");
  const card = h("div", { class: "lock-card" },
    h("div", { class: "brand" }, h("span", { class: "brand-badge", html: ICON.logo }), h("span", { class: "brand-name" }, "Ledgerline")),
    h("p", { class: "lock-title" }, setup ? "Set a passphrase to encrypt your ledger" : "Enter your passphrase"),
    p1, p2, err, btn,
    setup
      ? h("p", { class: "lock-hint" }, "Everything is encrypted on this device only. If you forget the passphrase, the data cannot be recovered — there is no reset and no cloud backup. Write it down.")
      : h("button", { class: "btn-danger-text", onclick: forgot }, "Forgot passphrase?"));

  p1.addEventListener("keydown", (e) => { if (e.key === "Enter") (p2 || btn).focus(); });
  if (p2) p2.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });

  async function submit() {
    err.textContent = "";
    btn.disabled = true;
    try {
      if (setup) {
        if ((p1.value || "").length < 8) { err.textContent = "Use at least 8 characters."; return; }
        if (p1.value !== p2.value) { err.textContent = "Passphrases do not match."; return; }
        vaultSalt = crypto.getRandomValues(new Uint8Array(16));
        state = seedState();
        sessionKey = await deriveKey(p1.value, vaultSalt, PBKDF2_ROUNDS);
        await encryptState();
        ui.screen = "home";
        ui.form = null;
        resetIdleLock();
        render();
      } else {
        const res = await decryptVault(p1.value, vault);
        state = res.state;
        sessionKey = res.key;
        vaultSalt = res.salt;
        ui.screen = "home";
        ui.form = null;
        resetIdleLock();
        render();
      }
    } catch (err2) {
      err.textContent = "Wrong passphrase. Try again.";
      card.classList.remove("shake");
      void card.offsetWidth;
      card.classList.add("shake");
    } finally {
      btn.disabled = false;
    }
  }

  async function forgot() {
    const ok = await confirmSheet({
      title: "Erase this vault?",
      body: "Without the passphrase the data cannot be decrypted. This erases the encrypted vault from this device permanently.",
      confirmLabel: "Erase everything",
      danger: true
    });
    if (!ok) return;
    await idbDelete("vault");
    vault = null;
    state = null;
    sessionKey = null;
    render();
  }

  return h("div", { class: "lock-screen" }, card);
}

/* ============================= home screen ============================== */

function renderHome() {
  const today = todayStr();
  let spent = 0;
  let earned = 0;
  let tmins = 0;
  for (const t of state.txns) {
    if (isoDay(t.at) !== today) continue;
    if (t.kind === "expense") spent += t.amount;
    else if (t.kind === "income") earned += t.amount;
  }
  for (const e of state.time) {
    if (isoDay(e.startedAt) === today) tmins += e.minutes;
  }
  const recent = state.txns.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5);
  const recentList = recent.length
    ? h("div", { class: "list" }, recent.map(txnRow))
    : h("div", { class: "empty" }, "No transactions yet — tap + to add your first one.");
  const greetingName = state.settings.name ? ", " + state.settings.name : "";
  return h("div", { class: "screen" },
    topBar("Ledgerline" + greetingName, null,
      h("button", { class: "icon-btn", "aria-label": "Profile", onclick: () => go("profile") },
        h("span", { html: ICON.user }))),
    h("div", { class: "screen-body" },
      timerBanner(),
      h("div", { class: "balance-card" },
        h("div", { class: "balance-label" }, "Total balance"),
        h("div", { class: "balance-amount" }, fmtMoney(totalBalance(), true)),
        h("div", { class: "balance-sub" }, activeAccounts().length + " accounts · encrypted on this device")),
      h("div", { class: "stat-row" },
        stat("Spent today", fmtMoney(spent), ""),
        stat("Earned today", fmtMoney(earned), "green"),
        stat("Time today", fmtDur(tmins), "blue")),
      h("div", { class: "row-actions" },
        h("button", { class: "btn btn-primary", onclick: () => goAdd("expense") }, h("span", { html: ICON.out }), "Expense"),
        h("button", { class: "btn btn-blue", onclick: () => goAdd("income") }, h("span", { html: ICON.inc }), "Income")),
      h("div", { class: "row-actions" },
        h("button", { class: "btn btn-ghost", onclick: () => goAdd("transfer") }, h("span", { html: ICON.swap }), "Transfer"),
        h("button", { class: "btn btn-ghost", onclick: () => goAdd("time") }, h("span", { html: ICON.timer }), "Time")),
      h("div", { class: "section-label" }, "Recent"),
      recentList),
    navBar());
}

function stat(label, value, colorClass) {
  return h("div", { class: "stat" },
    h("div", { class: "stat-label" }, label),
    h("div", { class: "stat-value " + (colorClass || "") }, value));
}

/* ============================= add screen =============================== */

function renderAdd() {
  if (!ui.form) resetForm();
  const tabs = [["expense", "Expense"], ["income", "Income"], ["transfer", "Transfer"], ["time", "Time"]];
  const seg = h("div", { class: "seg" }, tabs.map(([id, label]) =>
    h("button", {
      class: "seg-btn" + (ui.addTab === id ? " on" : ""),
      onclick: () => { ui.addTab = id; resetForm(); render(); }
    }, label)));
  const titles = { expense: "New expense", income: "New income", transfer: "New transfer", time: "Log time" };
  const isEdit = !!ui.form.editId;
  return h("div", { class: "screen" },
    topBar(isEdit ? "Edit entry" : titles[ui.addTab], backBtn()),
    h("div", { class: "screen-body" },
      seg,
      timerBanner(),
      ui.addTab === "time" ? timeForm() : moneyForm(ui.addTab)));
}

function moneyForm(kind) {
  const f = ui.form;
  const avail = state.accounts.filter((a) => accountUsable(a));
  const wrap = [];
  wrap.push(h("div", { class: "amount-field" },
    h("input", {
      type: "text", inputmode: "decimal", placeholder: "0.00", value: f.amount,
      "aria-label": "Amount", oninput: (e) => { f.amount = e.target.value; }
    }),
    h("span", { class: "cur" }, state.settings.currency)));
  if (kind === "transfer") {
    wrap.push(accountChips("From", avail, f.accountId, (id) => { f.accountId = id; render(); }));
    wrap.push(accountChips("To", avail.filter((a) => a.id !== f.accountId), f.toAccountId,
      (id) => { f.toAccountId = id; render(); }));
  } else {
    wrap.push(accountChips(kind === "expense" ? "From account" : "To account", avail, f.accountId,
      (id) => { f.accountId = id; render(); }));
    const cats = state.cat[kind];
    wrap.push(h("div", { class: "field" },
      h("label", null, kind === "expense" ? "Category" : "Source"),
      h("div", { class: "cat-grid" }, cats.map((c) =>
        h("button", {
          class: "cat-btn" + (f.catId === c.id ? " on" : ""),
          onclick: () => { f.catId = c.id; render(); }
        }, c.label)))));
  }
  wrap.push(h("div", { class: "field" },
    h("label", null, "Note (optional)"),
    h("input", { class: "input", type: "text", maxlength: "200", placeholder: "What was this for?",
      value: f.note, oninput: (e) => { f.note = e.target.value; } })));
  wrap.push(h("div", { class: "field" },
    h("label", null, "Date"),
    h("input", { class: "input", type: "date", value: f.date, max: todayStr(),
      onchange: (e) => { f.date = e.target.value; } })));
  wrap.push(h("button", { class: "btn btn-primary btn-block", onclick: () => saveMoney(kind) },
    f.editId ? "Save changes" : "Save " + kind));
  return wrap;
}

function accountChips(label, list, selected, onpick) {
  return h("div", { class: "field" }, h("label", null, label),
    h("div", { class: "chips" },
      list.length
        ? list.map((a) => h("button", {
            class: "chip" + (selected === a.id ? " on" : ""),
            onclick: () => onpick(a.id)
          }, a.name + " · " + fmtMoney(accountBalance(a.id))))
        : [h("span", { class: "empty" }, "No available accounts — unfreeze or add one in Accounts")]));
}

function timeForm() {
  const f = ui.form;
  const wrap = [];
  wrap.push(h("div", { class: "seg seg-2" },
    h("button", {
      class: "seg-btn" + (f.mode === "timer" ? " on" : ""),
      onclick: () => { f.mode = "timer"; render(); }
    }, "Timer"),
    h("button", {
      class: "seg-btn" + (f.mode === "manual" ? " on" : ""),
      onclick: () => { f.mode = "manual"; render(); }
    }, "Manual")));
  wrap.push(h("div", { class: "field" },
    h("label", null, "Activity"),
    h("div", { class: "cat-grid" }, state.cat.time.map((c) =>
      h("button", {
        class: "cat-btn" + (f.activityId === c.id ? " on" : ""),
        onclick: () => { f.activityId = c.id; render(); }
      }, c.label)))));
  if (f.mode === "timer") {
    if (state.timer) {
      wrap.push(h("div", { class: "timer-banner", style: "padding:16px" },
        h("span", { class: "timer-dot" }),
        h("div", { class: "timer-main" },
          h("div", { class: "timer-title" }, catLabel("time", state.timer.activityId)),
          h("div", { class: "timer-time" }, fmtClock(Date.now() - state.timer.startedAt))),
        h("button", { class: "btn btn-danger", onclick: stopTimer },
          h("span", { html: ICON.stop }), "Stop")));
      if (state.timer.note) wrap.push(h("p", { class: "sheet-body muted" }, "Note: " + state.timer.note));
    } else {
      wrap.push(h("button", { class: "btn btn-blue btn-block", onclick: startTimer },
        h("span", { html: ICON.play }), "Start timer"));
      wrap.push(h("div", { class: "field" },
        h("label", null, "Note (optional)"),
        h("input", { class: "input", type: "text", maxlength: "200", placeholder: "What are you working on?",
          value: f.note, oninput: (e) => { f.note = e.target.value; } })));
      wrap.push(h("p", { class: "sheet-body muted" },
        "The timer keeps counting even if the app is closed or the phone is locked. Stop it to save the entry."));
    }
  } else {
    wrap.push(h("div", { class: "field" },
      h("label", null, "Minutes"),
      h("input", { class: "input", type: "text", inputmode: "numeric", placeholder: "e.g. 45",
        value: f.minutes, oninput: (e) => { f.minutes = e.target.value; } })));
    wrap.push(h("div", { class: "field" },
      h("label", null, "Date"),
      h("input", { class: "input", type: "date", value: f.date, max: todayStr(),
        onchange: (e) => { f.date = e.target.value; } })));
    wrap.push(h("div", { class: "field" },
      h("label", null, "Note (optional)"),
      h("input", { class: "input", type: "text", maxlength: "200", placeholder: "What was this for?",
        value: f.note, oninput: (e) => { f.note = e.target.value; } })));
    wrap.push(h("button", { class: "btn btn-primary btn-block", onclick: saveManualTime },
      f.editId ? "Save changes" : "Save time entry"));
  }
  return wrap;
}

/* ---------- save handlers ---------- */

function saveMoney(kind) {
  const f = ui.form;
  const amount = parseAmount(f.amount);
  if (!amount) { toast("Enter a valid amount first"); return; }
  const acc = usableAccount(f.accountId);
  if (!acc) { toast("Pick an available account"); return; }
  let toId = null;
  if (kind === "transfer") {
    const to = usableAccount(f.toAccountId);
    if (!to) { toast("Pick a destination account"); return; }
    if (to.id === acc.id) { toast("From and To must be different"); return; }
    toId = to.id;
  } else if (!f.catId) {
    toast("Pick a category");
    return;
  }
  const isEdit = !!f.editId;
  const existing = isEdit ? state.txns.find((t) => t.id === f.editId) : null;
  const at = existing && isoDay(existing.at) === f.date ? existing.at : new Date(f.date + "T12:00:00").toISOString();
  const rec = {
    id: isEdit ? f.editId : uid(),
    kind: kind,
    amount: amount,
    from: kind === "income" ? null : acc.id,
    to: kind === "income" ? acc.id : toId,
    catId: kind === "transfer" ? null : f.catId,
    note: (f.note || "").trim().slice(0, 200),
    at: at,
    createdAt: existing ? existing.createdAt : Date.now()
  };
  updateState((s) => {
    if (isEdit) {
      const i = s.txns.findIndex((x) => x.id === rec.id);
      if (i > -1) s.txns[i] = rec;
    } else {
      s.txns.push(rec);
    }
    s.settings.lastAccountId = acc.id;
  }, isEdit ? null : (kind === "expense" ? "Expense saved" : kind === "income" ? "Income saved" : "Transfer saved"));
  if (isEdit) toast("Entry updated");
  go("home");
}

function saveManualTime() {
  const f = ui.form;
  const minutes = Math.round(Number(f.minutes));
  if (!isFinite(minutes) || minutes < 1 || minutes > 1440) { toast("Enter a duration in minutes (1–1440)"); return; }
  if (!f.activityId) { toast("Pick an activity"); return; }
  const isEdit = !!f.editId;
  const existing = isEdit ? state.time.find((x) => x.id === f.editId) : null;
  let startedAt;
  if (existing && isoDay(existing.startedAt) === f.date) {
    startedAt = existing.startedAt;
  } else if (existing) {
    const old = new Date(existing.startedAt);
    startedAt = new Date(f.date + "T" + pad2(old.getHours()) + ":" + pad2(old.getMinutes()) + ":00").toISOString();
  } else {
    startedAt = new Date(f.date + "T12:00:00").toISOString();
  }
  const rec = {
    id: isEdit ? f.editId : uid(),
    activityId: f.activityId,
    note: (f.note || "").trim().slice(0, 200),
    startedAt: startedAt,
    endedAt: new Date(new Date(startedAt).getTime() + minutes * 60000).toISOString(),
    minutes: minutes
  };
  updateState((s) => {
    if (isEdit) {
      const i = s.time.findIndex((x) => x.id === rec.id);
      if (i > -1) s.time[i] = rec;
    } else {
      s.time.push(rec);
    }
  }, isEdit ? null : "Time saved — " + fmtDur(minutes));
  if (isEdit) toast("Time entry updated");
  go("home");
}

function startTimer() {
  const f = ui.form;
  if (!f.activityId) { toast("Pick an activity first"); return; }
  updateState((s) => {
    s.timer = { startedAt: Date.now(), activityId: f.activityId, note: (f.note || "").trim().slice(0, 200) };
  }, "Timer started");
}

function stopTimer() {
  const t = state && state.timer;
  if (!t) return;
  const ended = Date.now();
  const minutes = Math.max(1, Math.round((ended - t.startedAt) / 60000));
  const rec = {
    id: uid(),
    activityId: t.activityId,
    note: t.note || "",
    startedAt: new Date(t.startedAt).toISOString(),
    endedAt: new Date(ended).toISOString(),
    minutes: minutes
  };
  updateState((s) => {
    s.time.push(rec);
    s.timer = null;
  }, "Time saved — " + fmtDur(minutes));
}

/* =========================== activity screen ============================ */

function txnRow(t) {
  const icon = t.kind === "expense" ? ICON.out : t.kind === "income" ? ICON.inc : ICON.swap;
  const title = t.kind === "transfer" ? "Transfer" : catLabel(t.kind, t.catId);
  const sub = t.note || (t.kind === "transfer"
    ? accountName(t.from) + " → " + accountName(t.to)
    : accountName(t.kind === "income" ? t.to : t.from));
  const cls = t.kind === "income" ? "pos" : t.kind === "expense" ? "neg" : "blue";
  const sign = t.kind === "income" ? "+" : t.kind === "expense" ? "-" : "";
  return h("button", { class: "list-item", onclick: () => moneyDetail(t) },
    h("span", { class: "item-icon " + t.kind, html: icon }),
    h("div", { class: "item-main" },
      h("div", { class: "item-title" }, title),
      sub ? h("div", { class: "item-sub" }, sub) : null),
    h("span", { class: "item-amt " + cls }, sign + fmtMoney(t.amount)));
}

function timeRow(e) {
  const sub = e.note || (localTimeStr(e.startedAt) + " – " + localTimeStr(e.endedAt));
  return h("button", { class: "list-item", onclick: () => timeDetail(e) },
    h("span", { class: "item-icon time", html: ICON.timer }),
    h("div", { class: "item-main" },
      h("div", { class: "item-title" }, catLabel("time", e.activityId)),
      h("div", { class: "item-sub" }, sub)),
    h("span", { class: "item-amt amber" }, fmtDur(e.minutes)));
}

function buildGroups(filter) {
  const items = [];
  if (filter === "time" || filter === "all") {
    for (const e of state.time) items.push({ key: e.startedAt, day: isoDay(e.startedAt), e: e, t: null });
  }
  if (filter !== "time") {
    for (const t of state.txns) {
      if (filter === "all" || t.kind === filter) items.push({ key: t.at, day: isoDay(t.at), e: null, t: t });
    }
  }
  items.sort((a, b) => b.key.localeCompare(a.key));
  const groups = [];
  let current = null;
  for (const item of items) {
    if (!current || current.day !== item.day) {
      current = { day: item.day, items: [] };
      groups.push(current);
    }
    current.items.push(item);
  }
  return groups.map((g) => {
    let out = 0;
    let inn = 0;
    let mins = 0;
    for (const it of g.items) {
      if (it.t) {
        if (it.t.kind === "expense") out += it.t.amount;
        else if (it.t.kind === "income") inn += it.t.amount;
      } else mins += it.e.minutes;
    }
    const bits = [];
    if (out) bits.push("-" + fmtMoney(out));
    if (inn) bits.push("+" + fmtMoney(inn));
    if (mins) bits.push(fmtDur(mins));
    return h("section", null,
      h("div", { class: "day-head" },
        h("span", null, dayLabel(g.day)),
        bits.length ? h("span", { class: "day-sum" }, bits.join("  ·  ")) : null),
      h("div", { class: "list" }, g.items.map((it) => (it.t ? txnRow(it.t) : timeRow(it.e)))));
  });
}

function renderActivity() {
  const filters = [["all", "All"], ["expense", "Expense"], ["income", "Income"], ["transfer", "Transfer"], ["time", "Time"]];
  const chips = h("div", { class: "chips" }, filters.map(([id, label]) =>
    h("button", {
      class: "chip" + (ui.filters.activity === id ? " on" : ""),
      onclick: () => { ui.filters.activity = id; render(); }
    }, label)));
  const groups = buildGroups(ui.filters.activity);
  return h("div", { class: "screen" },
    topBar("Activity"),
    h("div", { class: "screen-body" },
      timerBanner(),
      chips,
      groups.length ? groups : h("div", { class: "empty" }, "Nothing here yet.")),
    navBar());
}

/* ---------- detail sheets ---------- */

function moneyDetail(t) {
  const rows = [
    ["Type", t.kind === "expense" ? "Expense" : t.kind === "income" ? "Income" : "Transfer"],
    [t.kind === "transfer" ? "From" : t.kind === "expense" ? "Account" : "To account",
      accountName(t.kind === "income" ? t.to : t.from)]
  ];
  if (t.kind === "transfer") rows.push(["To", accountName(t.to)]);
  if (t.kind !== "transfer") rows.push(["Category", catLabel(t.kind, t.catId)]);
  rows.push(["Date", fullDateStr(t.at)]);
  if (t.note) rows.push(["Note", t.note]);
  const close = openSheet([
    h("div", { class: "sheet-grab" }),
    h("h3", { class: "sheet-title" }, fmtMoney(t.amount, true)),
    h("div", { class: "detail-rows" }, rows.map(([k, v]) =>
      h("div", null, h("span", null, k), h("b", null, v)))),
    h("div", { class: "sheet-actions" },
      h("button", { class: "btn btn-ghost btn-block", onclick: () => { close(); editMoney(t); } },
        h("span", { html: ICON.edit }), "Edit"),
      h("button", { class: "btn btn-danger btn-block", onclick: async () => {
        close();
        const ok = await confirmSheet({
          title: "Delete this entry?",
          body: "It will be removed from your ledger. You get 6 seconds to undo.",
          confirmLabel: "Delete",
          danger: true
        });
        if (ok) updateState((s) => { s.txns = s.txns.filter((x) => x.id !== t.id); }, "Entry deleted");
      } }, h("span", { html: ICON.trash }), "Delete"))
  ]);
}

function timeDetail(e) {
  const rows = [
    ["Activity", catLabel("time", e.activityId)],
    ["Date", fullDateStr(e.startedAt)],
    ["Duration", fmtDur(e.minutes)]
  ];
  if (e.note) rows.push(["Note", e.note]);
  const close = openSheet([
    h("div", { class: "sheet-grab" }),
    h("h3", { class: "sheet-title" }, "Time entry"),
    h("div", { class: "detail-rows" }, rows.map(([k, v]) =>
      h("div", null, h("span", null, k), h("b", null, v)))),
    h("div", { class: "sheet-actions" },
      h("button", { class: "btn btn-ghost btn-block", onclick: () => { close(); editTime(e); } },
        h("span", { html: ICON.edit }), "Edit"),
      h("button", { class: "btn btn-danger btn-block", onclick: async () => {
        close();
        const ok = await confirmSheet({
          title: "Delete this time entry?",
          body: "It will be removed from your ledger. You get 6 seconds to undo.",
          confirmLabel: "Delete",
          danger: true
        });
        if (ok) updateState((s) => { s.time = s.time.filter((x) => x.id !== e.id); }, "Entry deleted");
      } }, h("span", { html: ICON.trash }), "Delete"))
  ]);
}

function editMoney(t) {
  ui.screen = "add";
  ui.addTab = t.kind;
  ui.form = defaultForm();
  ui.form.editId = t.id;
  ui.form.amount = (t.amount / 100).toFixed(2);
  ui.form.accountId = t.kind === "income" ? t.to : t.from;
  ui.form.toAccountId = t.to || null;
  ui.form.catId = t.catId || state.cat[t.kind][0].id;
  ui.form.note = t.note || "";
  ui.form.date = isoDay(t.at);
  render();
  window.scrollTo(0, 0);
}

function editTime(e) {
  ui.screen = "add";
  ui.addTab = "time";
  ui.form = defaultForm();
  ui.form.editId = e.id;
  ui.form.mode = "manual";
  ui.form.activityId = e.activityId;
  ui.form.minutes = String(e.minutes);
  ui.form.note = e.note || "";
  ui.form.date = isoDay(e.startedAt);
  render();
  window.scrollTo(0, 0);
}

/* ============================ accounts screen =========================== */

function typeLabel(type) {
  const found = ACCOUNT_TYPES.find(([v]) => v === type);
  return found ? found[1] : type;
}

function accountCard(acc, index, depth) {
  const bal = accountBalance(acc.id);
  const front = h("div", { class: "acc-face front " + acc.type },
    h("div", { class: "acc-top" },
      h("span", { class: "acc-chip" }, typeLabel(acc.type)),
      acc.frozen ? h("span", { class: "frozen-badge" }, "Frozen") : null),
    h("div", { class: "acc-name" }, acc.name),
    h("div", { class: "acc-bal" }, fmtMoney(bal)),
    h("div", { class: "acc-sub" }, "Opening " + fmtMoney(acc.opening || 0)),
    h("div", { class: "acc-hint" }, depth === 0 ? "Tap to flip" : "Tap to bring forward"));
  const back = h("div", { class: "acc-face back" },
    h("div", { class: "acc-top" },
      h("span", { class: "acc-chip" }, typeLabel(acc.type)),
      h("span", { class: "acc-chip" }, "Details")),
    h("div", { class: "acc-back-rows" },
      backRow("Balance", fmtMoney(bal)),
      backRow("Opening balance", fmtMoney(acc.opening || 0)),
      backRow("Created", new Date(acc.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })),
      backRow("Status", acc.frozen ? "Frozen" : "Active")),
    h("div", { class: "acc-actions" },
      h("button", { class: "btn btn-ghost", onclick: (e) => { e.stopPropagation(); toggleFreeze(acc.id); } },
        acc.frozen ? "Unfreeze" : "Freeze"),
      h("button", { class: "btn btn-ghost", onclick: (e) => { e.stopPropagation(); accountForm(acc); } }, "Edit"),
      h("button", { class: "btn btn-ghost", onclick: (e) => { e.stopPropagation(); archiveAccount(acc.id); } }, "Archive")));
  return h("div", {
    class: "acc-card d" + Math.min(depth, 4) + (depth === 0 && ui.accFlipped ? " flipped" : ""),
    dataset: { index: String(index) }
  }, front, back);
}

function backRow(k, v) {
  return h("div", null, h("span", null, k), h("b", null, v));
}

function renderAccounts() {
  const active = activeAccounts();
  const archived = state.accounts.filter((a) => a.archived);
  if (ui.accIndex >= active.length) ui.accIndex = Math.max(0, active.length - 1);
  const stack = h("div", { class: "acc-stack" });
  active.forEach((acc, i) => {
    const depth = i - ui.accIndex;
    if (depth < 0 || depth > 4) return;
    stack.append(accountCard(acc, i, depth));
  });
  if (!active.length) stack.append(h("div", { class: "empty" }, "No accounts yet. Add one below."));

  let startX = null;
  let moved = false;
  stack.addEventListener("pointerdown", (e) => { startX = e.clientX; moved = false; });
  stack.addEventListener("pointerup", (e) => {
    if (startX === null) return;
    const dx = e.clientX - startX;
    startX = null;
    if (Math.abs(dx) > 12) moved = true;
    if (dx <= -40) moveAcc(1);
    else if (dx >= 40) moveAcc(-1);
  });
  stack.addEventListener("click", (e) => {
    if (moved) return;
    const cardNode = e.target.closest(".acc-card");
    if (!cardNode) return;
    const idx = Number(cardNode.dataset.index);
    if (idx === ui.accIndex) { ui.accFlipped = !ui.accFlipped; render(); }
    else { ui.accIndex = idx; ui.accFlipped = false; render(); }
  });

  const archivedSection = archived.length ? [
    h("div", { class: "section-label" }, "Archived"),
    h("div", { class: "list" }, archived.map((a) =>
      h("div", { class: "list-item" },
        h("span", { class: "item-icon letter" }, (a.name || "?").charAt(0).toUpperCase()),
        h("div", { class: "item-main" },
          h("div", { class: "item-title" }, a.name),
          h("div", { class: "item-sub" }, "Balance " + fmtMoney(accountBalance(a.id)))),
        h("button", { class: "btn btn-ghost", style: "padding:8px 12px;font-size:12.5px",
          onclick: () => restoreAccount(a.id) }, "Restore"))))
  ] : null;

  return h("div", { class: "screen" },
    topBar("Accounts"),
    h("div", { class: "screen-body" },
      timerBanner(),
      stack,
      h("div", { class: "stack-controls" },
        h("button", { class: "icon-btn", "aria-label": "Previous card", onclick: () => moveAcc(-1) },
          h("span", { html: ICON.chevL })),
        h("button", { class: "btn btn-ghost", onclick: () => { ui.accFlipped = !ui.accFlipped; render(); } },
          h("span", { html: ICON.flip }), "Flip"),
        h("button", { class: "icon-btn", "aria-label": "Next card", onclick: () => moveAcc(1) },
          h("span", { html: ICON.chevR }))),
      h("button", { class: "btn btn-primary btn-block", onclick: () => accountForm(null) },
        h("span", { html: ICON.plus }), "Add account"),
      archivedSection),
    navBar());
}

function moveAcc(dir) {
  const active = activeAccounts();
  const next = ui.accIndex + dir;
  if (next < 0 || next >= active.length) return;
  ui.accIndex = next;
  ui.accFlipped = false;
  render();
}

function toggleFreeze(id) {
  updateState((s) => {
    const a = s.accounts.find((x) => x.id === id);
    if (a) a.frozen = !a.frozen;
  }, null);
  const a = accountById(id);
  toast(a && a.frozen ? "Account frozen" : "Account unfrozen");
}

function archiveAccount(id) {
  updateState((s) => {
    const a = s.accounts.find((x) => x.id === id);
    if (a) a.archived = true;
  }, null);
  toast("Account archived");
}

function restoreAccount(id) {
  updateState((s) => {
    const a = s.accounts.find((x) => x.id === id);
    if (a) a.archived = false;
  }, null);
  toast("Account restored");
}

function accountForm(acc) {
  const isEdit = !!acc;
  const name = h("input", { class: "input", type: "text", maxlength: "24", placeholder: "Account name",
    value: isEdit ? acc.name : "" });
  const type = h("select", { class: "select" }, ACCOUNT_TYPES.map(([v, l]) =>
    h("option", { value: v, selected: isEdit ? acc.type === v : v === "cash" }, l)));
  const opening = h("input", { class: "input", type: "text", inputmode: "decimal", placeholder: "0.00",
    value: isEdit ? (acc.opening / 100).toFixed(2) : "" });
  const err = h("div", { class: "lock-err" });
  const close = openSheet([
    h("div", { class: "sheet-grab" }),
    h("h3", { class: "sheet-title" }, isEdit ? "Edit account" : "New account"),
    h("div", { class: "field" }, h("label", null, "Name"), name),
    h("div", { class: "field" }, h("label", null, "Type"), type),
    h("div", { class: "field" }, h("label", null, "Opening balance"), opening),
    err,
    h("div", { class: "sheet-actions" },
      h("button", { class: "btn btn-primary btn-block", onclick: save },
        isEdit ? "Save changes" : "Create account"),
      h("button", { class: "btn btn-ghost btn-block", onclick: close }, "Cancel"))
  ]);

  function save() {
    err.textContent = "";
    const n = name.value.trim();
    if (!n) { err.textContent = "Give the account a name."; return; }
    const op = parseOpening(opening.value);
    if (op === null) { err.textContent = "Opening balance looks wrong."; return; }
    if (isEdit) {
      updateState((s) => {
        const a = s.accounts.find((x) => x.id === acc.id);
        if (a) { a.name = n; a.type = type.value; a.opening = op; }
      }, null);
      toast("Account updated");
    } else {
      updateState((s) => {
        s.accounts.push({ id: uid(), name: n, type: type.value, opening: op, frozen: false, archived: false, createdAt: Date.now() });
      }, null);
      toast("Account created");
    }
    close();
  }
}

/* ============================ reports screen ============================ */

function reportData(ym) {
  const money = state.txns.filter((t) => isoDay(t.at).slice(0, 7) === ym);
  const timeE = state.time.filter((e) => isoDay(e.startedAt).slice(0, 7) === ym);
  const inc = money.filter((t) => t.kind === "income").reduce((a, t) => a + t.amount, 0);
  const exp = money.filter((t) => t.kind === "expense").reduce((a, t) => a + t.amount, 0);
  const mins = timeE.reduce((a, e) => a + e.minutes, 0);
  return {
    money: money,
    timeE: timeE,
    inc: inc,
    exp: exp,
    mins: mins,
    expB: breakdown(money.filter((t) => t.kind === "expense"), (t) => catLabel("expense", t.catId), (t) => t.amount),
    incB: breakdown(money.filter((t) => t.kind === "income"), (t) => catLabel("income", t.catId), (t) => t.amount),
    timB: breakdown(timeE, (e) => catLabel("time", e.activityId), (e) => e.minutes)
  };
}

function breakdown(list, keyFn, valFn) {
  const map = new Map();
  for (const item of list) {
    const k = keyFn(item) || "Other";
    map.set(k, (map.get(k) || 0) + valFn(item));
  }
  return Array.from(map, ([label, value]) => ({ label: label, value: value })).sort((a, b) => b.value - a.value);
}

function barSection(title, items, color, fmtVal) {
  if (!items.length) return null;
  const max = items[0].value;
  return h("section", null,
    h("div", { class: "section-label" }, title),
    h("div", { class: "card" }, items.map((it) =>
      h("div", { class: "bar-row" },
        h("div", { class: "bar-top" },
          h("span", null, it.label),
          h("span", { class: "bar-val" }, fmtVal(it.value))),
        h("div", { class: "bar-track" },
          h("div", { class: "bar-fill " + color,
            style: "width:" + (max ? Math.max(4, (it.value / max) * 100) : 4) + "%" }))))));
}

function renderReports() {
  const r = reportData(ui.month);
  const net = r.inc - r.exp;
  return h("div", { class: "screen" },
    topBar("Reports"),
    h("div", { class: "screen-body" },
      timerBanner(),
      h("div", { class: "field" },
        h("label", null, "Month"),
        h("input", { class: "input", type: "month", value: ui.month, max: ymStr(),
          onchange: (e) => { ui.month = e.target.value || ui.month; render(); } })),
      h("div", { class: "rep-grid" },
        stat("Income", fmtMoney(r.inc, true), "green"),
        stat("Expenses", fmtMoney(r.exp, true), "red"),
        stat("Net", (net < 0 ? "-" : "") + fmtMoney(Math.abs(net), true), net > 0 ? "green" : net < 0 ? "red" : ""),
        stat("Time invested", fmtDur(r.mins), "blue")),
      (!r.money.length && !r.timeE.length) ? h("div", { class: "empty" }, "No records this month yet.") : null,
      barSection("Expenses by category", r.expB.slice(0, 8), "green", (v) => fmtMoney(v)),
      barSection("Income by category", r.incB.slice(0, 8), "blue", (v) => fmtMoney(v)),
      barSection("Time by activity", r.timB.slice(0, 8), "amber", (v) => fmtDur(v)),
      h("div", { class: "row-actions" },
        h("button", { class: "btn btn-ghost", onclick: exportReportCSV }, h("span", { html: ICON.doc }), "CSV"),
        h("button", { class: "btn btn-ghost", onclick: exportReportPDF }, h("span", { html: ICON.doc }), "PDF"))),
    navBar());
}

/* ============================ profile screen ============================ */

function profRow(icon, label, control, hint) {
  return h("div", { class: "prof-item" },
    h("span", { class: "prof-icon", html: icon }),
    h("div", { class: "prof-main" },
      h("div", { class: "prof-label" }, label),
      hint ? h("div", { class: "prof-hint" }, hint) : null),
    control || null);
}

function profAction(icon, label, hint, onclick, danger) {
  return h("button", { class: "prof-item", onclick: onclick },
    h("span", { class: "prof-icon" + (danger ? " danger" : ""), html: icon }),
    h("div", { class: "prof-main" },
      h("div", { class: "prof-label" }, label),
      hint ? h("div", { class: "prof-hint" }, hint) : null),
    h("span", { class: "prof-chev", html: ICON.chevR }));
}

function renderProfile() {
  const s = state.settings;
  const nameIn = h("input", { type: "text", maxlength: "24", placeholder: "Your name", value: s.name,
    onchange: (e) => { updateState((st) => { st.settings.name = e.target.value.trim().slice(0, 24); }, null); } });
  const curSel = h("select", null, CURRENCIES.map(([code, nm]) =>
    h("option", { value: code, selected: code === s.currency }, code + " — " + nm)));
  curSel.addEventListener("change", () => {
    updateState((st) => { st.settings.currency = curSel.value; }, null);
    toast("Currency set to " + curSel.value);
  });
  const lockSel = h("select", null, [[1, "1 minute"], [5, "5 minutes"], [15, "15 minutes"], [60, "1 hour"]]
    .map(([v, l]) => h("option", { value: String(v), selected: v === s.lockIdleMin }, l)));
  lockSel.addEventListener("change", () => {
    updateState((st) => { st.settings.lockIdleMin = Number(lockSel.value); }, null);
    resetIdleLock();
  });

  const fileIn = h("input", { type: "file", accept: ".json,application/json", class: "hidden",
    onchange: (e) => importBackup(e) });
  const delBtn = h("button", { class: "prof-item hold-btn" },
    h("span", { class: "prof-icon danger", html: ICON.trash }),
    h("div", { class: "prof-main" },
      h("div", { class: "prof-label" }, "Delete all data"),
      h("div", { class: "prof-hint" }, "Press and hold for 2 seconds")),
    h("span", { class: "prof-chev", html: ICON.chevR }));
  holdToConfirm(delBtn, async () => {
    const ok = await confirmSheet({
      title: "Delete all data?",
      body: "Every transaction, time entry and account will be erased from this device. This cannot be undone after the undo window closes.",
      confirmLabel: "Delete all",
      danger: true
    });
    if (ok) deleteAllData();
  });

  return h("div", { class: "screen" },
    topBar("Profile", backBtn()),
    h("div", { class: "screen-body" },
      fileIn,
      h("div", { class: "prof-list" },
        profRow(ICON.user, "Display name", nameIn),
        profRow(ICON.card, "Currency", curSel)),
      h("div", { class: "prof-list" },
        profRow(ICON.lock, "Auto-lock after", lockSel),
        profAction(ICON.shield, "Change passphrase", "Requires the current passphrase", () => changePassSheet()),
        profAction(ICON.lock, "Lock now", null, () => lockNow(), true)),
      h("div", { class: "prof-list" },
        profAction(ICON.down, "Export encrypted backup", "Encrypted .json — re-import on any device", () => exportBackup()),
        profAction(ICON.up, "Import backup", "Replaces the vault on this device", () => fileIn.click()),
        profAction(ICON.doc, "Export CSV (all data)", "Transactions and time, spreadsheet-friendly", () => exportAllCSV())),
      delBtn,
      h("div", { class: "about-card" },
        h("b", null, "Ledgerline 1.0.0"),
        h("p", null, "Offline and single-user. Data is encrypted with AES-GCM-256 (PBKDF2, 600,000 rounds) and stored only in this browser's IndexedDB. No servers, no accounts, no analytics. If you forget the passphrase, the data cannot be recovered."))),
    navBar());
}

function changePassSheet() {
  const cur = h("input", { class: "input", type: "password", placeholder: "Current passphrase", autocomplete: "off" });
  const n1 = h("input", { class: "input", type: "password", placeholder: "New passphrase (min 8 characters)", autocomplete: "new-password" });
  const n2 = h("input", { class: "input", type: "password", placeholder: "Repeat new passphrase", autocomplete: "new-password" });
  const err = h("div", { class: "lock-err" });
  const close = openSheet([
    h("div", { class: "sheet-grab" }),
    h("h3", { class: "sheet-title" }, "Change passphrase"),
    h("div", { class: "field" }, cur),
    h("div", { class: "field" }, n1),
    h("div", { class: "field" }, n2),
    err,
    h("div", { class: "sheet-actions" },
      h("button", { class: "btn btn-primary btn-block", onclick: apply }, "Change passphrase"),
      h("button", { class: "btn btn-ghost btn-block", onclick: close }, "Cancel"))
  ]);

  async function apply() {
    err.textContent = "";
    if (!(await verifyPassphrase(cur.value, vault))) { err.textContent = "Current passphrase is wrong."; return; }
    if ((n1.value || "").length < 8) { err.textContent = "New passphrase needs at least 8 characters."; return; }
    if (n1.value !== n2.value) { err.textContent = "New passphrases do not match."; return; }
    vaultSalt = crypto.getRandomValues(new Uint8Array(16));
    sessionKey = await deriveKey(n1.value, vaultSalt, PBKDF2_ROUNDS);
    await encryptState();
    toast("Passphrase changed");
    close();
  }
}

function deleteAllData() {
  const snapshot = JSON.stringify(state);
  state = seedState();
  render();
  saveSoon();
  undoSnapshot = snapshot;
  if (undoTimer) clearTimeout(undoTimer);
  undoTimer = setTimeout(() => { undoSnapshot = null; }, UNDO_MS);
  toast("All data deleted", {
    undo: () => {
      if (!undoSnapshot) return;
      state = JSON.parse(undoSnapshot);
      undoSnapshot = null;
      clearTimeout(undoTimer);
      render();
      saveSoon();
    }
  });
}

/* ============================== exports ================================= */

function downloadFile(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 800);
}

function stamp() { return todayStr().replace(/-/g, ""); }

function csvCell(v) {
  let s = String(v === null || v === undefined ? "" : v).replace(/\r?\n/g, " ");
  if (/^[=+\-@]/.test(s)) s = "'" + s; /* neutralize spreadsheet formula injection */
  return /[",]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function csvFile(rows) {
  return "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

const CSV_HEAD = ["Date", "Time", "Type", "Category", "Account", "To", "Note", "Amount", "Unit"];

function moneyCsvRows(list) {
  return list.map((t) => [
    isoDay(t.at),
    localTimeStr(t.at),
    t.kind === "expense" ? "Expense" : t.kind === "income" ? "Income" : "Transfer",
    t.kind === "transfer" ? "" : catLabel(t.kind, t.catId),
    accountName(t.kind === "income" ? t.to : t.from),
    t.kind === "transfer" ? accountName(t.to) : "",
    t.note || "",
    (t.amount / 100).toFixed(2),
    state.settings.currency
  ]);
}

function exportReportCSV() {
  const ym = ui.month;
  const r = reportData(ym);
  const rows = [CSV_HEAD];
  for (const row of moneyCsvRows(r.money.slice().sort((a, b) => a.at.localeCompare(b.at)))) rows.push(row);
  downloadFile("ledgerline-" + ym + ".csv", new Blob([csvFile(rows)], { type: "text/csv" }));
  toast("CSV exported");
}

function exportAllCSV() {
  const rows = [CSV_HEAD];
  for (const row of moneyCsvRows(state.txns.slice().sort((a, b) => a.at.localeCompare(b.at)))) rows.push(row);
  for (const e of state.time.slice().sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
    rows.push([isoDay(e.startedAt), localTimeStr(e.startedAt), "Time", catLabel("time", e.activityId),
      "", "", e.note || "", String(e.minutes), "minutes"]);
  }
  downloadFile("ledgerline-all-" + stamp() + ".csv", new Blob([csvFile(rows)], { type: "text/csv" }));
  toast("CSV exported");
}

function exportBackup() {
  if (!vault) { toast("Nothing to export yet"); return; }
  const payload = { app: "ledgerline", v: 1, exportedAt: new Date().toISOString(), vault: vault };
  downloadFile("ledgerline-backup-" + stamp() + ".json",
    new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  toast("Encrypted backup exported");
}

async function importBackup(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = "";
  if (!file) return;
  const ok = await confirmSheet({
    title: "Replace vault with backup?",
    body: "The encrypted vault on this device will be replaced by the backup file. After the page reloads, unlock with the backup's passphrase.",
    confirmLabel: "Import",
    danger: true
  });
  if (!ok) return;
  try {
    const data = JSON.parse(await file.text());
    if (!data || data.app !== "ledgerline" || !data.vault || !data.vault.data) throw new Error("bad file");
    await idbPut("vault", data.vault);
    location.reload();
  } catch (err) {
    toast("Not a valid Ledgerline backup");
  }
}

/* ---------- on-device PDF (no libraries) ---------- */

function exportReportPDF() {
  const ym = ui.month;
  const r = reportData(ym);
  const net = r.inc - r.exp;
  const pct = (v, total) => (total ? Math.round((v / total) * 100) + "%" : "0%");
  const m0 = (v) => fmtMoney(v, true);
  const doc = {
    title: "Ledgerline report",
    subtitle: monthLabel(ym) + " - generated on this device",
    blocks: [
      { heading: "Summary", rows: [
        ["Income", m0(r.inc)],
        ["Expenses", m0(r.exp)],
        ["Net", (net < 0 ? "-" : "") + m0(Math.abs(net)), true],
        ["Time invested", fmtDur(r.mins)]
      ] },
      { heading: "Expenses by category", rows: r.expB.map((x) => [x.label, m0(x.value) + " (" + pct(x.value, r.exp) + ")"]) },
      { heading: "Income by category", rows: r.incB.map((x) => [x.label, m0(x.value) + " (" + pct(x.value, r.inc) + ")"]) },
      { heading: "Time by activity", rows: r.timB.map((x) => [x.label, fmtDur(x.value)]) }
    ]
  };
  downloadFile("ledgerline-" + ym + ".pdf", makePDF(doc));
  toast("PDF exported");
}

function makePDF(doc) {
  const W = 595.28, H = 841.89, M = 48;
  const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const latin = (s) => String(s).replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
  const col = (c) => c.map((x) => x.toFixed(3)).join(" ");
  const textW = (s, size) => {
    let w = 0;
    for (const ch of s) {
      w += /[iIl1jft.,;:'!()\[\]| ]/.test(ch) ? size * 0.28 : /[mwMW@]/.test(ch) ? size * 0.85 : size * 0.53;
    }
    return w;
  };
  const pages = [];
  let cur = [];
  let y = 0;
  const newPage = () => { if (cur.length) pages.push(cur); cur = []; y = H - M; };
  const need = (hgt) => { if (y - hgt < M + 56) newPage(); };

  function pair(l, v, opts) {
    opts = opts || {};
    const size = opts.size || 10.5;
    const gap = opts.gap || 15;
    need(gap);
    const c = opts.color || [0.12, 0.13, 0.17];
    const f = opts.bold ? "F2" : "F1";
    cur.push("BT /" + f + " " + size + " Tf " + col(c) + " rg 1 0 0 1 " + M + " " + y.toFixed(2) + " Tm (" + esc(latin(l)) + ") Tj ET");
    const w = textW(latin(v), size);
    cur.push("BT /" + f + " " + size + " Tf " + col(opts.vcolor || c) + " rg 1 0 0 1 " + (W - M - w).toFixed(2) + " " + y.toFixed(2) + " Tm (" + esc(latin(v)) + ") Tj ET");
    y -= gap;
  }

  function heading(t) {
    need(26);
    cur.push("BT /F2 12.5 Tf " + col([0.05, 0.42, 0.3]) + " rg 1 0 0 1 " + M + " " + y.toFixed(2) + " Tm (" + esc(latin(t)) + ") Tj ET");
    cur.push("0.85 0.87 0.9 RG 0.7 w " + M + " " + (y - 6).toFixed(2) + " m " + (W - M).toFixed(2) + " " + (y - 6).toFixed(2) + " l S");
    y -= 22;
  }

  y = H - M;
  cur.push("0.05 0.06 0.09 rg 0 " + (H - 64).toFixed(2) + " " + W.toFixed(2) + " 64 re f");
  cur.push("BT /F2 17 Tf 1 1 1 rg 1 0 0 1 " + M + " " + (H - 36).toFixed(2) + " Tm (" + esc(latin(doc.title)) + ") Tj ET");
  cur.push("BT /F1 9.5 Tf " + col([0.62, 0.68, 0.78]) + " rg 1 0 0 1 " + M + " " + (H - 53).toFixed(2) + " Tm (" + esc(latin(doc.subtitle || "")) + ") Tj ET");
  y = H - 64 - 26;

  for (const b of doc.blocks) {
    heading(b.heading);
    for (const row of b.rows) pair(row[0], row[1], { bold: !!row[2] });
    y -= 6;
  }
  newPage();

  const n = pages.length;
  const streams = pages.map((lines, i) => {
    const foot = "BT /F1 8 Tf " + col([0.55, 0.58, 0.65]) + " rg 1 0 0 1 " + M + " " + (M - 20).toFixed(2) +
      " Tm (" + esc("Ledgerline - generated on device - no data left this device") + ") Tj ET" +
      "BT /F1 8 Tf " + col([0.55, 0.58, 0.65]) + " rg 1 0 0 1 " +
      (W - M - textW("Page " + (i + 1) + " of " + n, 8)).toFixed(2) + " " + (M - 20).toFixed(2) +
      " Tm (" + esc("Page " + (i + 1) + " of " + n) + ") Tj ET";
    return lines.join("\n") + "\n" + foot;
  });

  let pdf = "%PDF-1.4\n";
  const offsets = [];
  const put = (num, body) => { offsets[num] = pdf.length; pdf += num + " 0 obj\n" + body + "\nendobj\n"; };
  put(1, "<< /Type /Catalog /Pages 2 0 R >>");
  put(2, "<< /Type /Pages /Kids [" + streams.map((s, i) => (5 + i * 2) + " 0 R").join(" ") + "] /Count " + n + " >>");
  put(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  put(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  streams.forEach((s, i) => {
    put(5 + i * 2, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + W + " " + H + "] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + (6 + i * 2) + " 0 R >>");
    put(6 + i * 2, "<< /Length " + s.length + " >>\nstream\n" + s + "\nendstream");
  });
  const xrefPos = pdf.length;
  const count = 4 + n * 2 + 1;
  pdf += "xref\n0 " + count + "\n0000000000 65535 f \n";
  for (let i = 1; i < count; i++) pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  pdf += "trailer\n<< /Size " + count + " /Root 1 0 R >>\nstartxref\n" + xrefPos + "\n%%EOF";
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 255;
  return new Blob([bytes], { type: "application/pdf" });
}

/* ============================== boot ==================================== */

function render() {
  const root = $("#app");
  if (!state) {
    root.replaceChildren(renderLock());
    return;
  }
  const screens = {
    home: renderHome,
    add: renderAdd,
    activity: renderActivity,
    accounts: renderAccounts,
    reports: renderReports,
    profile: renderProfile
  };
  const fn = screens[ui.screen] || renderHome;
  root.replaceChildren(fn());
}

function fatal(msg) {
  document.body.replaceChildren(h("div", { class: "lock-screen" },
    h("div", { class: "lock-card" },
      h("div", { class: "brand" }, h("span", { class: "brand-badge", html: ICON.logo }), h("span", { class: "brand-name" }, "Ledgerline")),
      h("p", { class: "lock-title" }, msg),
      h("button", { class: "btn btn-ghost btn-block", onclick: () => location.reload() }, "Reload"))));
}

async function boot() {
  try {
    db = await idbOpen();
    vault = await idbGet("vault");
  } catch (err) {
    fatal("Could not open encrypted storage: " + (err && err.message ? err.message : err));
    return;
  }
  setInterval(tickTimers, 1000);
  render();
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

["pointerdown", "keydown", "touchstart", "wheel"].forEach((ev) =>
  document.addEventListener(ev, resetIdleLock, { capture: true, passive: true }));

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearTimeout(bgTimer);
    bgTimer = setTimeout(lockNow, BG_LOCK_MS);
  } else {
    clearTimeout(bgTimer);
    resetIdleLock();
  }
});

boot();
