"use strict";

/* Ledgerline — offline, encrypted money & time tracker.
   Vanilla JS. No frameworks, no build step, no network requests.
   All user-supplied text is inserted through DOM text nodes (textContent),
   never through HTML strings. The only innerHTML used is static icon markup. */

/* ---------- tiny helpers ---------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "dataset") Object.assign(node.dataset, v);
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "html") node.innerHTML = v; /* trusted static SVG icons only */
    else if (k === "style" && typeof v === "object") Object.assign(node.style, v);
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return node;
}

function uid() {
  const b = new Uint8Array(9);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

function rand(n) {
  const u = new Uint8Array(n);
  crypto.getRandomValues(u);
  return u;
}

const b64 = {
  enc(u8) {
    let s = "";
    const CH = 32768;
    for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  },
  dec(s) {
    const raw = atob(s);
    const u = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) u[i] = raw.charCodeAt(i);
    return u;
  }
};

function slug(label) {
  return String(label).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

/* ---------- icons (static, trusted markup) ---------- */

const svgWrap = (d) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

const I = {
  LOGO: `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#12151C"/><path d="M22 18v28h20" stroke="#2ED598" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="42" cy="22" r="5" fill="#4D7CFE"/></svg>`,
  BACK: svgWrap(`<path d="M15 5l-7 7 7 7"/>`),
  HOME: svgWrap(`<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>`),
  LIST: svgWrap(`<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>`),
  PLUS: svgWrap(`<path d="M12 5v14M5 12h14"/>`),
  CARD: svgWrap(`<rect x="2.5" y="5" width="19" height="14" rx="3"/><path d="M2.5 10h19"/>`),
  CHART: svgWrap(`<path d="M4 20v-6M10 20V6M16 20v-9M21 20H3"/>`),
  OUT: svgWrap(`<path d="M12 5v14M6 13l6 6 6-6"/>`),
  IN: svgWrap(`<path d="M12 19V5M6 11l6-6 6 6"/>`),
  SWAP: svgWrap(`<path d="M7 8h10M14 5l3 3-3 3M17 16H7M10 19l-3-3 3-3"/>`),
  TIMER: svgWrap(`<circle cx="12" cy="13" r="8"/><path d="M12 13V9M10 2h4"/>`),
  PLAY: svgWrap(`<path d="M8 5l11 7-11 7z"/>`),
  STOP: svgWrap(`<rect x="7" y="7" width="10" height="10" rx="1.5"/>`),
  DOWN: svgWrap(`<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>`),
  UP: svgWrap(`<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>`),
  DOC: svgWrap(`<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>`),
  CHEVL: svgWrap(`<path d="M14 6l-6 6 6 6"/>`),
  CHEVR: svgWrap(`<path d="M10 6l6 6-6 6"/>`),
  FLIP: svgWrap(`<path d="M21 12a9 9 0 11-2.6-6.4"/><path d="M21 3v6h-6"/>`),
  TRASH: svgWrap(`<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13"/>`),
  EDIT: svgWrap(`<path d="M4 20l4-1L20 7.5 16.5 4 5 15.5 4 20z"/>`),
  LOCK: svgWrap(`<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 118 0v3"/>`),
  SHIELD: svgWrap(`<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>`),
  USER: svgWrap(`<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>`)
};

/* ---------- constants ---------- */

const PBKDF2_ITERATIONS = 600000;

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

const CURRENCIES = [
  ["ETB", "Ethiopian Birr"], ["USD", "US Dollar"], ["EUR", "Euro"], ["GBP", "British Pound"],
  ["KES", "Kenyan Shilling"], ["NGN", "Nigerian Naira"], ["GHS", "Ghanaian Cedi"], ["ZAR", "South African Rand"],
  ["TZS", "Tanzanian Shilling"], ["UGX", "Ugandan Shilling"], ["INR", "Indian Rupee"], ["AED", "UAE Dirham"],
  ["SAR", "Saudi Riyal"], ["CNY", "Chinese Yuan"], ["CAD", "Canadian Dollar"], ["AUD", "Australian Dollar"]
];

const ACCOUNT_TYPES = [
  ["cash", "Cash"], ["bank", "Bank"], ["mobile", "Mobile money"], ["savings", "Savings"]
];

const KIND_LABELS = { expense: "Expense", income: "Income", transfer: "Transfer", time: "Time" };

/* ---------- state ---------- */

let db = null;
let vault = null;          // encrypted record as stored in IndexedDB
let state = null;          // decrypted state (memory only)
let sessionKey = null;     // AES-GCM key (memory only, never persisted)
let vaultSalt = null;      // current PBKDF2 salt
let saveChain = Promise.resolve();
let idleT = 0;
let bgT = 0;
let undoState = null;
let undoT = 0;

const ui = {
  screen: "lock",
  addTab: "expense",
  month: null,
  accountIndex: 0,
  flipped: false,
  edit: null,
  filters: { activity: "all" },
  form: null
};

function seedState() {
  const t = Date.now();
  const mk = (label) => ({ id: slug(label), label });
  const acc = (name, type) => ({ id: uid(), name, type, opening: 0, frozen: false, archived: false, createdAt: t });
  return {
    v: 1,
    createdAt: t,
    updatedAt: t,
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

/* ---------- IndexedDB (ciphertext only) ---------- */

function idbOpen() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("ledgerline", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("vault"); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error || new Error("IndexedDB unavailable"));
  });
}

function idbGet(database) {
  return new Promise((res, rej) => {
    const rq = database.transaction("vault", "readonly").objectStore("vault").get("vault");
    rq.onsuccess = () => res(rq.result || null);
    rq.onerror = () => rej(rq.error);
  });
}

