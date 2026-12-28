const NAV_ITEMS = [
  { id: "home", label: "Home", icon: "⌂" },
  { id: "history", label: "History", icon: "↺", badge: "2" },
  { id: "fund", label: "Fund", icon: "＋" },
  { id: "rewards", label: "Rewards", icon: "✧" },
  { id: "profile", label: "Profile", icon: "◉" },
];

const INITIAL_STATE = {
  page: "home",
  currency: "USD",
  balanceVisible: true,
  balance: 24680.45,
  cashback: 128.4,
  user: { name: "Alex Morgan", email: "alex.morgan@email.com", verified: true },
  admin: false,
  transactions: [
    { id: "AU-1048", type: "Deposit", detail: "Bank transfer · ending 4821", amount: 1250, currency: "USD", date: "Today, 10:42 AM", status: "Pending", direction: "in" },
    { id: "AU-1045", type: "Withdrawal", detail: "Bitcoin · bc1q…8v2k", amount: .0042, currency: "BTC", date: "Yesterday, 4:18 PM", status: "Pending", direction: "out" },
    { id: "AU-1041", type: "Purchase", detail: "Bought Bitcoin", amount: .012, currency: "BTC", date: "Dec 18, 11:06 AM", status: "Completed", direction: "out" },
    { id: "AU-1038", type: "Cashback", detail: "Monthly rewards", amount: 24.8, currency: "USD", date: "Dec 16, 9:30 AM", status: "Completed", direction: "in" },
    { id: "AU-1033", type: "Deposit", detail: "Ethereum · 0x92…3d1a", amount: .18, currency: "ETH", date: "Dec 14, 2:22 PM", status: "Completed", direction: "in" },
  ],
  announcements: ["Welcome to Aurum. Your wallet dashboard is ready."],
  settings: {
    depositsEnabled: true,
    withdrawalsEnabled: true,
    displayCurrency: "USD",
    depositInstructions: "Use only payment details supplied by your administrator through an official, verified channel.",
  },
  referrals: [
    { name: "Jamie R.", date: "Dec 12, 2026", status: "Verified", transactionVerified: true, rewardStatus: "Pending", reward: 25 },
    { name: "Taylor K.", date: "Dec 20, 2026", status: "Pending verification", transactionVerified: false, rewardStatus: "Pending", reward: 0 },
  ],
  audit: [
    { date: "Dec 18, 2026 · 10:42 AM", action: "Deposit request submitted", actor: "Alex Morgan", ref: "AU-1048" },
    { date: "Dec 17, 2026 · 4:18 PM", action: "Withdrawal request submitted", actor: "Alex Morgan", ref: "AU-1045" },
  ],
};

const savedState = readSavedState();
const state = { ...structuredClone(INITIAL_STATE), ...savedState };
state.user = { ...INITIAL_STATE.user, ...(savedState.user || {}) };
state.transactions = savedState.transactions || structuredClone(INITIAL_STATE.transactions);
state.audit = savedState.audit || structuredClone(INITIAL_STATE.audit);
state.referrals = savedState.referrals || structuredClone(INITIAL_STATE.referrals);
state.announcements = savedState.announcements || structuredClone(INITIAL_STATE.announcements);
state.settings = { ...INITIAL_STATE.settings, ...(savedState.settings || {}) };
state.page = "home";
state.admin = false;

const root = document.querySelector("#main-content");
const modalLayer = document.querySelector("#modal-layer");
let historyFilter = "All activity";
let authMode = "login";
let brandClicks = [];

function readSavedState() {
  try {
    return JSON.parse(localStorage.getItem("aurum-wallet-demo") || "{}");
  } catch (error) {
    console.error("Could not read saved Aurum demo data:", error);
    return {};
  }
}

function saveState() {
  const { page, admin, ...persisted } = state;
  try {
    localStorage.setItem("aurum-wallet-demo", JSON.stringify(persisted));
  } catch (error) {
    console.error("Could not save Aurum demo data:", error);
    toast("This browser could not save your demo changes.");
  }
}

function money(value, currency = "USD") {
  const options = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  if (currency === "BTC") return `${Number(value).toFixed(5)} BTC`;
  if (currency === "ETH") return `${Number(value).toFixed(4)} ETH`;
  return new Intl.NumberFormat("en-US", { style: "currency", currency, ...options }).format(Number(value) || 0);
}

function amountFor(tx, displayCurrency = state.currency) {
  const usd = tx.currency === "BTC" ? tx.amount * 67428.2 : tx.currency === "ETH" ? tx.amount * 3521.64 : tx.amount;
  return displayCurrency === "BTC" ? `${(usd / 67428.2).toFixed(5)} BTC` : money(usd);
}

function iconNav(item, activePage) {
  return `<button class="nav-link ${activePage === item.id ? "active" : ""}" data-page="${item.id}" ${activePage === item.id ? 'aria-current="page"' : ""}>
    <span class="nav-icon" aria-hidden="true">${item.icon}</span><span class="nav-caption">${item.label}</span>${item.badge ? `<span class="nav-badge">${item.badge}</span>` : ""}
  </button>`;
}

function updateNavigation() {
  document.querySelector("#side-nav").innerHTML = NAV_ITEMS.map(item => iconNav(item, state.page)).join("");
  document.querySelector("#mobile-nav").innerHTML = NAV_ITEMS.map(item => iconNav(item, state.page)).join("");
  const labels = { home: "Overview", history: "Activity", fund: "Wallet funding", rewards: "Rewards & referrals", profile: "Your profile", admin: "Admin console" };
  document.querySelector("#current-page-label").textContent = labels[state.page] || "Overview";
  document.querySelector(".breadcrumb").innerHTML = `<span>Workspace</span><span class="crumb-slash">/</span><strong id="current-page-label">${labels[state.page] || "Overview"}</strong>`;
}

function pageHeading(title, subtitle, eyebrow = "YOUR WALLET") {
  return `<div class="page-heading"><div><p class="eyebrow">${eyebrow}</p><h1>${title}</h1><p class="heading-sub">${subtitle}</p></div><div class="heading-date"><span>◷</span> Monday, December 28, 2026</div></div>`;
}

