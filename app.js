const NAV_ITEMS = [
  { id: "home", label: "Home", icon: "⌂" },
  { id: "history", label: "History", icon: "↺" },
  { id: "fund", label: "Fund", icon: "＋" },
  { id: "rewards", label: "Rewards", icon: "✧" },
  { id: "profile", label: "Profile", icon: "◉" },
];

const config = window.AURUM_CONFIG || {};
const root = document.querySelector("#main-content");
const authScreen = document.querySelector("#auth-screen");
const appShell = document.querySelector("#app-shell");
const modalLayer = document.querySelector("#modal-layer");
const state = {
  page: "home",
  user: null,
  isAdmin: false,
  profile: null,
  wallet: null,
  transactions: [],
  users: [],
  wallets: [],
  allTransactions: [],
  audit: [],
  announcements: [],
  settings: null,
  currency: "USD",
  balanceVisible: true,
  loading: false,
  authMessage: "",
};
let authMode = "login";
let historyFilter = "all";
let refreshInFlight = null;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function configIsReady() {
  return typeof config.supabaseUrl === "string"
    && (/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(config.supabaseUrl)
      || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(config.supabaseUrl))
    && typeof config.anonKey === "string"
    && config.anonKey.length > 20;
}

function readSession() {
  try {
    return JSON.parse(sessionStorage.getItem("aurum-session") || "null");
  } catch (error) {
    console.error("Could not read the authentication session.", error);
    sessionStorage.removeItem("aurum-session");
    return null;
  }
}

function saveSession(session) {
  if (!session?.access_token || !session?.refresh_token) {
    sessionStorage.removeItem("aurum-session");
    return;
  }
  session.expires_at ||= Math.floor(Date.now() / 1000) + Number(session.expires_in || 3600);
  sessionStorage.setItem("aurum-session", JSON.stringify(session));
}

function clearSession() {
  sessionStorage.removeItem("aurum-session");
  state.user = null;
  state.isAdmin = false;
  state.profile = null;
  state.wallet = null;
}

function apiError(data, status) {
  const message = data?.msg || data?.message || data?.error_description || data?.error || `Request failed (${status})`;
  return new Error(message);
}

function refreshSession() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const session = readSession();
    if (!session?.refresh_token) return null;
    const response = await fetch(`${config.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { apikey: config.anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      clearSession();
      throw apiError(data, response.status);
    }
    saveSession(data);
    return data;
  })();
  return refreshInFlight.finally(() => { refreshInFlight = null; });
}

async function apiFetch(path, options = {}, retry = true) {
  if (!configIsReady()) throw new Error("Connect a Supabase project in config.js before using Aurum.");
  const publicAuthRequest = path.startsWith("/auth/v1/signup")
    || path.startsWith("/auth/v1/recover")
    || path.startsWith("/auth/v1/token?grant_type=password");
  let session = publicAuthRequest ? null : readSession();
  if (session?.refresh_token && session.expires_at < Math.floor(Date.now() / 1000) + 60) {
    session = await refreshSession();
  }
  const headers = new Headers(options.headers || {});
  headers.set("apikey", config.anonKey);
  if (session?.access_token) headers.set("Authorization", `Bearer ${session.access_token}`);
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(`${config.supabaseUrl}${path}`, { ...options, headers });
  if (response.status === 401 && retry && session?.refresh_token) {
    await refreshSession();
    return apiFetch(path, options, false);
  }
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw apiError(data, response.status);
  return data;
}

function authFetch(path, options = {}) {
  return apiFetch(`/auth/v1${path}`, options);
}

function restFetch(path, options = {}) {
  return apiFetch(`/rest/v1/${path}`, options);
}

function rpc(name, parameters = {}) {
  return restFetch(`rpc/${name}`, { method: "POST", body: JSON.stringify(parameters) });
}

function sessionHeaders() {
  const session = readSession();
  if (!session?.access_token) throw new Error("Please sign in again.");
  return { Authorization: `Bearer ${session.access_token}`, apikey: config.anonKey };
}

function money(value, currency = state.wallet?.currency || "USD") {
  const amount = Number(value) || 0;
  if (currency === "BTC") return `${amount.toFixed(8)} BTC`;
  return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 2 }).format(amount);
}

function localDate(date) {
  return new Date(date).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function toast(message, kind = "info") {
  const region = document.querySelector("#toast-region");
  const element = document.createElement("div");
  element.className = `toast toast-${kind}`;
  element.setAttribute("role", "status");
  element.textContent = message;
  region.append(element);
  window.setTimeout(() => element.remove(), 4500);
}

function showAuth(mode = "login", message = "") {
  authMode = mode;
  state.authMessage = message;
  appShell.hidden = true;
  authScreen.hidden = false;
  document.body.classList.add("auth-mode");
  const titles = {
    login: ["Welcome back", "Sign in to your secure Aurum account."],
    register: ["Create your account", "Start with an account secured by Supabase authentication."],
    recovery: ["Reset your password", "We’ll send a password reset link to your email."],
    updatePassword: ["Choose a new password", "Use at least 8 characters for your new password."],
  };
  const [title, subtitle] = titles[mode] || titles.login;
  const fields = mode === "register"
    ? `<label class="auth-field">Full name<input name="display_name" autocomplete="name" maxlength="100" required></label>
       <label class="auth-field">Email address<input name="email" type="email" autocomplete="email" required></label>
       <label class="auth-field">Password<input name="password" type="password" autocomplete="new-password" minlength="8" required></label>`
    : mode === "recovery"
      ? `<label class="auth-field">Email address<input name="email" type="email" autocomplete="email" required></label>`
      : mode === "updatePassword"
        ? `<label class="auth-field">New password<input name="password" type="password" autocomplete="new-password" minlength="8" required></label>`
        : `<label class="auth-field">Email address<input name="email" type="email" autocomplete="email" required></label>
           <label class="auth-field">Password<input name="password" type="password" autocomplete="current-password" required></label>`;
  const buttonLabel = {
    login: "Sign in securely",
    register: "Create account",
    recovery: "Send reset link",
    updatePassword: "Update password",
  }[mode];
  authScreen.innerHTML = `
    <div class="auth-brand"><span class="brand-mark">${shieldIcon()}</span><span class="brand-name">aurum<span>.</span></span></div>
    <div class="auth-layout">
      <section class="auth-promo">
        <p class="eyebrow">YOUR WALLET, YOUR WAY</p>
        <h1>A clearer view of your money.</h1>
        <p>Secure access to your account, transaction history, and wallet requests.</p>
        <div class="auth-promo-note"><span class="tiny-shield">⬡</span> Your account access is protected by Supabase authentication.</div>
      </section>
      <section class="auth-card">
        <p class="eyebrow">AURUM ACCOUNT</p><h2>${title}</h2><p class="auth-subtitle">${subtitle}</p>
        ${message ? `<div class="auth-message" role="status">${escapeHTML(message)}</div>` : ""}
        <form id="auth-form">${fields}<button class="button button-dark auth-submit" type="submit">${buttonLabel}<span aria-hidden="true">→</span></button></form>
        <div class="auth-links">
          ${mode === "login" ? `<button data-auth-mode="recovery">Forgot password?</button><span>New to Aurum? <button data-auth-mode="register">Create an account</button></span>` : ""}
          ${mode === "register" || mode === "recovery" ? `<button data-auth-mode="login">Back to sign in</button>` : ""}
        </div>
        <p class="auth-footnote">Use a unique password. Account access and financial requests are controlled by the configured Supabase project.</p>
      </section>
    </div>
    <footer class="auth-footer">Aurum · Secure account portal</footer>`;
}

function shieldIcon() {
  return `<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3 34 8v10c0 9-5.5 15-14 19C11.5 33 6 27 6 18V8l14-5Z"></path><path class="shield-check" d="m13.5 19.5 4.2 4.2 9-9"></path></svg>`;
}