function idbPut(database, rec) {
  return new Promise((res, rej) => {
    const tx = database.transaction("vault", "readwrite");
    tx.objectStore("vault").put(rec, "vault");
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

function idbDel(database) {
  return new Promise((res, rej) => {
    const tx = database.transaction("vault", "readwrite");
    tx.objectStore("vault").delete("vault");
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

/* ---------- crypto ---------- */

async function deriveKey(pass, salt, iterations) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function decryptWith(pass, record) {
  const salt = b64.dec(record.salt);
  const iv = b64.dec(record.iv);
  const ct = b64.dec(record.ct);
  const key = await deriveKey(pass, salt, record.iterations || PBKDF2_ITERATIONS);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return { state: JSON.parse(new TextDecoder().decode(pt)), key, salt };
}

async function verifyPass(pass, record) {
  try { await decryptWith(pass, record); return true; }
  catch { return false; }
}

async function saveVault() {
  if (!sessionKey || !state) return;
  const iv = rand(12);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    sessionKey,
    new TextEncoder().encode(JSON.stringify(state))
  );
  vault = {
    v: 1,
    iterations: PBKDF2_ITERATIONS,
    salt: b64.enc(vaultSalt),
    iv: b64.enc(iv),
    ct: b64.enc(new Uint8Array(ct)),
    updatedAt: Date.now()
  };
  await idbPut(db, vault);
}

/* ---------- formatting ---------- */

function todayStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}

function ymStr(d = new Date()) { return todayStr(d).slice(0, 7); }

function localDay(iso) { return todayStr(new Date(iso)); }

function hm(iso) {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function nowClock() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
}

function isoAt(dateStr, keepISO) {
  if (keepISO && localDay(keepISO) === dateStr) return keepISO;
  return new Date(dateStr + "T" + nowClock()).toISOString();
}

function dayLabel(key) {
  if (key === todayStr()) return "Today";
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (key === todayStr(y)) return "Yesterday";
  return new Date(key + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

function fullDate(iso) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
  });
}

function shortDate(t) {
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function monthLabel(ym) {
  const d = new Date(ym + "-01T12:00:00");
  return isNaN(d) ? ym : d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

function fmtMoney(minor, withCode = false) {
  const neg = minor < 0;
  const s = (Math.abs(minor) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (neg ? "-" : "") + (withCode ? state.settings.currency + " " : "") + s;
}

function fmtDur(min) {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  return (h ? h + "h " : "") + (m % 60) + "m";
}

function fmtClock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const p = (n) => String(n).padStart(2, "0");
  return p(h) + ":" + p(m) + ":" + p(sec);
}

function parseAmount(str) {
  const s = String(str || "").replace(/[^\d.]/g, "");
  if (!s) return null;
  const n = Number(s);
  if (!isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

function parseOpening(str) {
  const s = String(str || "").trim();
  if (s === "") return 0;
  const n = Number(s.replace(/[^0-9.\-]/g, ""));
  if (!isFinite(n)) return null;
  return Math.round(n * 100);
}

/* ---------- data helpers ---------- */

function accountById(id) { return state.accounts.find((a) => a.id === id) || null; }

function usableAccount(id) {
  const a = accountById(id);
  return a && !a.frozen && !a.archived ? a : null;
}

function firstUsable() {
  return state.accounts.find((a) => !a.frozen && !a.archived) || null;
}

function activeAccounts() { return state.accounts.filter((a) => !a.archived); }

function balance(id) {
  const a = accountById(id);
  let b = a && a.opening ? a.opening : 0;
  for (const t of state.txns) {
    if (t.kind === "expense") { if (t.accountId === id) b -= t.amount; }
    else if (t.kind === "income") { if (t.accountId === id) b += t.amount; }
    else { if (t.accountId === id) b -= t.amount; if (t.toAccountId === id) b += t.amount; }
  }
  return b;
}

function totalBalance() {
  return activeAccounts().reduce((sum, a) => sum + balance(a.id), 0);
}

function accName(id) {
  const a = accountById(id);
  return a ? a.name : "Unknown account";
}

function catLabel(id) {
  for (const key of ["expense", "income", "time"]) {
    const c = state.cat[key].find((x) => x.id === id);
    if (c) return c.label;
  }
  return "Other";
}

function activityLabel(id) { return catLabel(id); }

function kindLabel(k) { return KIND_LABELS[k] || "Entry"; }

/* ---------- toast / sheets / hold ---------- */

function toast(msg, opts = {}) {
  const wrap = $("#toasts");
  const t = el("div", { class: "toast" }, el("span", {}, msg));
  const dismiss = () => { t.classList.remove("show"); setTimeout(() => t.remove(), 220); };
  if (opts.undo) t.append(el("button", { class: "toast-undo", onclick: () => { dismiss(); opts.undo(); } }, "Undo"));
  wrap.append(t);
  requestAnimationFrame(() => t.classList.add("show"));
  setTimeout(dismiss, opts.undo ? 6000 : 2600);
}

function openSheet(children) {
  const wrap = el("div", { class: "sheet-wrap" });
  const close = () => { wrap.classList.remove("open"); setTimeout(() => wrap.remove(), 260); };
  wrap.append(
    el("div", { class: "backdrop", onclick: close }),
    el("div", { class: "sheet", role: "dialog", "aria-modal": "true" }, ...children)
  );
  $("#sheets").append(wrap);
  requestAnimationFrame(() => wrap.classList.add("open"));
  return close;
}

function confirmSheet({ title, body, confirmLabel = "Confirm", danger = false }) {
  return new Promise((resolve) => {
    let done = false;
    const close = (val) => {
      if (done) return;
      done = true;
      c();
      resolve(val);
    };
    const c = openSheet([
      el("div", { class: "grab" }),
      el("h3", { class: "sheet-title" }, title),
      body ? el("p", { class: "sheet-body" }, body) : null,
      el("div", { class: "sheet-actions" },
        el("button", { class: "btn " + (danger ? "btn-danger" : "btn-primary"), onclick: () => close(true) }, confirmLabel),
        el("button", { class: "btn btn-ghost", onclick: () => close(false) }, "Cancel"))
    ]);
  });
}

function holdToConfirm(node, ms, onDone) {
  let raf = 0;
  let start = 0;
  const set = (p) => node.style.setProperty("--hold", (p * 100).toFixed(1) + "%");
  const cancel = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    node.classList.remove("holding");
    set(0);
  };
  node.addEventListener("contextmenu", (e) => e.preventDefault());
  node.addEventListener("pointerdown", () => {
    start = performance.now();
    node.classList.add("holding");
    const step = (now) => {
      const p = (now - start) / ms;
      if (p >= 1) { cancel(); onDone(); return; }
      set(p);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => node.addEventListener(ev, cancel));
}

/* ---------- state updates + persistence ---------- */

function saveAndRender() {
  render();
  saveChain = saveChain
    .catch(() => {})
    .then(() => saveVault())
    .catch((err) => toast("Save failed: " + err.message));
}

function update(fn, opts = {}) {
  if (opts.undoLabel) {
    const snap = JSON.stringify(state);
    fn(state);
    if (undoT) clearTimeout(undoT);
    undoState = snap;
    undoT = setTimeout(() => { undoState = null; }, 6000);
    toast(opts.undoLabel, {
      undo: () => {
        if (!undoState) return;
        state = JSON.parse(undoState);
        undoState = null;
        clearTimeout(undoT);
        saveAndRender();
      }
    });
  } else {
    fn(state);
  }
  saveAndRender();
}

function lockNow() {
  clearTimeout(idleT);
  clearTimeout(bgT);
  sessionKey = null;
  state = null;
  undoState = null;
  ui.edit = null;
  ui.flipped = false;
  ui.screen = "lock";
  render();
}

function resetIdle() {
  if (!state || !sessionKey) return;
  clearTimeout(idleT);
  const min = state.settings.lockIdleMin || 5;
  idleT = setTimeout(lockNow, min * 60000);
}

function tick() {
  if (!state || !state.timer) return;
  const s = fmtClock(Date.now() - state.timer.startedAt);
  $$(".timer-time").forEach((n) => { n.textContent = s; });
}

/* ---------- navigation ---------- */

function go(id) {
  if (id === "add") { goAdd(ui.addTab); return; }
  ui.edit = null;
  ui.screen = id;
  render();
}

function goAdd(tab) {
  ui.edit = null;
  ui.screen = "add";
  ui.addTab = tab || ui.addTab || "expense";
  resetForm();
  render();
}

function openEdit(rec) {
  ui.edit = rec;
  ui.screen = "add";
  ui.addTab = (!rec.kind || rec.kind === "time") ? "time" : rec.kind;
  resetForm();
  render();
}

function resetForm() {
  const e = ui.edit;
  const def = usableAccount(state.settings.lastAccountId) || firstUsable();
  ui.form = {
    amount: "",
    accountId: def ? def.id : null,
    toAccountId: null,
    categoryId: (state.cat.expense[0] || {}).id || null,
    note: "",
    date: todayStr(),
    minutes: "",
    activityId: (state.cat.time[0] || {}).id || null,
    mode: state.timer ? "manual" : "timer"
  };
  if (e) {
    if (!e.kind) {
      ui.form.mode = "manual";
      ui.form.minutes = String(e.minutes);
      ui.form.activityId = e.activityId;
      ui.form.note = e.note || "";
      ui.form.date = localDay(e.startedAt);
    } else {
      ui.form.amount = (e.amount / 100).toFixed(2);
      ui.form.accountId = e.accountId;
      ui.form.toAccountId = e.toAccountId || null;
      ui.form.categoryId = e.categoryId || ui.form.categoryId;
      ui.form.note = e.note || "";
      ui.form.date = localDay(e.at);
    }
  }
}

/* ---------- shared chrome ---------- */

function TopBar(title, left, right) {
  return el("header", { class: "topbar" }, left || null, el("h1", {}, title), right || null);
}

function BackBtn() {
  return el("button", { class: "icon-btn", "aria-label": "Back", onclick: () => go("home") }, el("span", { html: I.BACK }));
}

function NavBar() {
  const mk = (id, label, icon) =>
    el("button", { class: "nav-item" + (ui.screen === id ? " active" : ""), "aria-label": label, onclick: () => go(id) },
      el("span", { class: "nav-icon", html: icon }), el("span", { class: "nav-label" }, label));
  return el("nav", { class: "navbar", "aria-label": "Main" },
    mk("home", "Home", I.HOME),
    mk("activity", "Activity", I.LIST),
    el("button", { class: "nav-item nav-add" + (ui.screen === "add" ? " active" : ""), "aria-label": "Add", onclick: () => goAdd(ui.addTab) },
      el("span", { class: "nav-plus", html: I.PLUS })),
    mk("accounts", "Accounts", I.CARD),
    mk("reports", "Reports", I.CHART));
}

function TimerBanner() {
  if (!state || !state.timer) return null;
  const t = state.timer;
  return el("button", { class: "timer-banner", onclick: () => goAdd("time") },
    el("span", { class: "dot" }),
    el("div", { class: "timer-main" },
      el("div", { class: "timer-title" }, "Recording · " + activityLabel(t.activityId)),
      el("div", { class: "timer-time" }, fmtClock(Date.now() - t.startedAt))),
    el("span", { class: "stop-btn", role: "button", onclick: (e) => { e.stopPropagation(); stopTimer(); } },
      el("span", { html: I.STOP }), "Stop"));
}

/* ---------- lock screen ---------- */

function LockScreen() {
  const setup = !vault;
  const p1 = el("input", { type: "password", placeholder: setup ? "Create a passphrase" : "Passphrase", autocomplete: "off" });
  const p2 = setup ? el("input", { type: "password", placeholder: "Repeat passphrase", autocomplete: "off" }) : null;
  const err = el("div", { class: "lock-err" });
  const btn = el("button", { class: "btn btn-primary", onclick: submit }, setup ? "Create encrypted vault" : "Unlock");
  const card = el("div", { class: "lock-card" },
    el("div", { class: "brand" }, el("span", { class: "brand-mark", html: I.LOGO }), el("span", { class: "brand-name" }, "Ledgerline")),
    el("div", { class: "lock-title" }, setup ? "Set a passphrase to encrypt your ledger" : "Enter your passphrase"),
    p1, p2, err, btn,
    setup
      ? el("div", { class: "warn" }, "If you forget this passphrase, your data cannot be recovered. There is no reset and no cloud backup. Write it down and keep it safe.")
      : null,
    setup
      ? el("div", { class: "lock-foot" }, "Everything is encrypted on this device only.")
      : el("button", { class: "link-btn danger", onclick: forgot }, "Forgot passphrase?"));

  p1.addEventListener("keydown", (e) => { if (e.key === "Enter") { if (p2) p2.focus(); else submit(); } });
  if (p2) p2.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });

  return el("div", { class: "lock" }, card);

  async function submit() {
    err.textContent = "";
    btn.disabled = true;
    try {
      if (setup) {
        if ((p1.value || "").length < 8) { err.textContent = "Use at least 8 characters."; return; }
        if (p1.value !== p2.value) { err.textContent = "Passphrases do not match."; return; }
        vaultSalt = rand(16);
        state = seedState();
        sessionKey = await deriveKey(p1.value, vaultSalt, PBKDF2_ITERATIONS);
        await saveVault();
        enterApp();
      } else {
        const res = await decryptWith(p1.value, vault);
        state = res.state;
        sessionKey = res.key;
        vaultSalt = res.salt;
        enterApp();
      }
    } catch (e) {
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
      body: "Without the passphrase the data cannot be decrypted. Erasing removes the encrypted vault from this device permanently.",
      confirmLabel: "Erase everything",
      danger: true
    });
    if (!ok) return;
    await idbDel(db);
    vault = null;
    state = null;
    sessionKey = null;
    render();
  }
}

function enterApp() {
  ui.screen = "home";
  ui.month = ymStr();
  resetForm();
  resetIdle();
  render();
}

/* ---------- home ---------- */

function greeting() {
  const h = new Date().getHours();
  const g = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  return state.settings.name ? g + ", " + state.settings.name : g;
}

function initial() {
  return (state.settings.name || "L").trim().charAt(0).toUpperCase() || "L";
}

function tCard(label, num, cls) {
  return el("div", { class: "t-card" },
    el("div", { class: "t-label" }, label),
    el("div", { class: "t-num " + (cls || "") }, num));
}

function quick(label, icon, tab, cls) {
  return el("button", { class: "quick " + cls, onclick: () => goAdd(tab) },
    el("span", { html: icon }), label);
}

function HomeScreen() {
  const today = todayStr();
  let spent = 0;
  let earned = 0;
  for (const t of state.txns) {
    if (localDay(t.at) !== today) continue;
    if (t.kind === "expense") spent += t.amount;
    else if (t.kind === "income") earned += t.amount;
  }
  let tmins = 0;
  for (const e of state.time) if (localDay(e.startedAt) === today) tmins += e.minutes;
  const recent = state.txns.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5);
  const recentList = recent.length
    ? el("div", { class: "list" }, recent.map(txnRow))
    : el("div", { class: "empty" }, "No transactions yet — tap + to add your first one.");
  return el("div", { class: "screen" },
    TopBar(greeting(), el("button", { class: "avatar", "aria-label": "Profile", onclick: () => go("profile") }, initial())),
    el("div", { class: "body" },
      TimerBanner(),
      el("div", { class: "hero" },
        el("div", { class: "hero-label" }, "Total balance"),
        el("div", { class: "hero-bal" }, fmtMoney(totalBalance(), true)),
        el("div", { class: "hero-sub" }, activeAccounts().length + " accounts · encrypted on this device")),
      el("div", { class: "today-row" },
        tCard("Spent today", fmtMoney(spent)),
        tCard("Earned today", fmtMoney(earned), "green"),
        tCard("Time today", fmtDur(tmins), "blue")),
      el("div", { class: "quick-row" },
        quick("Expense", I.OUT, "expense", "q-out"),
        quick("Income", I.IN, "income", "q-in"),
        quick("Transfer", I.SWAP, "transfer", "q-swap"),
        quick("Time", I.TIMER, "time", "q-time")),
      el("div", { class: "section-title" },
        el("span", {}, "Recent activity"),
        el("button", { class: "link-btn", onclick: () => go("activity") }, "See all")),
      recentList),
    NavBar());
}

/* ---------- add / edit ---------- */

function AddScreen() {
  if (!ui.form) resetForm();
  const tabs = [["expense", "Expense"], ["income", "Income"], ["transfer", "Transfer"], ["time", "Time"]];
  const seg = el("div", { class: "seg" }, tabs.map(([id, label]) =>
    el("button", { class: "seg-btn" + (ui.addTab === id ? " on" : ""), onclick: () => { ui.addTab = id; ui.edit = null; resetForm(); render(); } }, label)));
  const titles = { expense: "New expense", income: "New income", transfer: "New transfer", time: "Log time" };
  const children = [seg, TimerBanner()];
  if (ui.addTab === "time") children.push(timeForm());
  else children.push(moneyForm(ui.addTab));
  return el("div", { class: "screen" },
    TopBar(ui.edit ? "Edit entry" : titles[ui.addTab], BackBtn()),
    el("div", { class: "body" }, children));
}

function fieldChips(label, list, sel, onpick) {
  return el("div", { class: "field" }, el("label", {}, label),
    el("div", { class: "chips-row" },
      list.length
        ? list.map((a) => el("button", { class: "chip" + (sel === a.id ? " on" : ""), onclick: () => onpick(a.id) },
            a.name + " · " + fmtMoney(balance(a.id))))
        : [el("span", { class: "empty" }, "No available accounts — unfreeze or add one in Accounts")]));
}

function moneyForm(kind) {
  const f = ui.form;
  const avail = state.accounts.filter((a) => !a.archived && !a.frozen);
  const wrap = [];
  wrap.push(el("div", { class: "amount-wrap" },
    el("input", { class: "amount-input", inputmode: "decimal", autocomplete: "off", placeholder: "0.00",
      value: f.amount, "aria-label": "Amount", oninput: (e) => { f.amount = e.target.value; } }),
    el("span", { class: "cur" }, state.settings.currency)));
  if (kind === "transfer") {
    wrap.push(fieldChips("From", avail, f.accountId, (id) => { f.accountId = id; render(); }));
    wrap.push(fieldChips("To", avail.filter((a) => a.id !== f.accountId), f.toAccountId, (id) => { f.toAccountId = id; render(); }));
  } else {
    wrap.push(fieldChips(kind === "expense" ? "From account" : "To account", avail, f.accountId, (id) => { f.accountId = id; render(); }));
    const cats = state.cat[kind];
    wrap.push(el("div", { class: "field" }, el("label", {}, kind === "expense" ? "Category" : "Source"),
      el("div", { class: "cat-grid" }, cats.map((c) =>
        el("button", { class: "cat" + (f.categoryId === c.id ? " on" : ""), onclick: () => { f.categoryId = c.id; render(); } }, c.label)))));
  }
  wrap.push(el("div", { class: "field" }, el("label", {}, "Note (optional)"),
    el("input", { type: "text", maxlength: "200", placeholder: "What was this for?", value: f.note,
      oninput: (e) => { f.note = e.target.value; } })));
  wrap.push(el("div", { class: "field" }, el("label", {}, "Date"),
    el("input", { type: "date", value: f.date, max: todayStr(), onchange: (e) => { f.date = e.target.value; } })));
  wrap.push(el("button", { class: "btn btn-primary", onclick: () => saveMoney(kind) },
    ui.edit ? "Save changes" : "Save " + kind));
  return wrap;
}

function timeForm() {
  const f = ui.form;
  const wrap = [];
  wrap.push(el("div", { class: "seg", style: { gridTemplateColumns: "repeat(2,1fr)" } },
    el("button", { class: "seg-btn" + (f.mode === "timer" ? " on" : ""), onclick: () => { f.mode = "timer"; render(); } }, "Timer"),
    el("button", { class: "seg-btn" + (f.mode === "manual" ? " on" : ""), onclick: () => { f.mode = "manual"; render(); } }, "Manual")));
  wrap.push(el("div", { class: "field" }, el("label", {}, "Activity"),
    el("div", { class: "cat-grid" }, state.cat.time.map((c) =>
      el("button", { class: "cat" + (f.activityId === c.id ? " on" : ""), onclick: () => { f.activityId = c.id; render(); } }, c.label)))));
  if (f.mode === "timer") {
    if (state.timer) {
      wrap.push(el("div", { class: "timer-banner", style: { padding: "16px" } },
        el("span", { class: "dot" }),
        el("div", { class: "timer-main" },
          el("div", { class: "timer-title" }, activityLabel(state.timer.activityId)),
          el("div", { class: "timer-time" }, fmtClock(Date.now() - state.timer.startedAt))),
        el("button", { class: "stop-btn", onclick: stopTimer }, el("span", { html: I.STOP }), "Stop")));
      if (state.timer.note) wrap.push(el("p", { class: "sheet-body muted" }, "Note: " + state.timer.note));
    } else {
      wrap.push(el("button", { class: "btn btn-blue", onclick: startTimer }, el("span", { html: I.PLAY }), "Start timer"));
      wrap.push(el("div", { class: "field" }, el("label", {}, "Note (optional)"),
        el("input", { type: "text", maxlength: "200", placeholder: "What are you working on?", value: f.note,
          oninput: (e) => { f.note = e.target.value; } })));
      wrap.push(el("p", { class: "sheet-body muted" }, "The timer keeps counting even if the app is closed or the phone is locked. Stop it to save the entry."));
    }
  } else {
    wrap.push(el("div", { class: "field" }, el("label", {}, "Minutes"),
      el("input", { class: "amount-input", style: { fontSize: "24px" }, inputmode: "numeric", autocomplete: "off",
        placeholder: "e.g. 45", value: f.minutes, "aria-label": "Minutes", oninput: (e) => { f.minutes = e.target.value; } })));
    wrap.push(el("div", { class: "field" }, el("label", {}, "Date"),
      el("input", { type: "date", value: f.date, max: todayStr(), onchange: (e) => { f.date = e.target.value; } })));
    wrap.push(el("div", { class: "field" }, el("label", {}, "Note (optional)"),
      el("input", { type: "text", maxlength: "200", placeholder: "What was this for?", value: f.note,
        oninput: (e) => { f.note = e.target.value; } })));
    wrap.push(el("button", { class: "btn btn-primary", onclick: saveManualTime }, ui.edit ? "Save changes" : "Save time entry"));
  }
  return wrap;
}

function saveMoney(kind) {
  const f = ui.form;
  const amount = parseAmount(f.amount);
  if (!amount) { toast("Enter a valid amount first"); return; }
  const acc = usableAccount(f.accountId);
  if (!acc) { toast("Pick an available account"); return; }
  let toAccountId = null;
  if (kind === "transfer") {
    const to = usableAccount(f.toAccountId);
    if (!to) { toast("Pick a destination account"); return; }
    if (to.id === acc.id) { toast("From and To must be different accounts"); return; }
    toAccountId = to.id;
  } else if (!f.categoryId) {
    toast("Pick a category");
    return;
  }
  const editing = ui.edit;
  const rec = {
    id: editing ? editing.id : uid(),
    kind,
    amount,
    accountId: acc.id,
    toAccountId,
    categoryId: kind === "transfer" ? null : f.categoryId,
    note: (f.note || "").trim().slice(0, 200),
    at: isoAt(f.date, editing ? editing.at : null),
    createdAt: editing ? editing.createdAt : Date.now()
  };
  update((s) => {
    if (editing) {
      const i = s.txns.findIndex((x) => x.id === editing.id);
      if (i > -1) s.txns[i] = rec;
    } else {
      s.txns.push(rec);
    }
    s.settings.lastAccountId = acc.id;
  });
  toast(editing ? "Entry updated" : ({ expense: "Expense saved", income: "Income saved", transfer: "Transfer saved" })[kind]);
  ui.edit = null;
  resetForm();
  render();
}

function saveManualTime() {
  const f = ui.form;
  const minutes = Math.round(Number(f.minutes));
  if (!isFinite(minutes) || minutes < 1 || minutes > 1440) { toast("Enter a duration in minutes (1-1440)"); return; }
  if (!f.activityId) { toast("Pick an activity"); return; }
  const editing = ui.edit;
  const startedAt = editing && localDay(editing.startedAt) === f.date
    ? editing.startedAt
    : new Date(f.date + "T12:00:00").toISOString();
  const endedAt = new Date(new Date(startedAt).getTime() + minutes * 60000).toISOString();
  const rec = {
    id: editing ? editing.id : uid(),
    activityId: f.activityId,
    note: (f.note || "").trim().slice(0, 200),
    startedAt,
    endedAt,
    minutes
  };
  update((s) => {
    if (editing) {
      const i = s.time.findIndex((x) => x.id === editing.id);
      if (i > -1) s.time[i] = rec;
    } else {
      s.time.push(rec);
    }
  });
  toast(editing ? "Time entry updated" : "Time saved - " + fmtDur(minutes));
  ui.edit = null;
  resetForm();
  render();
}

function startTimer() {
  const f = ui.form;
  if (!f.activityId) { toast("Pick an activity first"); return; }
  update((s) => {
    s.timer = { startedAt: Date.now(), activityId: f.activityId, note: (f.note || "").trim().slice(0, 200) };
  });
  toast("Timer started");
}

function stopTimer() {
  const t = state && state.timer;
  if (!t) return;
  const ended = Date.now();
  const minutes = Math.max(1, Math.round((ended - t.startedAt) / 60000));
  const startedAt = new Date(t.startedAt).toISOString();
  const endedAt = new Date(ended).toISOString();
  update((s) => {
    s.time.push({ id: uid(), activityId: t.activityId, note: t.note || "", startedAt, endedAt, minutes });
    s.timer = null;
  }, { undoLabel: "Time saved - " + fmtDur(minutes) });
  if (ui.screen === "add" && ui.addTab === "time" && ui.form) ui.form.mode = "manual";
  render();
}

/* ---------- activity ---------- */

function txnRow(t) {
  const icon = t.kind === "expense" ? I.OUT : t.kind === "income" ? I.IN : I.SWAP;
  const title = t.kind === "transfer" ? "Transfer" : catLabel(t.categoryId);
  const sub = t.note || (t.kind === "transfer"
    ? accName(t.accountId) + " → " + accName(t.toAccountId)
    : accName(t.accountId));
  const sign = t.kind === "income" ? "+" : t.kind === "expense" ? "-" : "";
  return el("button", { class: "row", onclick: () => itemSheet(t) },
    el("span", { class: "row-icon " + t.kind, html: icon }),
    el("div", { class: "row-main" },
      el("div", { class: "row-title" }, title),
      sub ? el("div", { class: "row-sub" }, sub) : null),
    el("span", { class: "amt " + t.kind }, sign + fmtMoney(t.amount)));
}

function timeRow(e) {
  const sub = e.note || hm(e.startedAt) + " - " + hm(e.endedAt);
  return el("button", { class: "row", onclick: () => timeSheet(e) },
    el("span", { class: "row-icon time", html: I.TIMER }),
    el("div", { class: "row-main" },
      el("div", { class: "row-title" }, activityLabel(e.activityId)),
      el("div", { class: "row-sub" }, sub)),
    el("span", { class: "amt time" }, fmtDur(e.minutes)));
}

function buildGroups(filter) {
  const items = [];
  if (filter === "time" || filter === "all") {
    state.time.forEach((e) => items.push({ key: e.startedAt, day: localDay(e.startedAt), e }));
  }
  if (filter !== "time") {
    state.txns.filter((t) => filter === "all" || t.kind === filter)
      .forEach((t) => items.push({ key: t.at, day: localDay(t.at), t }));
  }
  items.sort((a, b) => b.key.localeCompare(a.key));
  const groups = [];
  let cur = null;
  for (const it of items) {
    if (!cur || cur.day !== it.day) { cur = { day: it.day, items: [] }; groups.push(cur); }
    cur.items.push(it);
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
    return el("section", { class: "group" },
      el("div", { class: "day-head" },
        el("span", {}, dayLabel(g.day)),
        bits.length ? el("span", {}, bits.join("  ·  ")) : null),
      el("div", { class: "list" }, g.items.map((it) => (it.t ? txnRow(it.t) : timeRow(it.e)))));
  });
}

function ActivityScreen() {
  const filters = [["all", "All"], ["expense", "Expense"], ["income", "Income"], ["transfer", "Transfer"], ["time", "Time"]];
  const chips = el("div", { class: "chips-row" }, filters.map(([id, label]) =>
    el("button", { class: "chip" + (ui.filters.activity === id ? " on" : ""), onclick: () => { ui.filters.activity = id; render(); } }, label)));
  const groups = buildGroups(ui.filters.activity);
  return el("div", { class: "screen" },
    TopBar("Activity"),
    el("div", { class: "body" },
      TimerBanner(),
      chips,
      groups.length ? groups : el("div", { class: "empty" }, "Nothing here yet.")),
    NavBar());
}

function itemSheet(t) {
  const rows = [
    ["Type", kindLabel(t.kind)],
    ["Category", t.kind === "transfer" ? "-" : catLabel(t.categoryId)],
    ["Account", accName(t.accountId)]
  ];
  if (t.kind === "transfer") rows.push(["To", accName(t.toAccountId)]);
  rows.push(["Date", fullDate(t.at)]);
  if (t.note) rows.push(["Note", t.note]);
  const close = openSheet([
    el("div", { class: "grab" }),
    el("h3", { class: "sheet-title" }, kindLabel(t.kind)),
    el("div", { class: "sheet-rows" }, rows.map(([k, v]) => el("div", { class: "sheet-row" }, el("span", {}, k), el("b", {}, v)))),
    el("div", { class: "sheet-actions" },
      el("button", { class: "btn btn-ghost", onclick: () => { close(); openEdit(t); } }, el("span", { html: I.EDIT }), "Edit"),
      el("button", { class: "btn btn-danger", onclick: async () => {
        close();
        const ok = await confirmSheet({
          title: "Delete this entry?",
          body: "It will be removed from your ledger. You get 6 seconds to undo.",
          confirmLabel: "Delete",
          danger: true
        });
        if (ok) update((s) => { s.txns = s.txns.filter((x) => x.id !== t.id); }, { undoLabel: "Entry deleted" });
      } }, el("span", { html: I.TRASH }), "Delete"))
  ]);
}

function timeSheet(e) {
  const rows = [
    ["Activity", activityLabel(e.activityId)],
    ["Date", fullDate(e.startedAt)],
    ["Duration", fmtDur(e.minutes)]
  ];
  if (e.note) rows.push(["Note", e.note]);
  const close = openSheet([
    el("div", { class: "grab" }),
    el("h3", { class: "sheet-title" }, "Time entry"),
    el("div", { class: "sheet-rows" }, rows.map(([k, v]) => el("div", { class: "sheet-row" }, el("span", {}, k), el("b", {}, v)))),
    el("div", { class: "sheet-actions" },
      el("button", { class: "btn btn-ghost", onclick: () => { close(); openEdit(e); } }, el("span", { html: I.EDIT }), "Edit"),
      el("button", { class: "btn btn-danger", onclick: async () => {
        close();
        const ok = await confirmSheet({
          title: "Delete this time entry?",
          body: "It will be removed from your ledger. You get 6 seconds to undo.",
          confirmLabel: "Delete",
          danger: true
        });
        if (ok) update((s) => { s.time = s.time.filter((x) => x.id !== e.id); }, { undoLabel: "Entry deleted" });
      } }, el("span", { html: I.TRASH }), "Delete"))
  ]);
}

/* ---------- accounts ---------- */

function typeLabel(t) {
  const found = ACCOUNT_TYPES.find(([v]) => v === t);
  return found ? found[1] : t;
}

function bcRow(k, v) {
  return el("div", { class: "bc-row" }, el("span", {}, k), el("b", {}, v));
}

function bcard(a, i, d) {
  const bal = balance(a.id);
  const txCount = state.txns.filter((t) => t.accountId === a.id || t.toAccountId === a.id).length;
  const front = el("div", { class: "face front " + a.type },
    el("div", { class: "bc-top" },
      el("span", { class: "bc-chip" }, typeLabel(a.type)),
      a.frozen ? el("span", { class: "frozen-badge" }, "Frozen") : null),
    el("div", { class: "bc-name" }, a.name),
    el("div", { class: "bc-bal" }, fmtMoney(bal)),
    el("div", { class: "bc-sub" }, "Opening " + fmtMoney(a.opening || 0) + " · " + txCount + " transactions"),
    el("div", { class: "bc-foot" }, d === 0 ? "Tap to flip" : "Tap to bring forward"));
  const back = el("div", { class: "face back" },
    el("div", { class: "bc-top" },
      el("span", { class: "bc-chip" }, typeLabel(a.type)),
      el("span", { class: "bc-chip" }, "Details")),
    el("div", { class: "bc-rows" },
      bcRow("Balance", fmtMoney(bal)),
      bcRow("Opening balance", fmtMoney(a.opening || 0)),
      bcRow("Transactions", String(txCount)),
      bcRow("Created", shortDate(a.createdAt)),
      bcRow("Status", a.frozen ? "Frozen" : "Active")),
    el("div", { class: "bc-actions" },
      el("button", { class: "btn btn-ghost", onclick: (e) => { e.stopPropagation(); toggleFreeze(a.id); } }, a.frozen ? "Unfreeze" : "Freeze"),
      el("button", { class: "btn btn-ghost", onclick: (e) => { e.stopPropagation(); accountFormSheet(a); } }, "Edit"),
      el("button", { class: "btn btn-ghost", onclick: (e) => { e.stopPropagation(); archiveAccount(a.id); } }, "Archive")));
  return el("div", { class: "bcard p" + d + (d === 0 && ui.flipped ? " flipped" : ""), dataset: { idx: String(i) } }, front, back);
}

function AccountsScreen() {
  const active = activeAccounts();
  const archived = state.accounts.filter((a) => a.archived);
  if (ui.accountIndex >= active.length) ui.accountIndex = Math.max(0, active.length - 1);
  const stack = el("div", { class: "stack" });
  active.forEach((a, i) => {
    const d = i - ui.accountIndex;
    if (d < 0 || d > 3) return;
    stack.append(bcard(a, i, d));
  });
  if (!active.length) stack.append(el("div", { class: "empty" }, "No accounts yet. Add one below."));

  let sx = null;
  let movedFar = false;
  stack.addEventListener("pointerdown", (e) => { sx = e.clientX; movedFar = false; });
  stack.addEventListener("pointerup", (e) => {
    if (sx === null) return;
    const dx = e.clientX - sx;
    sx = null;
    if (Math.abs(dx) > 12) movedFar = true;
    if (dx <= -40) nextCard();
    else if (dx >= 40) prevCard();
  });
  stack.addEventListener("click", (e) => {
    if (movedFar) return;
    const cardNode = e.target.closest(".bcard");
    if (!cardNode) return;
    const idx = Number(cardNode.dataset.idx);
    if (idx === ui.accountIndex) { ui.flipped = !ui.flipped; render(); }
    else { ui.accountIndex = idx; ui.flipped = false; render(); }
  });

  const prevCard = () => { if (ui.accountIndex > 0) { ui.accountIndex--; ui.flipped = false; render(); } };
  const nextCard = () => { if (ui.accountIndex < active.length - 1) { ui.accountIndex++; ui.flipped = false; render(); } };

  const archivedSection = archived.length
    ? [
        el("div", { class: "section-title" }, el("span", {}, "Archived")),
        el("div", { class: "list" }, archived.map((a) =>
          el("div", { class: "row" },
            el("span", { class: "row-icon letter" }, (a.name || "?").charAt(0).toUpperCase()),
            el("div", { class: "row-main" },
              el("div", { class: "row-title" }, a.name),
              el("div", { class: "row-sub" }, "Balance " + fmtMoney(balance(a.id)))),
            el("button", { class: "link-btn", onclick: () => restoreAccount(a.id) }, "Restore"))))
      ]
    : null;

  return el("div", { class: "screen" },
    TopBar("Accounts"),
    el("div", { class: "body" },
      TimerBanner(),
      stack,
      el("div", { class: "stack-ctrl" },
        el("button", { class: "icon-btn", "aria-label": "Previous card", onclick: prevCard }, el("span", { html: I.CHEVL })),
        el("button", { class: "btn btn-ghost btn-small", onclick: () => { ui.flipped = !ui.flipped; render(); } }, el("span", { html: I.FLIP }), "Flip"),
        el("button", { class: "icon-btn", "aria-label": "Next card", onclick: nextCard }, el("span", { html: I.CHEVR }))),
      el("button", { class: "btn btn-primary", onclick: () => accountFormSheet(null) }, el("span", { html: I.PLUS }), "Add account"),
      archivedSection),
    NavBar());
}

function toggleFreeze(id) {
  update((s) => {
    const a = s.accounts.find((x) => x.id === id);
    if (a) a.frozen = !a.frozen;
  });
  const a = accountById(id);
  toast(a && a.frozen ? "Account frozen" : "Account unfrozen");
}

function archiveAccount(id) {
  update((s) => {
    const a = s.accounts.find((x) => x.id === id);
    if (a) a.archived = true;
  });
  toast("Account archived");
}

function restoreAccount(id) {
  update((s) => {
    const a = s.accounts.find((x) => x.id === id);
    if (a) a.archived = false;
  });
  toast("Account restored");
}

function accountFormSheet(a) {
  const editing = !!a;
  const name = el("input", { type: "text", maxlength: "24", placeholder: "Account name", value: a ? a.name : "" });
  const type = el("select", {}, ACCOUNT_TYPES.map(([v, l]) =>
    el("option", { value: v, selected: a ? a.type === v : v === "cash" }, l)));
  const open = el("input", { type: "text", inputmode: "decimal", placeholder: "0.00", value: a ? (a.opening / 100).toFixed(2) : "" });
  const err = el("div", { class: "lock-err" });
  const fieldEl = (label, node) => el("div", { class: "field" }, el("label", {}, label), node);
  const close = openSheet([
    el("div", { class: "grab" }),
    el("h3", { class: "sheet-title" }, editing ? "Edit account" : "New account"),
    el("div", { class: "sheet-form" }, fieldEl("Name", name), fieldEl("Type", type), fieldEl("Opening balance", open)),
    err,
    el("div", { class: "sheet-actions" },
      el("button", { class: "btn btn-primary", onclick: save }, editing ? "Save changes" : "Create account"),
      el("button", { class: "btn btn-ghost", onclick: close }, "Cancel"))
  ]);

  async function save() {
    err.textContent = "";
    const n = name.value.trim();
    if (!n) { err.textContent = "Give the account a name."; return; }
    const op = parseOpening(open.value);
    if (op === null) { err.textContent = "Opening balance looks wrong."; return; }
    if (editing) {
      update((s) => {
        const x = s.accounts.find((y) => y.id === a.id);
        if (x) { x.name = n; x.type = type.value; x.opening = op; }
      });
      toast("Account updated");
    } else {
      update((s) => {
        s.accounts.push({ id: uid(), name: n, type: type.value, opening: op, frozen: false, archived: false, createdAt: Date.now() });
      });
      toast("Account created");
    }
    close();
  }
}

/* ---------- reports ---------- */

function reportData(ym) {
  const money = state.txns.filter((t) => localDay(t.at).slice(0, 7) === ym);
  const timeE = state.time.filter((e) => localDay(e.startedAt).slice(0, 7) === ym);
  const inc = money.filter((t) => t.kind === "income").reduce((a, t) => a + t.amount, 0);
  const exp = money.filter((t) => t.kind === "expense").reduce((a, t) => a + t.amount, 0);
  const mins = timeE.reduce((a, e) => a + e.minutes, 0);
  return {
    money, timeE, inc, exp, mins,
    expB: breakdown(money.filter((t) => t.kind === "expense"), (t) => catLabel(t.categoryId), (t) => t.amount),
    incB: breakdown(money.filter((t) => t.kind === "income"), (t) => catLabel(t.categoryId), (t) => t.amount),
    timB: breakdown(timeE, (e) => activityLabel(e.activityId), (e) => e.minutes)
  };
}

function breakdown(list, keyFn, valFn) {
  const m = new Map();
  for (const it of list) {
    const k = keyFn(it) || "Other";
    m.set(k, (m.get(k) || 0) + valFn(it));
  }
  return Array.from(m, ([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

function repCard(label, val, cls) {
  return el("div", { class: "rep-card" },
    el("div", { class: "t-label" }, label),
    el("div", { class: "t-num " + (cls || "") }, val));
}

function barSection(title, items, color, fmtVal) {
  if (!items.length) return null;
  const max = items[0].value;
  return el("section", { class: "bar-sec" },
    el("div", { class: "section-title" }, el("span", {}, title)),
    items.map((it) => el("div", { class: "bar-row" },
      el("div", { class: "bar-top" }, el("span", {}, it.label), el("span", { class: "bar-val" }, fmtVal(it.value))),
      el("div", { class: "bar-track" },
        el("div", { class: "bar-fill " + color, style: { width: (max ? Math.max(4, (it.value / max) * 100) : 4) + "%" } })))));
}

function ReportsScreen() {
  const r = reportData(ui.month);
  const net = r.inc - r.exp;
  const monthIn = el("input", { type: "month", value: ui.month, max: ymStr(),
    onchange: (e) => { ui.month = e.target.value || ui.month; render(); } });
  return el("div", { class: "screen" },
    TopBar("Reports"),
    el("div", { class: "body" },
      TimerBanner(),
      el("div", { class: "field" }, el("label", {}, "Month"), monthIn),
      el("div", { class: "rep-grid" },
        repCard("Income", fmtMoney(r.inc, true), "green"),
        repCard("Expenses", fmtMoney(r.exp, true), "red"),
        repCard("Net", (net < 0 ? "-" : "") + fmtMoney(Math.abs(net), true), net > 0 ? "green" : net < 0 ? "red" : ""),
        repCard("Time invested", fmtDur(r.mins), "blue")),
      (!r.money.length && !r.timeE.length) ? el("div", { class: "empty" }, "No records this month yet.") : null,
      barSection("Expenses by category", r.expB.slice(0, 8), "", (v) => fmtMoney(v)),
      barSection("Income by category", r.incB.slice(0, 8), "blue", (v) => fmtMoney(v)),
      barSection("Time by activity", r.timB.slice(0, 8), "amber", (v) => fmtDur(v)),
      el("div", { class: "exp-actions" },
        el("button", { class: "btn btn-ghost", onclick: exportReportCSV }, el("span", { html: I.DOC }), "Export CSV"),
        el("button", { class: "btn btn-ghost", onclick: exportReportPDF }, el("span", { html: I.DOC }), "Export PDF"))),
    NavBar());
}

/* ---------- profile ---------- */

function pRow(icon, label, control, hint) {
  return el("div", { class: "p-row" },
    el("span", { class: "p-icon", html: icon }),
    el("div", { class: "p-main" },
      el("div", { class: "p-label" }, label),
      hint ? el("div", { class: "p-hint" }, hint) : null),
    control || null);
}

function pAction(icon, label, hint, onclick, danger) {
  return el("button", { class: "p-row", onclick },
    el("span", { class: "p-icon" + (danger ? " danger" : ""), html: icon }),
    el("div", { class: "p-main" },
      el("div", { class: "p-label" }, label),
      hint ? el("div", { class: "p-hint" }, hint) : null),
    el("span", { class: "p-chev", html: I.CHEVR }));
}

function changePassSheet() {
  const c = el("input", { type: "password", placeholder: "Current passphrase", autocomplete: "off" });
  const n1 = el("input", { type: "password", placeholder: "New passphrase (min 8 characters)", autocomplete: "new-password" });
  const n2 = el("input", { type: "password", placeholder: "Repeat new passphrase", autocomplete: "new-password" });
  const err = el("div", { class: "lock-err" });
  const fieldEl = (node) => el("div", { class: "field" }, node);
  const close = openSheet([
    el("div", { class: "grab" }),
    el("h3", { class: "sheet-title" }, "Change passphrase"),
    el("div", { class: "sheet-form" }, fieldEl(c), fieldEl(n1), fieldEl(n2)),
    err,
    el("div", { class: "sheet-actions" },
      el("button", { class: "btn btn-primary", onclick: apply }, "Change passphrase"),
      el("button", { class: "btn btn-ghost", onclick: close }, "Cancel"))
  ]);

  async function apply() {
    err.textContent = "";
    if (!(await verifyPass(c.value, vault))) { err.textContent = "Current passphrase is wrong."; return; }
    if ((n1.value || "").length < 8) { err.textContent = "New passphrase needs at least 8 characters."; return; }
    if (n1.value !== n2.value) { err.textContent = "New passphrases do not match."; return; }
    vaultSalt = rand(16);
    sessionKey = await deriveKey(n1.value, vaultSalt, PBKDF2_ITERATIONS);
    await saveVault();
    toast("Passphrase changed");
    close();
  }
}

function deleteAll() {
  const snap = JSON.stringify(state);
  state = seedState();
  saveAndRender();
  if (undoT) clearTimeout(undoT);
  undoState = snap;
  undoT = setTimeout(() => { undoState = null; }, 6000);
  toast("All data deleted", {
    undo: () => {
      if (!undoState) return;
      state = JSON.parse(undoState);
      undoState = null;
      clearTimeout(undoT);
      saveAndRender();
    }
  });
}

function ProfileScreen() {
  const s = state.settings;
  const nameIn = el("input", { type: "text", maxlength: "24", placeholder: "Your name", value: s.name,
    onchange: (e) => { update((st) => { st.settings.name = e.target.value.trim().slice(0, 24); }); } });
  const curSel = el("select", {}, CURRENCIES.map(([code, nm]) =>
    el("option", { value: code, selected: code === s.currency }, code + " - " + nm)));
  curSel.addEventListener("change", () => { update((st) => { st.settings.currency = curSel.value; }); });
  const lockSel = el("select", {}, [[1, "1 minute"], [5, "5 minutes"], [15, "15 minutes"], [60, "1 hour"]].map(([v, l]) =>
    el("option", { value: String(v), selected: v === s.lockIdleMin }, l)));
  lockSel.addEventListener("change", () => {
    update((st) => { st.settings.lockIdleMin = Number(lockSel.value); });
    resetIdle();
  });

  const fileIn = el("input", { type: "file", accept: ".json,application/json", style: { display: "none" },
    onchange: (e) => onImport(e) });
  const delBtn = el("button", { class: "p-row hold-btn" },
    el("span", { class: "p-icon danger", html: I.TRASH }),
    el("div", { class: "p-main" },
      el("div", { class: "p-label" }, "Delete all data"),
      el("div", { class: "p-hint" }, "Press and hold for 2 seconds")),
    el("span", { class: "p-chev", html: I.CHEVR }));
  holdToConfirm(delBtn, 2000, async () => {
    const ok = await confirmSheet({
      title: "Delete all data?",
      body: "Every transaction, time entry and account will be erased from this device. Undo stays available for 6 seconds.",
      confirmLabel: "Delete all",
      danger: true
    });
    if (ok) deleteAll();
  });

  return el("div", { class: "screen" },
    TopBar("Profile", BackBtn()),
    el("div", { class: "body" },
      fileIn,
      el("div", { class: "p-card" },
        pRow(I.USER, "Display name", nameIn),
        pRow(I.CARD, "Currency", curSel)),
      el("div", { class: "p-card" },
        pRow(I.LOCK, "Auto-lock after", lockSel),
        pAction(I.SHIELD, "Change passphrase", "Requires the current passphrase", () => changePassSheet()),
        pAction(I.LOCK, "Lock now", null, () => lockNow(), true)),
      el("div", { class: "p-card" },
        pAction(I.DOWN, "Export encrypted backup", "Encrypted .json you can re-import on any device", () => exportBackup()),
        pAction(I.UP, "Import backup", "Replaces the vault on this device", () => fileIn.click()),
        pAction(I.DOC, "Export CSV (all data)", "Transactions and time, spreadsheet-friendly", () => exportAllCSV())),
      delBtn,
      el("div", { class: "about" },
        el("b", {}, "Ledgerline 1.0.0"),
        el("p", {}, "Offline and single-user. Data is encrypted with AES-GCM-256 (PBKDF2, 600,000 rounds) and stored only in this browser's IndexedDB. No servers, no accounts, no analytics. If you forget the passphrase, the data cannot be recovered."))),
    NavBar());
}

/* ---------- exports: download / csv / backup ---------- */

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: name });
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
    localDay(t.at),
    hm(t.at),
    kindLabel(t.kind),
    t.kind === "transfer" ? "" : catLabel(t.categoryId),
    accName(t.accountId),
    t.toAccountId ? accName(t.toAccountId) : "",
    t.note || "",
    (t.amount / 100).toFixed(2),
    state.settings.currency
  ]);
}

function exportBackup() {
  if (!vault) { toast("Nothing to export yet"); return; }
  const data = { app: "ledgerline", v: 1, exportedAt: new Date().toISOString(), vault };
  download("ledgerline-backup-" + stamp() + ".json",
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  toast("Encrypted backup exported");
}

async function onImport(e) {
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
    if (!data || data.app !== "ledgerline" || !data.vault || !data.vault.ct) throw new Error("bad file");
    await idbPut(db, data.vault);
    location.reload();
  } catch {
    toast("Not a valid Ledgerline backup");
  }
}

function exportAllCSV() {
  const rows = [CSV_HEAD];
  const money = state.txns.slice().sort((a, b) => a.at.localeCompare(b.at));
  rows.push(...moneyCsvRows(money));
  const timeE = state.time.slice().sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  for (const e of timeE) {
    rows.push([localDay(e.startedAt), hm(e.startedAt), "Time", activityLabel(e.activityId), "", "", e.note || "", String(e.minutes), "minutes"]);
  }
  download("ledgerline-all-" + stamp() + ".csv", new Blob([csvFile(rows)], { type: "text/csv" }));
  toast("CSV exported");
}

function exportReportCSV() {
  const ym = ui.month;
  const r = reportData(ym);
  const rows = [CSV_HEAD];
  rows.push(...moneyCsvRows(r.money.slice().sort((a, b) => a.at.localeCompare(b.at))));
  download("ledgerline-" + ym + ".csv", new Blob([csvFile(rows)], { type: "text/csv" }));
  toast("CSV exported");
}

/* ---------- exports: on-device PDF (no libraries) ---------- */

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
  download("ledgerline-" + ym + ".pdf", makePDF(doc));
  toast("PDF exported");
}

function makePDF(doc) {
  const W = 595.28, H = 841.89, M = 48;
  const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const lat = (s) => String(s).replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
  const col = (c) => c.map((x) => x.toFixed(3)).join(" ");
  const width = (s, size) => {
    let w = 0;
    for (const ch of s) {
      w += /[iIl1jft.,;:'!\[\]()| ]/.test(ch) ? size * 0.28 : /[mwMW@]/.test(ch) ? size * 0.85 : size * 0.53;
    }
    return w;
  };
  let pages = [];
  let cur = [];
  let y = 0;
  const newPage = () => { if (cur.length) pages.push(cur); cur = []; y = H - M; };
  const need = (h) => { if (y - h < M + 56) newPage(); };

  function pair(l, v, o = {}) {
    const size = o.size || 10.5;
    const gap = o.gap || 15;
    need(gap);
    const c = o.color || [0.12, 0.13, 0.17];
    const f = o.bold ? "F2" : "F1";
    cur.push(`BT /${f} ${size} Tf ${col(c)} rg 1 0 0 1 ${M} ${y.toFixed(2)} Tm (${esc(lat(l))}) Tj ET`);
    const w = width(lat(v), size);
    cur.push(`BT /${f} ${size} Tf ${col(o.vcolor || c)} rg 1 0 0 1 ${(W - M - w).toFixed(2)} ${y.toFixed(2)} Tm (${esc(lat(v))}) Tj ET`);
    y -= gap;
  }

  function heading(t) {
    need(26);
    cur.push(`BT /F2 12.5 Tf ${col([0.05, 0.42, 0.3])} rg 1 0 0 1 ${M} ${y.toFixed(2)} Tm (${esc(lat(t))}) Tj ET`);
    cur.push(`0.85 0.87 0.9 RG 0.7 w ${M} ${(y - 6).toFixed(2)} m ${W - M} ${(y - 6).toFixed(2)} l S`);
    y -= 22;
  }

  y = H - M;
  cur.push(`0.05 0.06 0.09 rg 0 ${(H - 64).toFixed(2)} ${W.toFixed(2)} 64 re f`);
  cur.push(`BT /F2 17 Tf 1 1 1 rg 1 0 0 1 ${M} ${(H - 36).toFixed(2)} Tm (${esc(lat(doc.title))}) Tj ET`);
  cur.push(`BT /F1 9.5 Tf ${col([0.62, 0.68, 0.78])} rg 1 0 0 1 ${M} ${(H - 53).toFixed(2)} Tm (${esc(lat(doc.subtitle || ""))}) Tj ET`);
  y = H - 64 - 26;

  for (const b of doc.blocks) {
    heading(b.heading);
    for (const row of b.rows) pair(row[0], row[1], { bold: !!row[2] });
    y -= 6;
  }
  newPage();

  const n = pages.length;
  const streams = pages.map((lines, i) => {
    const foot = `BT /F1 8 Tf ${col([0.55, 0.58, 0.65])} rg 1 0 0 1 ${M} ${(M - 20).toFixed(2)} Tm (${esc("Ledgerline - generated on device - no data left this device")}) Tj ET` +
      `BT /F1 8 Tf ${col([0.55, 0.58, 0.65])} rg 1 0 0 1 ${(W - M - width("Page " + (i + 1) + " of " + n, 8)).toFixed(2)} ${(M - 20).toFixed(2)} Tm (${esc("Page " + (i + 1) + " of " + n)}) Tj ET`;
    return lines.join("\n") + "\n" + foot;
  });

  let pdf = "%PDF-1.4\n";
  const off = [];
  const put = (num, body) => { off[num] = pdf.length; pdf += `${num} 0 obj\n${body}\nendobj\n`; };
  put(1, "<< /Type /Catalog /Pages 2 0 R >>");
  put(2, `<< /Type /Pages /Kids [${streams.map((_, i) => `${5 + i * 2} 0 R`).join(" ")}] /Count ${n} >>`);
  put(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  put(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  streams.forEach((s, i) => {
    put(5 + i * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`);
    put(6 + i * 2, `<< /Length ${s.length} >>\nstream\n${s}\nendstream`);
  });
  const xrefPos = pdf.length;
  const count = 4 + n * 2 + 1;
  pdf += `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let i = 1; i < count; i++) pdf += String(off[i]).padStart(10, "0") + " 00000 n \n";
  pdf += `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  const u = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) u[i] = pdf.charCodeAt(i) & 255;
  return new Blob([u], { type: "application/pdf" });
}

/* ---------- render + boot ---------- */

function render() {
  const root = $("#app");
  if (!state) {
    root.replaceChildren(LockScreen());
    return;
  }
  const screens = {
    home: HomeScreen,
    add: AddScreen,
    activity: ActivityScreen,
    accounts: AccountsScreen,
    reports: ReportsScreen,
    profile: ProfileScreen
  };
  const fn = screens[ui.screen] || HomeScreen;
  root.replaceChildren(fn());
  window.scrollTo(0, 0);
}

function fatal(msg) {
  document.body.replaceChildren(el("div", { class: "lock" },
    el("div", { class: "lock-card" },
      el("div", { class: "brand" }, el("span", { class: "brand-mark", html: I.LOGO }), el("span", { class: "brand-name" }, "Ledgerline")),
      el("div", { class: "lock-title" }, msg),
      el("button", { class: "btn btn-ghost", onclick: () => location.reload() }, "Reload"))));
}

async function boot() {
  try {
    db = await idbOpen();
    vault = await idbGet(db);
  } catch (err) {
    fatal("Could not open encrypted storage: " + (err && err.message ? err.message : err));
    return;
  }
  setInterval(tick, 1000);
  render();
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

["pointerdown", "keydown", "touchstart", "wheel"].forEach((ev) =>
  document.addEventListener(ev, resetIdle, { capture: true, passive: true }));

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearTimeout(bgT);
    bgT = setTimeout(lockNow, 60000);
  } else {
    clearTimeout(bgT);
    resetIdle();
  }
});

boot();