function activityRows(items, limit = items.length) {
  if (!items.length) return `<div class="empty-state">Nothing here yet. Your activity will appear here.</div>`;
  return items.slice(0, limit).map(tx => {
    const icon = tx.type === "Deposit" ? "↓" : tx.type === "Withdrawal" ? "↑" : tx.type === "Cashback" ? "✧" : "↗";
    const kind = tx.direction === "in" ? "income" : "";
    return `<div class="activity-row">
      <span class="activity-symbol ${kind}" aria-hidden="true">${icon}</span>
      <span class="activity-copy"><strong>${escapeHTML(tx.type)}</strong><small>${escapeHTML(tx.detail)} · ${escapeHTML(tx.date)}</small><span class="status status-${tx.status.toLowerCase()}">${escapeHTML(tx.status)}</span></span>
      <span class="activity-amount">${tx.direction === "in" ? "+" : "−"}${amountFor(tx)}<small>${escapeHTML(tx.id)}</small></span>
    </div>`;
  }).join("");
}

function homePage() {
  const displayBalance = state.balanceVisible ? (state.currency === "USD" ? money(state.balance) : `${(state.balance / 67428.2).toFixed(5)} BTC`) : "••••••••";
  return `${pageHeading(`Good morning, ${escapeHTML(state.user.name.split(" ")[0])} <span aria-hidden="true">✦</span>`, "Here’s what’s happening with your wallet today.")}
    <div class="dashboard-grid">
      <div class="dashboard-main">
        <section class="balance-card" aria-label="Wallet balance">
          <span class="balance-glow"></span>
          <div class="balance-top"><span class="balance-label"><span class="tiny-shield">⬡</span> TOTAL WALLET BALANCE</span>
            <label class="sr-only" for="currency-select">Account display currency</label>
            <select id="currency-select" class="currency-select" aria-label="Account display currency"><option value="USD" ${state.currency === "USD" ? "selected" : ""}>USD ▾</option><option value="BTC" ${state.currency === "BTC" ? "selected" : ""}>BTC ▾</option></select>
          </div>
          <div class="balance-number">${displayBalance}<button class="visibility-button" data-action="toggle-balance" aria-label="${state.balanceVisible ? "Hide" : "Show"} account balance">${state.balanceVisible ? "◉" : "◎"}</button></div>
          <div class="balance-meta">Available balance <span class="change-positive">↑ 4.28%</span> <span>this month</span></div>
          <div class="balance-bottom"><div class="button-group">          <button class="button button-gold" data-page="fund"><span class="button-icon">＋</span> Fund wallet</button><button class="button button-outline" data-action="withdraw"><span class="button-icon">↗</span> Withdraw</button></div><span class="balance-label">◈ &nbsp; Protected by Aurum Shield</span></div>
        </section>
        <div class="dashboard-grid">
          <section class="card section-card">
            <div class="section-head"><div><h2>Portfolio performance</h2><div class="chart-summary"><strong>${money(state.balance)}</strong><span>↗ 4.28%</span></div></div><select class="field-control" style="width:auto;min-height:29px;padding:5px 8px;font-size:9px" aria-label="Chart time period"><option>7 days</option><option>30 days</option><option>1 year</option></select></div>
            <div class="chart-wrap" role="img" aria-label="Portfolio value trending upward during the past seven days">
              <svg viewBox="0 0 620 120" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="chart-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#d5b36f" stop-opacity=".2"/><stop offset="1" stop-color="#d5b36f" stop-opacity="0"/></linearGradient></defs><path class="chart-gridline" d="M0 20H620M0 58H620M0 96H620"/><path class="chart-area" d="M0 92 C26 84 33 89 58 79 S92 73 114 83 S145 74 166 66 S200 72 222 59 S254 54 279 64 S315 50 339 45 S373 54 394 39 S428 48 451 34 S486 40 505 28 S538 37 558 17 S594 25 620 6 V120 H0Z"/><path class="chart-line" d="M0 92 C26 84 33 89 58 79 S92 73 114 83 S145 74 166 66 S200 72 222 59 S254 54 279 64 S315 50 339 45 S373 54 394 39 S428 48 451 34 S486 40 505 28 S538 37 558 17 S594 25 620 6"/><circle class="chart-point" cx="620" cy="6" r="4"/></svg>
            </div><div class="chart-labels"><span>Dec 22</span><span>Dec 23</span><span>Dec 24</span><span>Dec 25</span><span>Dec 26</span><span>Dec 27</span><span>Today</span></div>
          </section>
          <section class="card cashback-card"><div class="card-kicker"><span>Cashback balance</span><span class="card-symbol">✧</span></div><div class="cashback-amount">${money(state.cashback)}</div><p class="cashback-note">Ready to use on your next trade</p><button class="link-button" data-page="rewards" style="margin-top:13px">View rewards →</button></section>
        </div>
        <section class="card section-card"><div class="section-head"><h2>Recent activity</h2><button class="link-button" data-page="history">View all activity →</button></div><div class="activity-list">${activityRows(state.transactions, 4)}</div></section>
      </div>
      <aside class="dashboard-aside">
        <section class="card market-card"><div class="section-head"><h2>Market watch</h2><small>DEMO PRICES</small></div><div class="market-list">
          <div class="market-row"><span class="coin-icon">₿</span><span class="market-info"><strong>Bitcoin</strong><small>BTC · 24h</small></span><span class="market-right">$67,428<em>+2.41%</em></span></div>
          <div class="market-row"><span class="coin-icon eth">◆</span><span class="market-info"><strong>Ethereum</strong><small>ETH · 24h</small></span><span class="market-right">$3,521<em>+1.82%</em></span></div>
          <div class="market-row"><span class="coin-icon sol">◎</span><span class="market-info"><strong>Solana</strong><small>SOL · 24h</small></span><span class="market-right">$184.92<em>+4.08%</em></span></div>
        </div></section>
        <section class="card section-card"><div class="section-head"><h2>Your assets</h2><button class="link-button" data-action="assets">Manage</button></div><div class="asset-list">
          <div class="asset-row"><span class="coin-icon">₿</span><span class="asset-name"><strong>Bitcoin</strong><small>0.24618 BTC</small></span><span class="asset-price">$16,594</span><span class="asset-change">+2.41%</span></div>
          <div class="asset-row"><span class="coin-icon eth">◆</span><span class="asset-name"><strong>Ethereum</strong><small>1.850 ETH</small></span><span class="asset-price">$6,515</span><span class="asset-change">+1.82%</span></div>
          <div class="asset-row"><span class="coin-icon sol">◎</span><span class="asset-name"><strong>Solana</strong><small>8.490 SOL</small></span><span class="asset-price">$1,571</span><span class="asset-change">+4.08%</span></div>
        </div></section>
        <section class="card news-card"><div class="section-head"><h2>Crypto in focus</h2><small>MARKET BRIEF</small></div><div class="news-image" role="img" aria-label="Abstract golden Bitcoin market illustration"></div><span class="news-tag">Weekly outlook · 4 min read</span><h3>What to watch as digital assets close out the year</h3><p>Key market themes to keep in mind as you explore this week's crypto landscape.</p></section>
        <section class="card section-card"><div class="section-head"><h2>Quick navigation</h2></div><p class="cashback-note" style="line-height:1.7">Use the menu to browse your wallet: Home for balances, History for approvals, Fund to submit requests, Rewards for referrals, and Profile for security.</p></section>
        <section class="card section-card"><div class="section-head"><h2>Talk to a real person</h2></div><div class="support-links"><a class="social-button" href="https://wa.me/" target="_blank" rel="noreferrer"><span class="social-icon">◉</span> WhatsApp</a><a class="social-button" href="https://t.me/" target="_blank" rel="noreferrer"><span class="social-icon">➤</span> Telegram</a><a class="social-button" href="mailto:support@aurum.example"><span class="social-icon">✉</span> Email</a></div></section>
      </aside>
    </div>
    <p class="disclaimer">Aurum is a frontend demo. Balances, prices, transactions, and market content are illustrative and do not represent real funds or live market data.</p>`;
}