function showApp() {
  document.body.classList.remove("auth-mode");
  authScreen.hidden = true;
  appShell.hidden = false;
  const name = state.profile?.display_name || state.user?.email?.split("@")[0] || "Account";
  const initials = name.split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase();
  document.querySelector("#profile-mini-name").textContent = name;
  document.querySelector("#profile-mini-email").textContent = state.user?.email || "";
  document.querySelector("#profile-mini-avatar").textContent = initials;
  document.querySelector("#top-user-name").textContent = name;
  document.querySelector("#top-user-avatar").textContent = initials;
  document.querySelector("#profile-mini").hidden = false;
  document.querySelector("#ticker").textContent = state.isAdmin
    ? "ADMINISTRATOR ACCESS · Account changes and transaction approvals are recorded in the audit log."
    : "SECURE ACCOUNT · Deposits and withdrawals remain pending until they are reviewed.";
  document.querySelector("#side-nav").innerHTML = NAV_ITEMS.map(item => navLink(item, state.page)).join("");
  document.querySelector("#mobile-nav").innerHTML = NAV_ITEMS.map(item => navLink(item, state.page)).join("");
}

function navLink(item, activePage) {
  return `<button class="nav-link ${activePage === item.id ? "active" : ""}" data-page="${item.id}" ${activePage === item.id ? 'aria-current="page"' : ""}>
    <span class="nav-icon" aria-hidden="true">${item.icon}</span><span class="nav-caption">${item.label}</span>
  </button>`;
}

function heading(title, subtitle, eyebrow = "YOUR ACCOUNT") {
  return `<div class="page-heading"><div><p class="eyebrow">${eyebrow}</p><h1>${escapeHTML(title)}</h1><p class="heading-sub">${escapeHTML(subtitle)}</p></div><div class="heading-date"><span>◷</span>${new Date().toLocaleDateString(undefined, { dateStyle: "full" })}</div></div>`;
}

function statusBadge(status) {
  const safe = ["pending", "approved", "rejected"].includes(status) ? status : "pending";
  return `<span class="status status-${safe}">${escapeHTML(status[0].toUpperCase() + status.slice(1))}</span>`;
}

function transactionRows(transactions) {
  if (!transactions.length) return `<div class="empty-state">No wallet activity yet. Submitted requests will appear here.</div>`;
  return transactions.map(tx => {
    const details = tx.details || {};
    const description = details.payment_method || details.destination || details.reason || tx.kind;
    return `<div class="activity-row">
      <span class="activity-symbol ${tx.kind === "deposit" || details.direction === "credit" ? "income" : ""}" aria-hidden="true">${tx.kind === "deposit" ? "↓" : tx.kind === "withdrawal" ? "↑" : "↗"}</span>
      <span class="activity-copy"><strong>${escapeHTML(tx.kind.replaceAll("_", " "))}</strong><small>${escapeHTML(description)} · ${escapeHTML(localDate(tx.created_at))}</small>${statusBadge(tx.status)}</span>
      <span class="activity-amount">${tx.kind === "withdrawal" || details.direction === "debit" ? "−" : "+"}${money(tx.amount, tx.currency)}<small>${escapeHTML(tx.id.slice(0, 8))}</small></span>
    </div>`;
  }).join("");
}

function homePage() {
  const wallet = state.wallet;
  const displayBalance = !wallet ? "—" : state.balanceVisible ? money(wallet.balance, wallet.currency) : "••••••••";
  return `${heading(`Welcome, ${state.profile?.display_name || state.user?.email?.split("@")[0] || "back"}`, "Your account balance and latest wallet activity.")}
    ${state.announcements.length ? `<section class="card section-card announcement-list"><div class="section-head"><h2>Account announcements</h2></div>${state.announcements.map(item => `<p>${escapeHTML(item.message)}</p>`).join("")}</section>` : ""}
    <div class="dashboard-grid"><div class="dashboard-main">
      <section class="balance-card"><span class="balance-glow"></span><div class="balance-top"><span class="balance-label"><span class="tiny-shield">⬡</span> AVAILABLE WALLET BALANCE</span><label class="sr-only" for="wallet-currency">Wallet currency</label><select class="currency-select" id="wallet-currency" aria-label="Wallet currency" ${Number(wallet?.balance) === 0 ? "" : "disabled"}><option value="USD" ${wallet?.currency === "USD" ? "selected" : ""}>USD</option><option value="BTC" ${wallet?.currency === "BTC" ? "selected" : ""}>BTC</option></select></div>
        <div class="balance-number">${displayBalance}<button class="visibility-button" data-action="toggle-balance" aria-label="${state.balanceVisible ? "Hide" : "Show"} account balance">${state.balanceVisible ? "◉" : "◎"}</button></div>
        <div class="balance-meta">Balance updates after approved transactions.</div>
        <div class="balance-bottom"><div class="button-group"><button class="button button-gold" data-page="fund"><span class="button-icon">＋</span> Request deposit</button><button class="button button-outline" data-action="withdraw"><span class="button-icon">↗</span> Request withdrawal</button></div><span class="balance-label">◈ &nbsp; Account secured</span></div>
      </section>
      <div class="dashboard-grid account-summary-grid">
        <section class="card cashback-card"><div class="card-kicker"><span>Cashback balance</span><span class="card-symbol">✧</span></div><div class="cashback-amount">${wallet ? money(wallet.cashback, wallet.currency) : "—"}</div><p class="cashback-note">Rewards are added after eligible activity is verified.</p></section>
        <section class="card cashback-card"><div class="card-kicker"><span>Account verification</span><span class="card-symbol">✓</span></div><div class="cashback-amount">${state.user?.email_confirmed_at ? "Verified" : "Pending"}</div><p class="cashback-note">${state.user?.email_confirmed_at ? "Your email is verified." : "Check your inbox for the verification email."}</p></section>
      </div>
      <section class="card section-card"><div class="section-head"><h2>Recent activity</h2><button class="link-button" data-page="history">View history →</button></div><div class="activity-list">${transactionRows(state.transactions.slice(0, 5))}</div></section>
    </div><aside class="dashboard-aside">
      <section class="card section-card"><div class="section-head"><h2>Wallet requests</h2><span class="card-symbol">↗</span></div><p class="cashback-note" style="line-height:1.7">Deposits and withdrawals are recorded with a request reference. Your balance changes only after an administrator approves the request.</p><button class="button button-light" data-page="history" style="margin-top:13px">Track requests</button></section>
      <section class="card section-card"><div class="section-head"><h2>Need assistance?</h2></div><p class="cashback-note" style="line-height:1.7">Contact support if a transaction is delayed. Never share your password or recovery link.</p><div class="support-links"><a class="social-button" href="mailto:support@aurum.example">✉ &nbsp; Email support</a></div></section>
      <section class="card section-card"><div class="section-head"><h2>Quick guide</h2></div><p class="cashback-note" style="line-height:1.8">Home shows your balance. History lists every request. Fund creates deposits. Rewards displays account reward information. Profile manages your account details and login.</p></section>
    </aside></div>`;
}

function historyPage() {
  const filtered = historyFilter === "all" ? state.transactions : state.transactions.filter(tx => tx.kind === historyFilter);
  return `<div class="content-width">${heading("Transaction history", "Track deposits, withdrawals, and account adjustments.")}
    <section class="card section-card"><div class="section-head"><h2>Your transaction records</h2></div>
      <div class="tabs" role="tablist" aria-label="Filter wallet activity">
        ${[["all", "All activity"], ["deposit", "Deposits"], ["withdrawal", "Withdrawals"]].map(([id, label]) => `<button class="tab-button ${historyFilter === id ? "active" : ""}" role="tab" aria-selected="${historyFilter === id}" data-filter="${id}">${label}</button>`).join("")}
      </div><div class="activity-list">${transactionRows(filtered)}</div>
    </section>
    <div class="page-columns" style="margin-top:17px"><section class="surface instruction-card"><h2>Request status guide</h2><ol class="instruction-steps">
      <li><span class="step-number">1</span><span><strong>Pending</strong>Your request was recorded and is waiting for administrator review.</span></li>
      <li><span class="step-number">2</span><span><strong>Approved</strong>The request was approved. Approved deposits and withdrawals are reflected in your wallet balance.</span></li>
      <li><span class="step-number">3</span><span><strong>Rejected</strong>The request was declined and did not change your balance.</span></li>
    </ol></section><section class="surface instruction-card"><h2>Account support</h2><p>Include the first eight characters of the transaction reference when asking for help.</p><a class="button button-light" href="mailto:support@aurum.example">Email support</a></section></div>
  </div>`;
}