function historyPage() {
  const filtered = historyFilter === "All activity" ? state.transactions : state.transactions.filter(tx => tx.type.toLowerCase() === historyFilter.toLowerCase());
  return `<div class="content-width">${pageHeading("Activity & history", "Review your deposits, withdrawals, and wallet activity.")}
    <div class="card section-card"><div class="section-head"><h2>Transaction records</h2><button class="button button-light" data-action="export">↓ Export CSV</button></div>
      <div class="tabs" role="tablist" aria-label="Filter transaction history">${["All activity","Deposit","Withdrawal"].map(item => `<button class="tab-button ${historyFilter === item ? "active" : ""}" role="tab" aria-selected="${historyFilter === item}" data-filter="${item}">${item === "All activity" ? "All activity" : `${item}s`}</button>`).join("")}</div>
      <div class="activity-list">${activityRows(filtered)}</div>
      <p class="disclaimer" style="margin:17px 0 0">Pending transactions require administrator review in this demonstration. Status changes are recorded in the local activity log.</p>
    </div>
    <div class="page-columns" style="margin-top:17px">
      <section class="surface instruction-card"><h2>How transaction review works</h2><p>Keep track of each request while it moves through review.</p><ol class="instruction-steps">
        <li><span class="step-number">1</span><span><strong>Submit a request</strong>Review the amount, destination, and payment details before submitting.</span></li>
        <li><span class="step-number">2</span><span><strong>Pending administrator approval</strong>Deposits and withdrawals remain pending until an administrator reviews the details.</span></li>
        <li><span class="step-number">3</span><span><strong>Check your records</strong>Each request keeps a reference number and status in your transaction history.</span></li>
      </ol></section>
      <section class="surface instruction-card"><h2>Need help?</h2><p>Have your transaction reference ready when contacting support.</p><div class="detail-row"><span>Email support</span><strong>support@aurum.example</strong></div><div class="detail-row"><span>Typical response</span><strong>Within one business day</strong></div><button class="button button-light" data-action="support" style="margin-top:14px">Contact support</button></section>
    </div></div>`;
}

function fundPage() {
  return `<div class="content-width">${pageHeading("Fund your wallet", "Choose a payment method and follow the steps to add funds.", "WALLET MANAGEMENT")}
    <div class="page-columns">
      <section class="surface form-card"><h2>Make a deposit</h2><p>Submit a deposit request for review. Your funds are not credited until approved.</p>
        <form id="deposit-form">
          <div class="form-field"><label for="deposit-amount">Deposit amount</label><input class="field-control" id="deposit-amount" name="amount" type="number" min="10" max="100000" step="0.01" placeholder="Enter amount (min. $10)" required><small class="field-hint">Available for deposits: $10 – $100,000 USD</small></div>
          <div class="form-field"><label>Payment method</label><div class="method-options">
            <label class="method-option"><input type="radio" name="method" value="Bank transfer" checked><span>▤ &nbsp; Bank transfer</span></label>
            <label class="method-option"><input type="radio" name="method" value="Bitcoin"><span>₿ &nbsp; Bitcoin</span></label>
            <label class="method-option"><input type="radio" name="method" value="Ethereum"><span>◆ &nbsp; Ethereum</span></label>
          </div></div>
          <div class="form-field"><label for="deposit-reference">Payment reference <span style="color:#a0a8a3;font-weight:400">(optional)</span></label><input class="field-control" id="deposit-reference" name="reference" placeholder="Add a bank or blockchain reference"></div>
          <div class="notice-box"><strong>Before you submit:</strong> use only the payment information shown here. Deposits are reviewed manually and remain pending until approved. This demonstration does not process real payments.</div>
          ${state.settings.depositsEnabled ? `<button class="button button-dark" type="submit">Submit deposit request <span aria-hidden="true">→</span></button>` : `<div class="notice-box"><strong>Deposits are temporarily unavailable.</strong> Check back later or contact support.</div>`}
        </form>
      </section>
      <aside class="surface instruction-card"><h2>Deposit instructions</h2><p>Use the selected payment method and include the reference assigned to your request.</p>
        <ol class="instruction-steps">
          <li><span class="step-number">1</span><span><strong>Create a request</strong>Enter the amount and select your payment method.</span></li>
          <li><span class="step-number">2</span><span><strong>Send funds using verified details</strong>${escapeHTML(state.settings.depositInstructions)} Crypto: confirm the network and destination address before sending.</span></li>
          <li><span class="step-number">3</span><span><strong>Wait for approval</strong>Allow up to one business day for an administrator to verify your payment.</span></li>
          <li><span class="step-number">4</span><span><strong>Track your deposit</strong>Open History to see the request ID and its latest status.</span></li>
        </ol>
        <div class="notice-box" style="margin-top:18px"><strong>Important:</strong> Never send funds to an address from an unsolicited message. Aurum demo addresses and bank details are intentionally not provided.</div>
      </aside>
    </div>
    <section class="surface instruction-card" style="margin-top:17px"><div class="section-head"><h2>Withdraw funds</h2>${state.settings.withdrawalsEnabled ? `<button class="button button-light" data-action="withdraw">Create withdrawal</button>` : `<span class="status status-pending">Temporarily unavailable</span>`}</div><p style="margin:0">Withdrawal requests include the destination and remain pending until administrator approval. View existing requests in <button class="link-button" data-page="history">History</button>.</p></section>
  </div>`;
}