function fundPage() {
  return `<div class="content-width">${heading("Request a deposit", "Submit a wallet request. Funds are credited only after review.", "WALLET FUNDING")}
    <div class="page-columns"><section class="surface form-card"><h2>Deposit request</h2><p>Enter the payment method and reference details for the administrator to review.</p>
      ${state.settings?.deposits_enabled ? `<form id="deposit-form">
        <div class="form-field"><label for="deposit-amount">Amount (${escapeHTML(state.wallet?.currency || "USD")})</label><input class="field-control" id="deposit-amount" name="amount" type="number" min="${state.wallet?.currency === "BTC" ? "0.00000001" : "0.01"}" max="1000000" step="${state.wallet?.currency === "BTC" ? "0.00000001" : "0.01"}" required></div>
        <div class="form-field"><label for="deposit-method">Payment method</label><select class="field-control" id="deposit-method" name="payment_method" required><option value="">Select a method</option><option>Bank transfer</option><option>Bitcoin</option><option>Ethereum</option><option>Other</option></select></div>
        <div class="form-field"><label for="deposit-reference">Payment reference <span class="field-hint">(optional)</span></label><input class="field-control" id="deposit-reference" name="reference" maxlength="120"></div>
        <div class="notice-box"><strong>Payment instructions</strong><br>${escapeHTML(state.settings?.deposit_instructions || "Contact support for verified payment instructions.")}</div>
        <button class="button button-dark" type="submit">Submit deposit request →</button>
      </form>` : `<div class="notice-box"><strong>Deposits are temporarily unavailable.</strong> Contact support for assistance.</div>`}
    </section><aside class="surface instruction-card"><h2>What happens next?</h2><ol class="instruction-steps">
      <li><span class="step-number">1</span><span><strong>Submit the request</strong>Your request is recorded with a unique reference.</span></li>
      <li><span class="step-number">2</span><span><strong>Administrator review</strong>The payment is verified and approved or rejected.</span></li>
      <li><span class="step-number">3</span><span><strong>Check your balance</strong>Approved deposits update your account balance.</span></li>
    </ol><div class="notice-box"><strong>Safety:</strong> Never send funds to an address from an unsolicited message. Only follow verified instructions shown in your account.</div></aside></div>
    <section class="surface instruction-card" style="margin-top:17px"><div class="section-head"><h2>Withdrawals</h2><button class="button button-light" data-action="withdraw" ${state.settings?.withdrawals_enabled ? "" : "disabled"}>Request withdrawal</button></div><p style="margin:0">Withdrawal requests remain pending until administrator review. View their status in <button class="link-button" data-page="history">Transaction history</button>.</p></section>
  </div>`;
}

function rewardsPage() {
  return `<div class="content-width">${heading("Rewards", "View verified cashback and reward information.", "ACCOUNT BENEFITS")}
    <section class="reward-banner"><p class="eyebrow">ACCOUNT REWARDS</p><h2>Rewards are tied to verified activity.</h2><p>Only rewards recorded and approved by the platform appear in your wallet.</p></section>
    <section class="surface instruction-card" style="margin-top:17px"><div class="section-head"><h2>Cashback balance</h2></div><strong class="cashback-amount">${state.wallet ? money(state.wallet.cashback, state.wallet.currency) : "—"}</strong><p class="cashback-note">For reward questions, contact support with your account email.</p></section>
  </div>`;
}

function profilePage() {
  const name = state.profile?.display_name || "";
  return `<div class="content-width">${heading("Profile & security", "Manage your account information and login.", "ACCOUNT SETTINGS")}
    <div class="profile-grid"><section class="surface settings-card">
      <div class="profile-header"><span class="avatar">${escapeHTML(name.split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase() || "AU")}</span><span><h2>${escapeHTML(name || "Aurum user")}</h2><p>${escapeHTML(state.user?.email)}</p></span><span class="status status-approved" style="margin-left:auto">Account active</span></div>
      <form id="profile-form"><div class="form-field"><label for="profile-name">Display name</label><input class="field-control" id="profile-name" name="display_name" maxlength="100" required value="${escapeHTML(name)}"></div><button class="button button-dark">Save profile</button></form>
      <div class="setting-row"><span class="setting-copy"><strong>Email address</strong><small>${escapeHTML(state.user?.email)} · managed by Supabase Auth</small></span><span class="status ${state.user?.email_confirmed_at ? "status-approved" : "status-pending"}">${state.user?.email_confirmed_at ? "Verified" : "Unverified"}</span></div>
      <div class="setting-row"><span class="setting-copy"><strong>Password</strong><small>Reset your password using a secure email link.</small></span><button class="button button-light" data-action="password-reset">Send reset link</button></div>
      <div class="setting-row"><span class="setting-copy"><strong>Sign out</strong><small>End this authenticated session.</small></span><button class="button button-danger" data-action="logout">Sign out</button></div>
    </section><aside class="surface settings-card"><div class="section-head"><h2>Active session</h2><span class="status status-approved">Signed in</span></div><div class="session-row"><span class="session-device">▣</span><span class="session-copy"><strong>This browser</strong><small>Session expires and refreshes per Supabase Auth settings.</small></span></div><div class="notice-box">Aurum support will never ask for your password, access token, or recovery code.</div><h2 style="margin:20px 0 9px">Navigation guide</h2><ul class="guideline-list">
      <li><span class="check">1</span><span><strong>Home</strong>See your current account balance and latest activity.</span></li><li><span class="check">2</span><span><strong>History</strong>Check request references and approval states.</span></li><li><span class="check">3</span><span><strong>Fund</strong>Submit deposit or withdrawal requests for review.</span></li><li><span class="check">4</span><span><strong>Profile</strong>Change your display name, password, or sign out.</span></li>
    </ul></aside></div>
  </div>`;
}