function rewardsPage() {
  const eligible = state.referrals.filter(ref => ref.transactionVerified && ref.rewardStatus === "Pending").reduce((sum, ref) => sum + ref.reward, 0);
  return `<div class="content-width">${pageHeading("Rewards that add up", "Share Aurum, earn eligible rewards, and keep track of your progress.", "REWARDS & REFERRALS")}
    <section class="reward-banner"><p class="eyebrow">INVITE · VERIFY · EARN</p><h2>Good things are better shared.</h2><p>Invite someone to Aurum. When their account is verified and they complete an eligible transaction, your referral reward can be reviewed.</p><button class="button button-gold" data-action="copy-referral">Copy your invite link <span aria-hidden="true">↗</span></button></section>
    <div class="reward-stats" style="margin:14px 0 17px"><section class="surface reward-stat"><span>Eligible referral rewards</span><strong>${money(eligible)}</strong></section><section class="surface reward-stat"><span>Friends invited</span><strong>${state.referrals.length.toString().padStart(2,"0")}</strong></section><section class="surface reward-stat"><span>Cashback available</span><strong>${money(state.cashback)}</strong></section></div>
    <div class="page-columns">
      <section class="surface instruction-card"><div class="section-head"><h2>Your referral link</h2><span class="status status-verified">Active</span></div><p>Share your personal invite link. Only verified, eligible activity can generate a commission.</p><div class="referral-box"><code id="referral-link">https://aurum.example/join/AM-4821</code><button class="button button-dark" data-action="copy-referral">Copy</button></div>
        <h2 style="margin-top:22px">How rewards work</h2><ul class="guideline-list" style="margin-top:13px">
          <li><span class="check">✓</span><span>Invite a new user with your personal referral link.</span></li>
          <li><span class="check">✓</span><span>Your friend completes registration and verifies their account.</span></li>
          <li><span class="check">✓</span><span>Eligible transactions are reviewed before commissions are calculated.</span></li>
          <li><span class="check">✓</span><span>Approved rewards appear in your records. Pending registrations do not earn commissions.</span></li>
        </ul></section>
      <section class="surface instruction-card"><div class="section-head"><h2>Your referrals</h2><small>STATUS & REWARDS</small></div>
        ${state.referrals.length ? state.referrals.map(ref => `<div class="activity-row"><span class="avatar" style="width:29px;height:29px;font-size:8px">${escapeHTML(ref.name.split(" ").map(n => n[0]).join(""))}</span><span class="activity-copy"><strong>${escapeHTML(ref.name)}</strong><small>Joined ${escapeHTML(ref.date)}</small><span class="status ${ref.transactionVerified ? "status-verified" : "status-pending"}">${ref.transactionVerified ? `Verified transaction · ${escapeHTML(ref.rewardStatus)}` : escapeHTML(ref.status)}</span></span><span class="activity-amount">${ref.transactionVerified ? money(ref.reward) : "—"}<small>${ref.transactionVerified ? "Eligible commission" : "Not yet eligible"}</small></span></div>`).join("") : `<div class="empty-state">No referrals yet. Share your invite link to get started.</div>`}
      </section>
    </div>
    <section class="surface instruction-card" style="margin-top:17px"><div class="section-head"><h2>Current offers</h2><span class="status status-pending">Demo promotion</span></div><p style="margin-bottom:0"><strong style="color:#444d47">Aurum welcome cashback</strong> — Earn up to 1% cashback on eligible activity. Rewards shown are illustrative; terms and eligibility are subject to review.</p></section>
  </div>`;
}

function profilePage() {
  return `<div class="content-width">${pageHeading("Your profile", "Manage your personal details, security, and active sessions.", "ACCOUNT SETTINGS")}
    <div class="profile-grid"><div class="surface settings-card">
      <div class="profile-header"><span class="avatar">${escapeHTML(state.user.name.split(" ").map(n => n[0]).join("").slice(0,2))}</span><span><h2>${escapeHTML(state.user.name)}</h2><p>${escapeHTML(state.user.email)}</p></span>${state.user.verified ? `<span class="status status-verified" style="margin-left:auto">Email verified</span>` : `<button class="button button-light" style="margin-left:auto" data-action="verify-email">Verify email</button>`}</div>
      <div class="section-head"><h2>Personal information</h2><button class="link-button" data-action="edit-profile">Edit details</button></div>
      <div class="detail-row"><span>Full name</span><strong>${escapeHTML(state.user.name)}</strong></div><div class="detail-row"><span>Email address</span><strong>${escapeHTML(state.user.email)}</strong></div><div class="detail-row"><span>Account type</span><strong>Personal</strong></div><div class="detail-row"><span>Verification</span><strong>KYC review required</strong></div>
      <h2 style="margin:20px 0 0">Security</h2>
      <div class="setting-row"><span class="setting-copy"><strong>Two-factor authentication</strong><small>Add another layer of protection to your account.</small></span><input class="toggle" type="checkbox" aria-label="Toggle two-factor authentication" data-action="two-factor"></div>
      <div class="setting-row"><span class="setting-copy"><strong>Login alerts</strong><small>Get notified when a new session is detected.</small></span><input class="toggle" type="checkbox" checked aria-label="Toggle login alerts"></div>
      <div class="setting-row"><span class="setting-copy"><strong>Password</strong><small>Last updated more than 90 days ago.</small></span><button class="button button-light" data-action="password">Update password</button></div>
      <div class="setting-row"><span class="setting-copy"><strong>Sign out</strong><small>End your current demo session on this device.</small></span><button class="button button-danger" data-action="logout">Sign out</button></div>
    </div>
    <aside class="surface settings-card"><div class="section-head"><h2>Active sessions</h2><span class="status status-verified">1 active</span></div><p>Review devices currently signed in to your account.</p>
      <div class="session-row"><span class="session-device">▣</span><span class="session-copy"><strong>This device · Linux</strong><small>Current session · Just now</small></span><span class="online-dot" aria-label="Online"></span></div>
      <div class="notice-box"><strong>Your security matters.</strong> Aurum is a frontend prototype. Passwords, identity documents, and login sessions are not sent to a secure authentication service.</div>
      <h2 style="margin:20px 0 9px">Navigation guide</h2><ul class="guideline-list">
        <li><span class="check">1</span><span><strong>Home</strong>View your balance, assets, and recent activity.</span></li><li><span class="check">2</span><span><strong>History</strong>Track deposits, withdrawals, and their approval status.</span></li><li><span class="check">3</span><span><strong>Fund</strong>Submit a deposit request or start a withdrawal.</span></li><li><span class="check">4</span><span><strong>Rewards</strong>Share a referral link and monitor eligible rewards.</span></li>
      </ul></aside></div>
    <div class="notice-box" style="margin-top:15px">To access the administrator demo, triple-click the Aurum shield logo in the upper-left corner. Admin controls are for demonstration only.</div>
  </div>`;
}

function adminPage() {
  const pending = state.transactions.filter(tx => tx.status === "Pending");
  const total = state.transactions.reduce((sum, tx) => sum + (tx.currency === "BTC" ? tx.amount * 67428.2 : tx.currency === "ETH" ? tx.amount * 3521.64 : tx.amount), 0);
  return `<div class="content-width">${pageHeading("Administrator console", "Review requests and monitor demo account activity.", "RESTRICTED · DEMO ADMIN")}
    <div class="admin-notice"><strong>Prototype only.</strong> This simulated admin console is not protected by server-side authorization. Changes are stored in this browser only; do not use it to manage real funds.</div>
    <div class="admin-kpis"><section class="surface admin-kpi"><span>Registered users</span><strong>1,284</strong></section><section class="surface admin-kpi"><span>Pending requests</span><strong>${pending.length}</strong></section><section class="surface admin-kpi"><span>Recorded activity</span><strong>${state.transactions.length}</strong></section><section class="surface admin-kpi"><span>Demo transaction volume</span><strong>${money(total)}</strong></section></div>
    <section class="surface section-card"><div class="section-head"><h2>Deposit & withdrawal review</h2><small>ALL REQUESTS REQUIRE MANUAL REVIEW</small></div>
      ${pending.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Reference</th><th>Type / details</th><th>Amount</th><th>Submitted</th><th>Status</th><th>Review</th></tr></thead><tbody>${pending.map(tx => `<tr><td>${escapeHTML(tx.id)}</td><td><span class="table-main">${escapeHTML(tx.type)}<small>${escapeHTML(tx.detail)}</small></span></td><td class="table-amount">${amountFor(tx, "USD")}</td><td>${escapeHTML(tx.date)}</td><td><span class="status status-pending">Pending</span></td><td><div class="admin-action-row"><button class="button button-light" data-review="${escapeHTML(tx.id)}" data-result="Approved">Approve</button><button class="button button-danger" data-review="${escapeHTML(tx.id)}" data-result="Rejected">Reject</button></div></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-state">No pending requests. New deposit or withdrawal requests will appear here.</div>`}
    </section>
    <div class="page-columns" style="margin-top:17px">
      <section class="surface instruction-card"><div class="section-head"><h2>Demo users</h2><small>REGISTERED ACCOUNTS</small></div><div class="table-wrap"><table class="data-table" style="min-width:400px"><thead><tr><th>User</th><th>Verification</th><th>Balance</th></tr></thead><tbody><tr><td><span class="table-main">${escapeHTML(state.user.name)}<small>${escapeHTML(state.user.email)}</small></span></td><td><span class="status ${state.user.verified ? "status-verified" : "status-pending"}">${state.user.verified ? "Verified" : "Review"}</span></td><td>${money(state.balance)}</td></tr><tr><td><span class="table-main">Jamie Rivera<small>jamie.r@email.com</small></span></td><td><span class="status status-pending">Review</span></td><td>$4,210.00</td></tr></tbody></table></div>
        <h2 style="margin-top:21px">Manual balance adjustment</h2><form id="adjust-form"><div class="form-field" style="margin-top:12px"><label for="adjust-amount">Amount in USD</label><input class="field-control" id="adjust-amount" name="amount" type="number" min=".01" step=".01" required placeholder="Enter amount"></div><div class="form-field"><label for="adjust-reason">Reason for audit record</label><input class="field-control" id="adjust-reason" name="reason" required placeholder="Required: explain this adjustment"></div><div class="button-group"><button type="submit" class="button button-dark">Credit demo balance</button><button type="button" class="button button-danger" data-action="deduct">Debit demo balance</button></div></form>
      </section>
      <section class="surface instruction-card"><div class="section-head"><h2>Announcements</h2><small>USER-FACING</small></div><form class="notice-compose" id="announcement-form"><label class="sr-only" for="announcement">New announcement</label><textarea class="field-control" id="announcement" name="message" maxlength="220" required placeholder="Write a short announcement..."></textarea><button type="submit" class="button button-dark" style="justify-self:start">Publish announcement</button></form><div style="margin-top:15px">${state.announcements.slice(0,3).map(message => `<div class="notice-box" style="margin:8px 0">${escapeHTML(message)}</div>`).join("")}</div><h2 style="margin:20px 0 9px">Audit log</h2>${state.audit.slice(0,4).map(entry => `<div class="detail-row"><span>${escapeHTML(entry.action)}<br><small>${escapeHTML(entry.date)} · ${escapeHTML(entry.actor)}</small></span><strong>${escapeHTML(entry.ref)}</strong></div>`).join("")}</section>
    </div>
    <section class="surface instruction-card" style="margin-top:17px"><div class="section-head"><h2>Website & payment settings</h2><small>LOCAL DEMO SETTINGS</small></div><form id="settings-form">
      <div class="setting-row"><label class="setting-copy" for="deposits-enabled"><strong>Accept deposit requests</strong><small>Allow users to submit new deposit requests.</small></label><input class="toggle" id="deposits-enabled" name="depositsEnabled" type="checkbox" ${state.settings.depositsEnabled ? "checked" : ""}></div>
      <div class="setting-row"><label class="setting-copy" for="withdrawals-enabled"><strong>Accept withdrawal requests</strong><small>Allow users to submit new withdrawal requests.</small></label><input class="toggle" id="withdrawals-enabled" name="withdrawalsEnabled" type="checkbox" ${state.settings.withdrawalsEnabled ? "checked" : ""}></div>
      <div class="form-field" style="margin-top:13px"><label for="default-currency">Default display currency</label><select class="field-control" id="default-currency" name="displayCurrency"><option value="USD" ${state.settings.displayCurrency === "USD" ? "selected" : ""}>USD</option><option value="BTC" ${state.settings.displayCurrency === "BTC" ? "selected" : ""}>BTC</option></select></div>
      <div class="form-field"><label for="deposit-instructions">Deposit payment guidance</label><textarea class="field-control" id="deposit-instructions" name="depositInstructions" maxlength="250" required>${escapeHTML(state.settings.depositInstructions)}</textarea><small class="field-hint">Shown to users. Do not enter live banking credentials or wallet keys in this local demo.</small></div>
      <button class="button button-dark" type="submit">Save website settings</button>
    </form></section>
    <section class="surface instruction-card" style="margin-top:17px"><div class="section-head"><h2>Referral commission review</h2><small>VERIFIED TRANSACTIONS ONLY</small></div>
      ${state.referrals.length ? state.referrals.map((ref, index) => `<div class="activity-row"><span class="avatar" style="width:29px;height:29px;font-size:8px">${escapeHTML(ref.name.split(" ").map(n => n[0]).join(""))}</span><span class="activity-copy"><strong>${escapeHTML(ref.name)}</strong><small>${escapeHTML(ref.status)} · ${ref.transactionVerified ? "Qualifying transaction verified" : "No qualifying transaction verified"}</small><span class="status ${ref.rewardStatus === "Approved" ? "status-approved" : ref.rewardStatus === "Rejected" ? "status-rejected" : ref.transactionVerified ? "status-pending" : "status-pending"}">${escapeHTML(ref.transactionVerified ? ref.rewardStatus : "Awaiting verified transaction")}</span></span><span class="activity-amount">${ref.transactionVerified ? money(ref.reward) : "—"}<small>${ref.transactionVerified ? "Potential commission" : "Not eligible"}</small></span>${ref.transactionVerified && ref.rewardStatus === "Pending" ? `<span class="admin-action-row"><button class="button button-light" data-referral-review="${index}" data-result="Approved">Approve</button><button class="button button-danger" data-referral-review="${index}" data-result="Rejected">Reject</button></span>` : ""}</div>`).join("") : `<div class="empty-state">No referrals to review.</div>`}
    </section>
    <p class="disclaimer">All figures, users, reviews, settings, and reports on this screen are sample data. A production financial platform needs verified identities, a secure backend, authorization, and immutable audit logging.</p>
  </div>`;
}

function render() {
  updateNavigation();
  const pages = { home: homePage, history: historyPage, fund: fundPage, rewards: rewardsPage, profile: profilePage, admin: adminPage };
  root.innerHTML = (pages[state.page] || homePage)();
  root.focus({ preventScroll: true });
}

function escapeHTML(text) {
  return String(text).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function toast(message) {
  const item = document.createElement("div");
  item.className = "toast";
  item.textContent = message;
  document.querySelector("#toast-region").append(item);
  window.setTimeout(() => {
    item.classList.add("exit");
    window.setTimeout(() => item.remove(), 300);
  }, 3200);
}

function setPage(page) {
  if (page === "admin" && !state.admin) {
    openAuth("admin");
    return;
  }
  state.page = page;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function recordAudit(action, ref) {
  state.audit.unshift({ date: new Date().toLocaleString(), action, actor: state.admin ? "Aurum Admin" : state.user.name, ref });
  saveState();
}

function openModal(title, subtitle, body, options = {}) {
  modalLayer.innerHTML = `<section class="modal ${options.wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-labelledby="modal-title"><button class="modal-close" data-action="close-modal" aria-label="Close dialog">×</button><h2 id="modal-title">${title}</h2><p>${subtitle}</p>${body}</section>`;
  modalLayer.hidden = false;
  modalLayer.querySelector(".modal-close").focus();
  document.body.style.overflow = "hidden";
}