function adminPage() {
  const walletMap = new Map(state.wallets.map(wallet => [wallet.user_id, wallet]));
  const users = state.users.map(user => ({ ...user, wallet: walletMap.get(user.id) }));
  const pending = state.allTransactions.filter(tx => tx.status === "pending");
  return `<div class="content-width">${heading("Administrator", "Manage registered accounts and review wallet requests.", "SECURE ADMINISTRATION")}
    <div class="admin-notice"><strong>Restricted operations.</strong> All approvals, account status changes, balance adjustments, and announcements are authorized and recorded by Supabase.</div>
    <div class="admin-kpis"><section class="surface admin-kpi"><span>Registered users</span><strong>${users.length}</strong></section><section class="surface admin-kpi"><span>Pending requests</span><strong>${pending.length}</strong></section><section class="surface admin-kpi"><span>Transactions recorded</span><strong>${state.allTransactions.length}</strong></section><section class="surface admin-kpi"><span>Audit entries</span><strong>${state.audit.length}</strong></section></div>
    <section class="surface section-card"><div class="section-head"><h2>Deposit & withdrawal requests</h2><small>SERVER-REVIEWED</small></div>
      ${pending.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Account</th><th>Request</th><th>Amount</th><th>Submitted</th><th>Review</th></tr></thead><tbody>${pending.map(tx => {
        const user = state.users.find(item => item.id === tx.user_id);
        const detail = tx.details?.payment_method || tx.details?.destination || "";
        return `<tr><td>${escapeHTML(user?.display_name || user?.email || tx.user_id.slice(0, 8))}<small>${escapeHTML(user?.email || "")}</small></td><td><span class="table-main">${escapeHTML(tx.kind)}<small>${escapeHTML(detail)}</small></span></td><td class="table-amount">${money(tx.amount, tx.currency)}</td><td>${escapeHTML(localDate(tx.created_at))}</td><td><div class="admin-action-row"><button class="button button-light" data-review="${tx.id}" data-result="approved">Approve</button><button class="button button-danger" data-review="${tx.id}" data-result="rejected">Reject</button></div></td></tr>`;
      }).join("")}</tbody></table></div>` : `<div class="empty-state">There are no pending requests.</div>`}
    </section>
    <section class="surface section-card" style="margin-top:17px"><div class="section-head"><h2>User accounts</h2><small>ACCOUNT ACCESS & BALANCES</small></div>
      ${users.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>User</th><th>Joined</th><th>Balance</th><th>Account status</th><th>Actions</th></tr></thead><tbody>${users.map(user => `<tr><td><span class="table-main">${escapeHTML(user.display_name || "Aurum user")}<small>${escapeHTML(user.email)}</small></span></td><td>${escapeHTML(localDate(user.created_at))}</td><td>${user.wallet ? money(user.wallet.balance, user.wallet.currency) : "Unavailable"}</td><td><span class="status ${user.status === "active" ? "status-approved" : "status-rejected"}">${escapeHTML(user.status)}</span></td><td><div class="admin-action-row"><button class="button button-light" data-adjust-user="${user.id}" data-user-name="${escapeHTML(user.display_name || user.email)}" data-user-currency="${escapeHTML(user.wallet?.currency || "USD")}">Adjust balance</button><button class="button ${user.status === "active" ? "button-danger" : "button-light"}" data-user-status="${user.id}" data-status="${user.status === "active" ? "suspended" : "active"}">${user.status === "active" ? "Suspend" : "Reactivate"}</button></div></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-state">No registered users found.</div>`}
    </section>
    <div class="page-columns" style="margin-top:17px">
      <section class="surface instruction-card"><div class="section-head"><h2>Publish an announcement</h2></div><form id="announcement-form"><div class="form-field"><label for="announcement">Message</label><textarea class="field-control" id="announcement" name="message" maxlength="500" required></textarea></div><button class="button button-dark">Publish</button></form><div class="announcement-list" style="margin-top:15px">${state.announcements.map(item => `<div class="notice-box">${escapeHTML(item.message)}<small>${escapeHTML(localDate(item.created_at))}</small></div>`).join("")}</div></section>
      <section class="surface instruction-card"><div class="section-head"><h2>Platform settings</h2></div><form id="settings-form">
        <label class="setting-row"><span class="setting-copy"><strong>Accept deposits</strong><small>Permit new deposit requests.</small></span><input class="toggle" type="checkbox" name="deposits_enabled" ${state.settings?.deposits_enabled ? "checked" : ""}></label>
        <label class="setting-row"><span class="setting-copy"><strong>Accept withdrawals</strong><small>Permit new withdrawal requests.</small></span><input class="toggle" type="checkbox" name="withdrawals_enabled" ${state.settings?.withdrawals_enabled ? "checked" : ""}></label>
        <div class="form-field"><label for="admin-instructions">Deposit instructions</label><textarea class="field-control" id="admin-instructions" name="deposit_instructions" maxlength="1000" required>${escapeHTML(state.settings?.deposit_instructions || "")}</textarea></div>
        <button class="button button-dark">Save settings</button>
      </form></section>
    </div>
    <section class="surface instruction-card" style="margin-top:17px"><div class="section-head"><h2>Auditable activity</h2></div>
      ${state.audit.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Details</th></tr></thead><tbody>${state.audit.map(item => `<tr><td>${escapeHTML(localDate(item.created_at))}</td><td>${escapeHTML(state.users.find(user => user.id === item.actor_id)?.email || item.actor_id.slice(0, 8))}</td><td>${escapeHTML(item.action.replaceAll("_", " "))}</td><td>${escapeHTML(JSON.stringify(item.details || {}))}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-state">No administrative activity has been recorded yet.</div>`}
    </section>
  </div>`;
}

function render() {
  if (!state.user) {
    showAuth(authMode, state.authMessage);
    return;
  }
  if (state.page === "admin" && !state.isAdmin) state.page = "home";
  showApp();
  const pages = { home: homePage, history: historyPage, fund: fundPage,${renderUserDepositDetails(state.profile)}
 rewards: rewardsPage, profile: profilePage, admin: adminPage };
  root.innerHTML = state.loading
    ? `<div class="loading-state" role="status">Loading your account securely…</div>`
    : state.pageError
      ? `<div class="error-state" role="alert"><h2>We couldn’t load your account.</h2><p>${escapeHTML(state.pageError)}</p><button class="button button-dark" data-action="reload-data">Try again</button></div>`
      : (pages[state.page] || homePage)();
  document.querySelector("#current-page-label").textContent = ({
    home: "Overview", history: "History", fund: "Wallet funding", rewards: "Rewards", profile: "Your profile", admin: "Administration",
  })[state.page] || "Overview";
  for (const container of [document.querySelector("#side-nav"), document.querySelector("#mobile-nav")]) {
    container.innerHTML = NAV_ITEMS.map(item => navLink(item, state.page)).join("")
      + (state.isAdmin ? `<button class="nav-link ${state.page === "admin" ? "active" : ""}" data-page="admin"><span class="nav-icon" aria-hidden="true">⚙</span><span class="nav-caption">Admin</span></button>` : "");
  }
}
async function loadAccount() {
  state.loading = true;
  state.pageError = "";
  render();
  try {
    const [activeRows, profileRows, walletRows, transactionRowsData, settingRows, announcementRows, adminRows] = await Promise.all([
      rpc("current_user_is_active"),
      restFetch(`profiles?select=id,email,display_name,status,created_at&id=eq.${encodeURIComponent(state.user.id)}`),
      restFetch(`wallets?select=user_id,balance,cashback,currency&user_id=eq.${encodeURIComponent(state.user.id)}`),
      restFetch("transactions?select=id,user_id,kind,amount,currency,details,status,created_at,reviewed_at,reviewed_by&order=created_at.desc&limit=100"),
      restFetch("platform_settings?select=deposits_enabled,withdrawals_enabled,deposit_instructions&id=eq.true"),
      restFetch("announcements?select=id,message,created_at&active=eq.true&order=created_at.desc&limit=10"),
      rpc("current_user_is_admin"),
    ]);
    if (activeRows !== true) {
      clearSession();
      state.authMessage = "This account is suspended. Contact support.";
      return;
    }
    state.profile = profileRows?.[0] || null;
    state.wallet = walletRows?.[0] || null;
    if (!state.profile || !state.wallet) throw new Error("Your account is incomplete. Contact an administrator.");
    state.isAdmin = adminRows === true;
    state.settings = settingRows?.[0] || null;
    state.announcements = announcementRows || [];
    state.transactions = transactionRowsData || [];
    state.currency = state.wallet.currency;
    if (state.isAdmin) {
      await loadAdminData();
    } else {
      state.users = [];
      state.wallets = [];
      state.allTransactions = [];
      state.audit = [];
      if (state.page === "admin") state.page = "home";
    }
  } catch (error) {
    state.pageError = error.message;
    console.error("Account data could not be loaded.", error);
  } finally {
    state.loading = false;
    render();
  }
}

async function loadAdminData() {
  const [users, wallets, transactions, audit] = await Promise.all([
    restFetch("profiles?select=id,email,display_name,deposit_details,status,created_at&order=created_at.desc&limit=500"),
    restFetch("wallets?select=user_id,balance,cashback,currency"),
    restFetch("transactions?select=id,user_id,kind,amount,currency,details,status,created_at,reviewed_at,reviewed_by&order=created_at.desc&limit=500"),
    restFetch("audit_log?select=id,actor_id,action,target_user_id,transaction_id,details,created_at&order=created_at.desc&limit=200"),
  ]);
  ${renderAdminDepositEditor(user)}
  state.users = users || [];
  state.wallets = wallets || [];
  state.allTransactions = transactions || [];
  state.audit = audit || [];
}

async function initialize() {
  if (!configIsReady()) {
    showAuth("login", "Set your Supabase project URL and public anon key in config.js to enable account access.");
    return;
  }
  if (handleAuthCallback() === "recovery") {
    showAuth("updatePassword");
    return;
  }
  const session = readSession();
  if (!session?.access_token) {
    showAuth("login");
    return;
  }
  try {
    const user = await authFetch("/user");
    state.user = user;
    await loadAccount();
  } catch (error) {
    clearSession();
    showAuth("login", "Your session expired. Please sign in again.");
  }
}

function handleAuthCallback() {
  const params = new URLSearchParams(location.hash.slice(1));
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  const callbackType = params.get("type");
  if (accessToken && refreshToken) {
    saveSession({ access_token: accessToken, refresh_token: refreshToken, expires_in: params.get("expires_in") });
    history.replaceState(null, "", `${location.pathname}${location.search}`);
  }
  return callbackType;
}

async function navigate(page) {
  if (page === "admin" && !state.isAdmin) {
    toast("Administrator access is required.", "error");
    return;
  }
  state.page = page;
  state.pageError = "";
  if (state.isAdmin && ["admin", "home"].includes(page)) {
    try {
      await loadAdminData();
    } catch (error) {
      state.pageError = error.message;
      toast(error.message, "error");
    }
  }
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function openModal(title, subtitle, body) {
  modalLayer.innerHTML = `<section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><button class="modal-close" data-action="close-modal" aria-label="Close dialog">×</button><h2 id="modal-title">${escapeHTML(title)}</h2><p>${escapeHTML(subtitle)}</p>${body}</section>`;
  modalLayer.hidden = false;
  document.body.style.overflow = "hidden";
  modalLayer.querySelector(".modal-close").focus();
}

function closeModal() {
  modalLayer.hidden = true;
  modalLayer.innerHTML = "";
  document.body.style.overflow = "";
}

function openWithdrawal() {
  if (!state.settings?.withdrawals_enabled) {
    toast("Withdrawals are temporarily unavailable.", "error");
    return;
  }
  openModal("Request a withdrawal", "Your request will remain pending until administrator review.", `<form id="withdraw-form">
    <div class="form-field"><label for="withdraw-amount">Amount (${escapeHTML(state.wallet.currency)})</label><input class="field-control" id="withdraw-amount" name="amount" type="number" min="${state.wallet.currency === "BTC" ? "0.00000001" : "0.01"}" max="${Number(state.wallet.balance)}" step="${state.wallet.currency === "BTC" ? "0.00000001" : "0.01"}" required></div>
    <div class="form-field"><label for="withdraw-destination">Destination details</label><input class="field-control" id="withdraw-destination" name="destination" maxlength="250" required></div>
    <div class="notice-box">Check destination details carefully. This site records a request; it does not directly send cryptocurrency or bank payments.</div>
    <button class="button button-dark" type="submit">Submit withdrawal request</button></form>`);
}

async function logout() {
  try {
    if (readSession()?.access_token) await authFetch("/logout", { method: "POST" });
  } catch (error) {
    console.error("The server could not revoke the session.", error);
  } finally {
    clearSession();
    state.page = "home";
    showAuth("login", "You have signed out.");
  }
}

async function submitAuth(form) {
  if (!configIsReady()) throw new Error("Configure Supabase in config.js first.");
  const values = new FormData(form);
  const email = String(values.get("email") || "").trim();
  const password = String(values.get("password") || "");
  if (authMode === "login") {
    const session = await authFetch("/token?grant_type=password", { method: "POST", body: JSON.stringify({ email, password }) });
    saveSession(session);
    state.user = session.user;
    state.authMessage = "";
    await loadAccount();
    return;
  }
  if (authMode === "register") {
    const displayName = String(values.get("display_name") || "").trim();
    const redirect = encodeURIComponent(`${location.origin}${location.pathname}`);
    const result = await authFetch(`/signup?redirect_to=${redirect}`, {
      method: "POST",
      body: JSON.stringify({ email, password, data: { display_name: displayName } }),
    });
    if (result.access_token) {
      saveSession(result);
      state.user = result.user;
      await loadAccount();
    } else {
      showAuth("login", "Check your email to confirm your account, then sign in.");
    }
    return;
  }
  if (authMode === "recovery") {
    const redirect = encodeURIComponent(`${location.origin}${location.pathname}`);
    await authFetch(`/recover?redirect_to=${redirect}`, { method: "POST", body: JSON.stringify({ email }) });
    showAuth("login", "If that email is registered, a secure password reset link has been sent.");
    return;
  }
  if (authMode === "updatePassword") {
    const session = readSession();
    if (!session?.access_token) throw new Error("The password reset link is invalid or expired. Request a new one.");
    await authFetch("/user", { method: "PUT", body: JSON.stringify({ password }) });
    await logout();
    showAuth("login", "Password updated. Sign in with your new password.");
  }
}

async function submitWalletRequest(kind, form) {
  const data = new FormData(form);
  const amount = Number(data.get("amount"));
  const details = kind === "deposit"
    ? { payment_method: String(data.get("payment_method")), reference: String(data.get("reference") || "").trim() }
    : { destination: String(data.get("destination") || "").trim() };
  const transaction = await rpc("submit_wallet_request", {
    p_kind: kind,
    p_amount: amount,
    p_currency: state.wallet.currency,
    p_details: details,
  });
  closeModal();
  toast(`${kind === "deposit" ? "Deposit" : "Withdrawal"} request ${transaction.id.slice(0, 8)} submitted for review.`);
  state.page = "history";
  await loadAccount();
}

async function reviewTransaction(id, decision) {
  await rpc("admin_review_transaction", { p_transaction_id: id, p_decision: decision });
  toast(`Request ${decision}. The balance and audit log were updated.`);
  await loadAccount();
}

async function changeUserStatus(userId, status) {
  await rpc("admin_set_user_status", { p_user_id: userId, p_status: status });
  toast(`Account ${status}.`);
  await loadAccount();
}

async function adjustUser(userId, name, currency) {
  openModal(`Adjust ${name}`, `Enter an amount in ${currency}. The server applies the adjustment atomically and records an audit entry.`, `<form id="adjust-form" data-user-id="${escapeHTML(userId)}">
    <div class="form-field"><label for="adjust-direction">Adjustment</label><select class="field-control" id="adjust-direction" name="direction"><option value="credit">Credit balance</option><option value="debit">Debit balance</option></select></div>
    <div class="form-field"><label for="adjust-amount">Amount (${escapeHTML(currency)})</label><input class="field-control" id="adjust-amount" name="amount" type="number" min="${currency === "BTC" ? "0.00000001" : "0.01"}" max="1000000" step="${currency === "BTC" ? "0.00000001" : "0.01"}" required></div>
    <div class="form-field"><label for="adjust-reason">Audit reason</label><textarea class="field-control" id="adjust-reason" name="reason" minlength="3" maxlength="250" required></textarea></div>
    <button class="button button-dark">Record adjustment</button></form>`);
}

async function formSubmit(event) {
  const form = event.target;
  if (!form.matches("form")) return;
  event.preventDefault();
  const submitButton = form.querySelector('[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  try {
    if (form.id === "auth-form") await submitAuth(form);
    if (form.id === "deposit-form") await submitWalletRequest("deposit", form);
    if (form.id === "withdraw-form") await submitWalletRequest("withdrawal", form);
    if (form.id === "profile-form") {
      const displayName = String(new FormData(form).get("display_name")).trim();
      await restFetch(`profiles?id=eq.${encodeURIComponent(state.user.id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ display_name: displayName }),
      });
      state.profile.display_name = displayName;
      render();
      toast("Profile updated.");
    }
    if (form.id === "adjust-form") {
      const data = new FormData(form);
      await rpc("admin_adjust_balance", {
        p_user_id: form.dataset.userId,
        p_direction: String(data.get("direction")),
        p_amount: Number(data.get("amount")),
        p_reason: String(data.get("reason")).trim(),
      });
      closeModal();
      toast("Balance adjustment recorded.");
      await loadAccount();
    }
    if (form.id === "announcement-form") {
      const message = String(new FormData(form).get("message")).trim();
      await rpc("admin_publish_announcement", { p_message: message });
      toast("Announcement published.");
      await loadAccount();
    }
    if (form.id === "settings-form") {
      const data = new FormData(form);
      await rpc("admin_update_settings", {
        p_deposits_enabled: data.has("deposits_enabled"),
        p_withdrawals_enabled: data.has("withdrawals_enabled"),
        p_deposit_instructions: String(data.get("deposit_instructions")).trim(),
      });
      toast("Platform settings updated.");
      await loadAccount();
    }
  } catch (error) {
    console.error("The requested action failed.", error);
    toast(error.message, "error");
  } finally {
    if (submitButton?.isConnected) submitButton.disabled = false;
  }
}