function closeModal() {
  modalLayer.hidden = true;
  modalLayer.innerHTML = "";
  document.body.style.overflow = "";
}

function openAuth(mode = "login") {
  authMode = mode;
  const admin = mode === "admin";
  const tabs = admin ? "" : `<div class="modal-switch"><button class="${mode === "login" ? "active" : ""}" data-auth-mode="login">Sign in</button><button class="${mode === "register" ? "active" : ""}" data-auth-mode="register">Create account</button><button class="${mode === "recover" ? "active" : ""}" data-auth-mode="recover">Forgot password?</button></div>`;
  const title = admin ? "Administrator sign in" : mode === "register" ? "Create your account" : mode === "recover" ? "Reset your password" : "Welcome back";
  const subtitle = admin ? "Use the demo admin button to preview the restricted console." : mode === "register" ? "Get started with your Aurum demo wallet." : mode === "recover" ? "Enter your email and we’ll simulate a reset link." : "Sign in to your Aurum demo wallet.";
  const fields = mode === "recover" ? `<div class="form-field"><label for="auth-email">Email address</label><input class="field-control" id="auth-email" type="email" required placeholder="you@example.com"></div>` : `${mode === "register" ? `<div class="form-field"><label for="auth-name">Full name</label><input class="field-control" id="auth-name" required placeholder="Your name"></div>` : ""}<div class="form-field"><label for="auth-email">Email address</label><input class="field-control" id="auth-email" type="email" required value="${mode === "login" ? escapeHTML(state.user.email) : ""}" placeholder="you@example.com"></div><div class="form-field"><label for="auth-password">Password</label><input class="field-control" id="auth-password" type="password" minlength="8" required placeholder="At least 8 characters"></div>`;
  const body = `${tabs}<form id="auth-form">${fields}<button class="button button-dark" style="width:100%" type="submit">${admin ? "Sign in to admin demo" : mode === "register" ? "Create demo account" : mode === "recover" ? "Send reset instructions" : "Sign in"} <span aria-hidden="true">→</span></button></form>${admin ? `<p class="modal-footnote">This client-side demo has no real authentication or privileged backend. Admin mode is available for interface preview only.</p><button class="button button-light" style="width:100%;margin-top:10px" data-action="demo-admin">Continue as demo administrator</button>` : `<p class="modal-footnote">Demo only. Do not enter a real password. This prototype does not securely authenticate users or send email.</p>`}`;
  openModal(title, subtitle, body);
}

function openWithdraw() {
  if (!state.settings.withdrawalsEnabled) {
    toast("Withdrawals are temporarily unavailable.");
    return;
  }
  openModal("Request a withdrawal", "Enter the amount and destination. Your request will remain pending until reviewed.", `<form id="withdraw-form"><div class="form-field"><label for="withdraw-amount">Amount (USD)</label><input class="field-control" id="withdraw-amount" name="amount" type="number" min="10" max="${state.balance.toFixed(2)}" step=".01" required placeholder="Minimum $10"></div><div class="form-field"><label for="withdraw-method">Asset / network</label><select class="field-control" id="withdraw-method" name="method"><option>Bitcoin (BTC)</option><option>Ethereum (ERC-20)</option><option>Bank transfer (USD)</option></select></div><div class="form-field"><label for="withdraw-address">Destination details</label><input class="field-control" id="withdraw-address" name="address" required minlength="8" placeholder="Wallet address or bank details"></div><div class="notice-box"><strong>Review carefully:</strong> destination details cannot be changed after submission. This demo does not send or receive real funds.</div><button class="button button-dark" type="submit">Submit withdrawal request</button></form>`);
}

function newTransaction(tx) {
  state.transactions.unshift(tx);
  recordAudit(`${tx.type} request submitted`, tx.id);
  saveState();
}

function submitDeposit(form) {
  if (!state.settings.depositsEnabled) {
    toast("Deposits are temporarily unavailable.");
    return;
  }
  const data = new FormData(form);
  const amount = Number(data.get("amount"));
  if (!Number.isFinite(amount) || amount < 10 || amount > 100000) {
    toast("Enter a deposit amount between $10 and $100,000.");
    return;
  }
  const method = String(data.get("method"));
  const detail = method === "Bank transfer" ? `Bank transfer${data.get("reference") ? ` · Ref ${data.get("reference")}` : ""}` : `${method} network${data.get("reference") ? ` · Ref ${data.get("reference")}` : ""}`;
  const id = `AU-${Math.floor(1050 + Math.random() * 8999)}`;
  newTransaction({ id, type: "Deposit", detail, amount, currency: "USD", date: new Date().toLocaleString(), status: "Pending", direction: "in" });
  toast(`Deposit request ${id} submitted for admin approval.`);
  setPage("history");
}

function submitWithdrawal(form) {
  if (!state.settings.withdrawalsEnabled) {
    toast("Withdrawals are temporarily unavailable.");
    closeModal();
    return;
  }
  const data = new FormData(form);
  const amount = Number(data.get("amount"));
  const address = String(data.get("address")).trim();
  if (!Number.isFinite(amount) || amount < 10 || amount > state.balance || address.length < 8) {
    toast("Check the withdrawal amount and destination details.");
    return;
  }
  const method = String(data.get("method"));
  const id = `AU-${Math.floor(1050 + Math.random() * 8999)}`;
  newTransaction({ id, type: "Withdrawal", detail: `${method} · ${address}`, amount, currency: "USD", date: new Date().toLocaleString(), status: "Pending", direction: "out" });
  closeModal();
  toast(`Withdrawal request ${id} submitted for admin approval.`);
  setPage("history");
}

function reviewRequest(id, result) {
  const tx = state.transactions.find(item => item.id === id);
  if (!tx || tx.status !== "Pending") {
    toast("This request is no longer pending.");
    return;
  }
  if (result === "Approved" && tx.type === "Withdrawal" && tx.amount > state.balance) {
    toast("Insufficient available demo balance to approve this withdrawal.");
    return;
  }
  if (result === "Approved" && tx.type === "Deposit") state.balance += tx.amount;
  if (result === "Approved" && tx.type === "Withdrawal") state.balance -= tx.amount;
  tx.status = result;
  recordAudit(`${tx.type} request ${result.toLowerCase()}`, tx.id);
  saveState();
  toast(`${tx.type} ${result.toLowerCase()} and added to the audit log.`);
  render();
}

function reviewReferral(index, result) {
  const referral = state.referrals[index];
  if (!referral || !referral.transactionVerified || referral.rewardStatus !== "Pending") {
    toast("Only pending referrals with verified qualifying transactions can earn commissions.");
    return;
  }
  referral.rewardStatus = result;
  if (result === "Approved") {
    state.cashback += referral.reward;
    state.transactions.unshift({
      id: `RW-${Date.now().toString().slice(-6)}`,
      type: "Referral Reward",
      detail: `Verified referral commission · ${referral.name}`,
      amount: referral.reward,
      currency: "USD",
      date: new Date().toLocaleString(),
      status: "Completed",
      direction: "in",
    });
  }
  recordAudit(`Referral commission ${result.toLowerCase()}: ${referral.name}`, `REF-${index + 1}`);
  toast(`Referral commission ${result.toLowerCase()}.`);
  render();
}

function exportCSV() {
  const rows = [["Reference", "Type", "Details", "Amount", "Currency", "Date", "Status"], ...state.transactions.map(tx => [tx.id, tx.type, tx.detail, tx.amount, tx.currency, tx.date, tx.status])];
  const csv = rows.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(",")).join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  link.download = "aurum-demo-transactions.csv";
  link.click();
  URL.revokeObjectURL(link.href);
  toast("Transaction history exported as CSV.");
}

function addActivityPopup() {
  if (state.page !== "home") return;
  const names = ["Jordan P.", "Samira L.", "Noah K.", "Avery C.", "Morgan T."];
  const earning = Math.random() >= .5;
  const type = earning ? "earned a reward" : "made a withdrawal";
  const el = document.createElement("div");
  el.className = "activity-pop";
  el.innerHTML = `<span class="pop-icon">${earning ? "✧" : "↗"}</span><span class="pop-copy"><strong>${names[Math.floor(Math.random() * names.length)]}</strong> just ${type}<small>Illustrative activity · ${money(earning ? 8 + Math.random() * 240 : 120 + Math.random() * 2800)}</small></span>`;
  document.body.append(el);
  window.setTimeout(() => el.remove(), 6500);
}