document.addEventListener("submit", event => { void formSubmit(event); });
document.addEventListener("click", event => {
  const target = event.target.closest("[data-page], [data-action], [data-filter], [data-auth-mode], [data-review], [data-adjust-user], [data-user-status]");
  if (!target) return;
  if (target.dataset.page) { void navigate(target.dataset.page); return; }
  if (target.dataset.authMode) { showAuth(target.dataset.authMode); return; }
  if (target.dataset.filter) { historyFilter = target.dataset.filter; render(); return; }
  if (target.dataset.review) { void reviewTransaction(target.dataset.review, target.dataset.result).catch(error => toast(error.message, "error")); return; }
  if (target.dataset.adjustUser) { void adjustUser(target.dataset.adjustUser, target.dataset.userName, target.dataset.userCurrency); return; }
  if (target.dataset.userStatus) { void changeUserStatus(target.dataset.userStatus, target.dataset.status).catch(error => toast(error.message, "error")); return; }
  const action = target.dataset.action;
  if (action === "toggle-balance") { state.balanceVisible = !state.balanceVisible; render(); }
  if (action === "withdraw") openWithdrawal();
  if (action === "logout") { void logout(); }
  if (action === "close-modal") closeModal();
  if (action === "reload-data") { void loadAccount(); }
  if (action === "password-reset") { showAuth("recovery", "Enter your email and we’ll send a reset link."); }
});

document.addEventListener("change", event => {
  if (event.target.matches("#wallet-currency")) {
    rpc("set_wallet_currency", { p_currency: event.target.value })
      .then(() => loadAccount())
      .catch(error => {
        toast(error.message, "error");
        render();
      });
  }
});
modalLayer.addEventListener("click", event => {
  if (event.target === modalLayer) closeModal();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !modalLayer.hidden) closeModal();
});

window.addEventListener("hashchange", () => {
  const params = new URLSearchParams(location.hash.slice(1));
  if (params.get("type") === "recovery" && params.has("access_token")) {
    handleAuthCallback();
    showAuth("updatePassword");
  }
});

void initialize();
async function aurumSaveDepositDetails(userId) {
  const input = document.getElementById(`aurum-deposit-${userId}`);
  const statusEl = document.getElementById(`aurum-deposit-status-${userId}`);
  if (!input) return;

  const newDetails = input.value.trim();
  const session = readSession();
  const accessToken = session?.access_token;

  if (!configIsReady() || !accessToken) {
    if (statusEl) statusEl.textContent = "Sign in again first.";
    return;
  }

  if (statusEl) statusEl.textContent = "Saving...";

  const res = await fetch(`${config.supabaseUrl}/rest/v1/rpc/admin_set_deposit_details`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: config.anonKey,
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      target_user_id: userId,
      new_details: newDetails,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    if (statusEl) statusEl.textContent = `Error: ${errText || res.status}`;
    return;
  }

  if (Array.isArray(state.users)) {
    const target = state.users.find((u) => u.id === userId || u.user_id === userId);
    if (target) target.deposit_details = newDetails;
  }
  if (statusEl) statusEl.textContent = "Saved.";
}

function renderAdminDepositEditor(user) {
  const id = escapeHTML(user.id || user.user_id || "");
  const current = escapeHTML(user.deposit_details || "");
  return `
    <div class="deposit-editor">
      <textarea id="aurum-deposit-${id}" rows="3" placeholder="Bank, account number, or wallet address">${current}</textarea>
      <button type="button" onclick="aurumSaveDepositDetails('${id}')">Save deposit details</button>
      <span id="aurum-deposit-status-${id}"></span>
    </div>
  `;
}

function renderUserDepositDetails(profile) {
  const details = ((profile && profile.deposit_details) || "").trim();
  if (!details) {
    return `<p class="muted">Deposit details will appear here once assigned by admin.</p>`;
  }
  return `<pre class="deposit-details">${escapeHTML(details)}</pre>`;
}