document.addEventListener("click", event => {
  const target = event.target.closest("[data-page], [data-action], [data-filter], [data-auth-mode], [data-review], [data-referral-review]");
  if (!target) return;
  if (target.dataset.page) { setPage(target.dataset.page); return; }
  if (target.dataset.filter) { historyFilter = target.dataset.filter; render(); return; }
  if (target.dataset.authMode) { openAuth(target.dataset.authMode); return; }
  if (target.dataset.review) { reviewRequest(target.dataset.review, target.dataset.result); return; }
  if (target.dataset.referralReview !== undefined) { reviewReferral(Number(target.dataset.referralReview), target.dataset.result); return; }
  const action = target.dataset.action;
  if (action === "toggle-balance") { state.balanceVisible = !state.balanceVisible; render(); }
  if (action === "withdraw") openWithdraw();
  if (action === "close-modal") closeModal();
  if (action === "demo-admin") { state.admin = true; closeModal(); setPage("admin"); toast("Demo administrator access enabled."); }
  if (action === "copy-referral") {
    const link = "https://aurum.example/join/AM-4821";
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(link).then(() => toast("Your referral link was copied."), () => toast(`Your referral link: ${link}`));
    else toast(`Your referral link: ${link}`);
  }
  if (action === "support") openModal("How can we help?", "Choose a channel to reach our customer support team.", `<div class="support-links"><a class="social-button" href="https://wa.me/" target="_blank" rel="noreferrer"><span class="social-icon">◉</span> WhatsApp</a><a class="social-button" href="https://t.me/" target="_blank" rel="noreferrer"><span class="social-icon">➤</span> Telegram</a><a class="social-button" href="mailto:support@aurum.example"><span class="social-icon">✉</span> Email</a></div><p class="modal-footnote">For transaction questions, include your request reference. Links are examples and may not reach a staffed support team.</p>`);
  if (action === "notifications") openModal("Notifications", "Your latest wallet updates.", `<div class="notice-box"><strong>Deposit pending review</strong><br>Your bank transfer request is waiting for administrator approval.</div>${state.announcements.map(msg => `<div class="notice-box">${escapeHTML(msg)}</div>`).join("")}<p class="modal-footnote">Notifications shown here are local demo content.</p>`);
  if (action === "export") exportCSV();
  if (action === "assets") toast("Asset management is a visual demo; balances cannot be traded.");
  if (action === "password") openModal("Update password", "Password management is disabled in this frontend demo.", `<div class="notice-box">For your safety, do not enter a real password. A production wallet needs a secure identity provider and server-side password handling.</div><button class="button button-dark" data-action="close-modal">Got it</button>`);
  if (action === "edit-profile") openModal("Edit personal details", "Update your demo profile information.", `<form id="profile-form"><div class="form-field"><label for="profile-name">Full name</label><input class="field-control" id="profile-name" name="name" required value="${escapeHTML(state.user.name)}"></div><div class="form-field"><label for="profile-email">Email address</label><input class="field-control" id="profile-email" name="email" type="email" required value="${escapeHTML(state.user.email)}"></div><button class="button button-dark">Save profile</button></form>`);
  if (action === "verify-email") {
    state.user.verified = true;
    saveState();
    render();
    toast("Demo email verified. No email was sent.");
  }
  if (action === "logout") { state.admin = false; openAuth("login"); toast("Demo session signed out."); }
  if (action === "deduct") {
    const form = document.querySelector("#adjust-form");
    if (!form.reportValidity()) return;
    const amount = Number(new FormData(form).get("amount"));
    const reason = String(new FormData(form).get("reason")).trim();
    if (amount > state.balance) { toast("Adjustment exceeds the available demo balance."); return; }
    const id = `AD-${Date.now().toString().slice(-6)}`;
    state.balance -= amount;
    state.transactions.unshift({ id, type: "Adjustment", detail: `Admin debit · ${reason}`, amount, currency: "USD", date: new Date().toLocaleString(), status: "Completed", direction: "out" });
    recordAudit(`Balance debit: ${money(amount)} — ${reason}`, id);
    toast("Demo balance debit recorded in the audit log.");
    render();
  }
});

document.addEventListener("submit", event => {
  const form = event.target;
  if (form.id === "deposit-form") { event.preventDefault(); submitDeposit(form); }
  if (form.id === "withdraw-form") { event.preventDefault(); submitWithdrawal(form); }
  if (form.id === "auth-form") {
    event.preventDefault();
    if (authMode === "admin") { toast("Use “Continue as demo administrator” to preview the admin console."); return; }
    if (authMode === "recover") { closeModal(); toast("Password reset instructions simulated; no email was sent."); return; }
    const email = form.querySelector("#auth-email").value.trim();
    if (authMode === "register") {
      const name = form.querySelector("#auth-name").value.trim();
      state.user = { name, email, verified: false };
      saveState();
      closeModal();
      render();
      toast("Demo account created. Email verification is simulated.");
    } else {
      closeModal();
      toast("Demo sign-in complete. No credentials were sent to a server.");
    }
  }
  if (form.id === "profile-form") {
    event.preventDefault();
    const data = new FormData(form);
    state.user.name = String(data.get("name")).trim();
    state.user.email = String(data.get("email")).trim();
    saveState();
    closeModal();
    render();
    toast("Demo profile updated.");
  }
  if (form.id === "adjust-form") {
    event.preventDefault();
    const data = new FormData(form);
    const amount = Number(data.get("amount"));
    const reason = String(data.get("reason")).trim();
    if (amount <= 0 || !reason) { toast("Provide a valid amount and audit reason."); return; }
    const id = `AD-${Date.now().toString().slice(-6)}`;
    state.balance += amount;
    state.transactions.unshift({ id, type: "Adjustment", detail: `Admin credit · ${reason}`, amount, currency: "USD", date: new Date().toLocaleString(), status: "Completed", direction: "in" });
    recordAudit(`Balance credit: ${money(amount)} — ${reason}`, id);
    form.reset();
    toast("Demo balance credit recorded in the audit log.");
    render();
  }
  if (form.id === "announcement-form") {
    event.preventDefault();
    const message = String(new FormData(form).get("message")).trim();
    if (!message) return;
    state.announcements.unshift(message);
    recordAudit("Published user announcement", `AN-${Date.now().toString().slice(-6)}`);
    render();
    toast("Announcement published in the demo.");
  }
  if (form.id === "settings-form") {
    event.preventDefault();
    const data = new FormData(form);
    state.settings = {
      depositsEnabled: data.has("depositsEnabled"),
      withdrawalsEnabled: data.has("withdrawalsEnabled"),
      displayCurrency: String(data.get("displayCurrency")),
      depositInstructions: String(data.get("depositInstructions")).trim(),
    };
    recordAudit("Updated website and payment settings", `SET-${Date.now().toString().slice(-6)}`);
    render();
    toast("Demo website settings saved.");
  }
});

document.addEventListener("change", event => {
  if (event.target.id === "currency-select") {
    state.currency = event.target.value;
    render();
  }
  if (event.target.matches('[data-action="two-factor"]')) toast(event.target.checked ? "Two-factor setting enabled in this demo." : "Two-factor setting disabled in this demo.");
});

document.querySelector("#brand").addEventListener("click", event => {
  event.preventDefault();
  const now = Date.now();
  brandClicks = brandClicks.filter(timestamp => now - timestamp < 1200);
  brandClicks.push(now);
  if (brandClicks.length >= 3) {
    brandClicks = [];
    openAuth("admin");
  } else if (state.page !== "home") setPage("home");
});

modalLayer.addEventListener("click", event => {
  if (event.target === modalLayer) closeModal();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !modalLayer.hidden) closeModal();
});

render();
window.setTimeout(addActivityPopup, 2800);
window.setInterval(addActivityPopup, 18000);
