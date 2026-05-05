const APP_KEYS = {
  users: "fluxo360.users.v1",
  active: "fluxo360.active.v1"
};

const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL"
});

const compactNumber = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 1
});

const state = {
  authMode: "login",
  pendingLogin: null,
  currentUser: null,
  cryptoKey: null,
  data: null,
  view: "dashboard",
  charts: {},
  search: "",
  currencyRates: {
    USD: 0.19,
    EUR: 0.17,
    GBP: 0.15,
    ARS: 166
  }
};

const els = {};

document.addEventListener("DOMContentLoaded", init);

async function init() {
  cacheElements();
  setAuthMode("login");
  bindEvents();
  setTodayDefaults();
  updateOnlineStatus();
  await registerServiceWorker();
  await tryRestoreSession();
}

function cacheElements() {
  document.querySelectorAll("[id]").forEach((el) => {
    els[el.id] = el;
  });
}

function bindEvents() {
  document.querySelectorAll("[data-auth-mode]").forEach((button) => {
    button.addEventListener("click", () => setAuthMode(button.dataset.authMode));
  });

  els.authForm.addEventListener("submit", handleAuthSubmit);
  els.demoLogin.addEventListener("click", handleDemoLogin);
  els.logoutButton.addEventListener("click", logout);
  els.menuButton.addEventListener("click", openSidebar);
  els.sidebarBackdrop.addEventListener("click", closeSidebar);
  els.quickAddButton.addEventListener("click", () => {
    setView("transactions");
    setTimeout(() => els.transactionAmount.focus(), 80);
  });
  els.lockButton.addEventListener("click", lockDevice);

  document.querySelectorAll("[data-view], [data-view-jump]").forEach((button) => {
    button.addEventListener("click", () => {
      setView(button.dataset.view || button.dataset.viewJump);
      closeSidebar();
    });
  });

  els.globalSearch.addEventListener("input", () => {
    state.search = els.globalSearch.value.trim().toLowerCase();
    renderTransactions();
    renderRecentTransactions();
    renderReports();
  });

  els.transactionForm.addEventListener("submit", handleTransactionSubmit);
  els.cancelTransactionEdit.addEventListener("click", resetTransactionForm);
  document.querySelectorAll("input[name='transactionType']").forEach((radio) => {
    radio.addEventListener("change", refreshCategorySelects);
  });
  ["filterType", "filterCategory", "filterDate", "filterMin"].forEach((id) => {
    els[id].addEventListener("input", renderTransactions);
  });
  els.clearFilters.addEventListener("click", clearTransactionFilters);

  els.goalForm.addEventListener("submit", handleGoalSubmit);
  els.accountForm.addEventListener("submit", handleAccountSubmit);
  els.simulateSync.addEventListener("click", simulateBankSync);
  els.statementUpload.addEventListener("change", handleStatementUpload);

  ["reportStart", "reportEnd", "reportCategory", "reportMethod"].forEach((id) => {
    els[id].addEventListener("input", renderReports);
  });
  els.exportCsv.addEventListener("click", exportReportCsv);
  els.exportPdf.addEventListener("click", exportReportPdf);

  els.twoFaToggle.addEventListener("change", updateSecuritySettings);
  els.notifyEmail.addEventListener("input", debounce(updateSecuritySettings, 450));
  els.notifySms.addEventListener("input", debounce(updateSecuritySettings, 450));
  els.enablePush.addEventListener("click", enablePushNotifications);
  els.remoteLock.addEventListener("click", lockDevice);
  els.currentRole.addEventListener("change", updateRole);
  els.addMember.addEventListener("click", addMember);

  els.investmentForm.addEventListener("submit", handleInvestmentSubmit);
  els.currencyAmount.addEventListener("input", renderCurrencyConverter);
  els.currencyTarget.addEventListener("change", renderCurrencyConverter);
  document.querySelectorAll("[data-partner]").forEach((button) => {
    button.addEventListener("click", () => connectPartner(button.dataset.partner));
  });
  els.supportForm.addEventListener("submit", handleSupportSubmit);

  window.addEventListener("resize", debounce(renderCharts, 150));
  window.addEventListener("online", updateOnlineStatus);
  window.addEventListener("offline", updateOnlineStatus);
}

function setTodayDefaults() {
  const today = toISO(new Date());
  els.transactionDate.value = today;
  els.goalStart.value = today;
  els.goalEnd.value = toISO(addMonths(new Date(), 1));
  const start = startOfMonth(new Date());
  els.reportStart.value = toISO(start);
  els.reportEnd.value = today;
  els.filterDate.value = monthKey(new Date());
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("sw.js");
  } catch (error) {
    console.warn("Service worker indisponivel", error);
  }
}

async function tryRestoreSession() {
  const activeEmail = localStorage.getItem(APP_KEYS.active);
  if (!activeEmail) {
    showAuth();
    return;
  }
  const users = getUsers();
  const user = users.find((item) => item.email === activeEmail);
  if (!user || user.locked) {
    localStorage.removeItem(APP_KEYS.active);
    showAuth();
    return;
  }
  showAuth();
}

function showAuth() {
  els.authScreen.classList.remove("is-hidden");
  els.appShell.classList.add("is-hidden");
}

function showApp() {
  els.authScreen.classList.add("is-hidden");
  els.appShell.classList.remove("is-hidden");
}

function setAuthMode(mode) {
  state.authMode = mode;
  state.pendingLogin = null;
  els.twoFaLabel.classList.add("is-hidden");
  els.twoFaHint.classList.add("is-hidden");
  els.twoFaCode.required = false;
  document.querySelectorAll("[data-auth-mode]").forEach((button) => {
    button.classList.toggle("active", button.dataset.authMode === mode);
  });
  els.authName.parentElement.classList.toggle("is-hidden", mode !== "register");
  els.authPassword.autocomplete = mode === "register" ? "new-password" : "current-password";
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  const email = els.authEmail.value.trim().toLowerCase();
  const password = els.authPassword.value;
  const name = els.authName.value.trim();
  if (state.pendingLogin) {
    await confirmTwoFactor();
    return;
  }
  if (state.authMode === "register") {
    await registerUser(email, password, name || email.split("@")[0]);
    return;
  }
  await loginUser(email, password);
}

async function handleDemoLogin() {
  const email = "demo@fluxo360.local";
  const password = "demo123";
  const users = getUsers();
  const existing = users.find((user) => user.email === email);
  if (existing?.locked) {
    saveUsers(users.filter((user) => user.email !== email));
    await registerUser(email, password, "Demo", { silent: true, demo: true });
    return;
  }
  if (!existing) {
    await registerUser(email, password, "Demo", { silent: true, demo: true });
    return;
  }
  els.authEmail.value = email;
  els.authPassword.value = password;
  await loginUser(email, password);
}

async function registerUser(email, password, name, options = {}) {
  if (!email || password.length < 6) {
    toast("Informe email e senha com pelo menos 6 caracteres.", "bad");
    return;
  }
  const users = getUsers();
  if (users.some((user) => user.email === email)) {
    toast("Este email ja possui conta.", "bad");
    return;
  }
  const authSalt = randomBase64(16);
  const dataSalt = randomBase64(16);
  const passwordHash = await derivePasswordHash(password, authSalt);
  const cryptoKey = await deriveDataKey(password, dataSalt);
  const initialData = createDefaultData(name, options.demo);
  const encrypted = await encryptData(initialData, cryptoKey);
  const user = {
    id: uid(),
    email,
    name,
    authSalt,
    dataSalt,
    passwordHash,
    role: "admin",
    twoFA: false,
    locked: false,
    data: encrypted,
    createdAt: new Date().toISOString()
  };
  users.push(user);
  saveUsers(users);
  if (!options.silent) {
    toast("Conta criada com sucesso.", "good");
  }
  await establishSession(user, cryptoKey, initialData);
}

async function loginUser(email, password) {
  const user = getUsers().find((item) => item.email === email);
  if (!user) {
    toast("Conta nao encontrada.", "bad");
    return;
  }
  if (user.locked) {
    toast("Acesso bloqueado remotamente.", "bad");
    return;
  }
  const hash = await derivePasswordHash(password, user.authSalt);
  if (hash !== user.passwordHash) {
    toast("Senha invalida.", "bad");
    return;
  }
  const cryptoKey = await deriveDataKey(password, user.dataSalt);
  if (user.twoFA) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    state.pendingLogin = { user, cryptoKey, code };
    els.twoFaLabel.classList.remove("is-hidden");
    els.twoFaHint.textContent = `Codigo temporario: ${code}`;
    els.twoFaHint.classList.remove("is-hidden");
    els.twoFaCode.required = true;
    els.twoFaCode.focus();
    return;
  }
  const data = await decryptData(user.data, cryptoKey);
  await establishSession(user, cryptoKey, data);
}

async function confirmTwoFactor() {
  const value = els.twoFaCode.value.trim();
  if (value !== state.pendingLogin.code) {
    toast("Codigo 2FA invalido.", "bad");
    return;
  }
  const data = await decryptData(state.pendingLogin.user.data, state.pendingLogin.cryptoKey);
  await establishSession(state.pendingLogin.user, state.pendingLogin.cryptoKey, data);
  state.pendingLogin = null;
  els.twoFaCode.value = "";
}

async function establishSession(user, cryptoKey, data) {
  state.currentUser = user;
  state.cryptoKey = cryptoKey;
  state.data = normalizeData(data);
  localStorage.setItem(APP_KEYS.active, user.email);
  await ensureRecurringTransactions();
  showApp();
  hydrateForms();
  renderAll();
  toast("Sessao iniciada.", "good");
}

function logout() {
  localStorage.removeItem(APP_KEYS.active);
  state.currentUser = null;
  state.cryptoKey = null;
  state.data = null;
  showAuth();
}

function getUsers() {
  try {
    return JSON.parse(localStorage.getItem(APP_KEYS.users) || "[]");
  } catch {
    return [];
  }
}

function saveUsers(users) {
  localStorage.setItem(APP_KEYS.users, JSON.stringify(users));
}

async function saveState() {
  if (!state.currentUser || !state.cryptoKey || !state.data) return;
  const users = getUsers();
  const index = users.findIndex((user) => user.id === state.currentUser.id);
  if (index === -1) return;
  users[index] = {
    ...users[index],
    name: state.currentUser.name,
    role: state.data.settings.role,
    twoFA: state.data.settings.twoFA,
    locked: state.data.settings.remoteLocked,
    data: await encryptData(state.data, state.cryptoKey),
    updatedAt: new Date().toISOString()
  };
  state.currentUser = users[index];
  saveUsers(users);
}

function createDefaultData(name, demo = false) {
  const today = new Date();
  const currentMonth = startOfMonth(today);
  const previousMonth = addMonths(currentMonth, -1);
  const twoMonths = addMonths(currentMonth, -2);
  const sample = demo ? [
    tx("income", 9300, "Salario", currentMonth, 1, "Transferencia", "Recebimento mensal", false, "monthly"),
    tx("income", 1850, "Freelance", currentMonth, 3, "Pix", "Projeto avulso", false, "none"),
    tx("expense", 1240, "Alimentacao", currentMonth, 2, "Cartao de credito", "Mercado e refeicoes", false, "none"),
    tx("expense", 520, "Transporte", currentMonth, 4, "Cartao de debito", "Combustivel e aplicativo", false, "none"),
    tx("expense", 350, "Lazer", currentMonth, 4, "Cartao de credito", "Cinema e streaming", false, "none"),
    tx("expense", 890, "Moradia", currentMonth, 5, "Boleto", "Condominio", true, "monthly"),
    tx("expense", 410, "Saude", currentMonth, 6, "Pix", "Farmacia", true, "none"),
    tx("income", 8800, "Salario", previousMonth, 1, "Transferencia", "Recebimento mensal", false, "none"),
    tx("expense", 1320, "Alimentacao", previousMonth, 8, "Cartao de credito", "Mercado", false, "none"),
    tx("expense", 670, "Transporte", previousMonth, 11, "Cartao de debito", "Transporte", false, "none"),
    tx("income", 8600, "Salario", twoMonths, 1, "Transferencia", "Recebimento mensal", false, "none"),
    tx("expense", 1450, "Alimentacao", twoMonths, 9, "Cartao de credito", "Mercado", false, "none"),
    tx("expense", 740, "Transporte", twoMonths, 13, "Cartao de debito", "Transporte", false, "none")
  ] : [];

  return {
    version: 1,
    settings: {
      ownerName: name,
      role: "admin",
      twoFA: false,
      remoteLocked: false,
      notifications: {
        push: false,
        email: "",
        sms: ""
      },
      budgets: {
        Alimentacao: 1500,
        Transporte: 800,
        Lazer: 500,
        Moradia: 1800
      }
    },
    categories: {
      income: ["Salario", "Freelance", "Investimentos", "Reembolso"],
      expense: ["Alimentacao", "Transporte", "Lazer", "Moradia", "Saude", "Educacao", "Assinaturas"]
    },
    transactions: sample,
    goals: demo ? [
      {
        id: uid(),
        title: "Economizar 20% da receita",
        type: "save",
        category: "Geral",
        target: 2200,
        current: 1740,
        startDate: toISO(currentMonth),
        endDate: toISO(endOfMonth(currentMonth)),
        createdAt: new Date().toISOString()
      },
      {
        id: uid(),
        title: "Reduzir alimentacao",
        type: "reduce",
        category: "Alimentacao",
        target: 1400,
        current: 0,
        startDate: toISO(currentMonth),
        endDate: toISO(endOfMonth(currentMonth)),
        createdAt: new Date().toISOString()
      },
      {
        id: uid(),
        title: "Reserva anual",
        type: "save",
        category: "Geral",
        target: 18000,
        current: 6900,
        startDate: `${today.getFullYear()}-01-01`,
        endDate: `${today.getFullYear()}-12-31`,
        createdAt: new Date().toISOString()
      }
    ] : [],
    accounts: demo ? [
      {
        id: uid(),
        kind: "bank",
        bank: "Banco Verde",
        number: "0001 / 23890-4",
        balance: 8420,
        limit: 0,
        autoSync: true,
        lastSync: new Date().toISOString()
      },
      {
        id: uid(),
        kind: "credit",
        bank: "Cartao Azul",
        number: "final 4812",
        balance: -2140,
        limit: 9000,
        autoSync: false,
        lastSync: null
      }
    ] : [],
    members: demo ? [
      { id: uid(), name: "Ana Martins", email: "ana@empresa.com", role: "viewer" },
      { id: uid(), name: "Bruno Lima", email: "bruno@empresa.com", role: "editor" }
    ] : [],
    investments: demo ? [
      { id: uid(), name: "Tesouro Selic", amount: 5200, returnPct: 1.1 },
      { id: uid(), name: "Fundo DI", amount: 3100, returnPct: 0.8 },
      { id: uid(), name: "Acoes BR", amount: 2400, returnPct: 3.4 }
    ] : [],
    tickets: [],
    integrations: []
  };
}

function tx(type, amount, category, monthDate, day, method, description, pending, recurrence) {
  const date = new Date(monthDate);
  date.setDate(day);
  const id = uid();
  return {
    id,
    type,
    amount,
    category,
    date: toISO(date),
    method,
    description,
    pending,
    recurrence,
    seriesId: recurrence && recurrence !== "none" ? id : null,
    recurrenceSource: recurrence && recurrence !== "none",
    createdAt: new Date().toISOString()
  };
}

function normalizeData(data) {
  const fallback = createDefaultData("Usuario");
  return {
    ...fallback,
    ...data,
    settings: { ...fallback.settings, ...(data.settings || {}) },
    categories: {
      income: data.categories?.income || fallback.categories.income,
      expense: data.categories?.expense || fallback.categories.expense
    },
    transactions: data.transactions || [],
    goals: data.goals || [],
    accounts: data.accounts || [],
    members: data.members || [],
    investments: data.investments || [],
    tickets: data.tickets || [],
    integrations: data.integrations || []
  };
}

async function ensureRecurringTransactions() {
  const data = state.data;
  const horizon = addMonths(new Date(), 3);
  let changed = false;
  const sources = data.transactions.filter((item) => item.recurrenceSource && item.recurrence !== "none");
  for (const source of sources) {
    const seriesId = source.seriesId || source.id;
    source.seriesId = seriesId;
    let latest = data.transactions
      .filter((item) => item.seriesId === seriesId)
      .map((item) => parseDate(item.date))
      .sort((a, b) => b - a)[0] || parseDate(source.date);
    let next = addByRecurrence(latest, source.recurrence);
    let guard = 0;
    while (next <= horizon && guard < 30) {
      const date = toISO(next);
      const exists = data.transactions.some((item) => item.seriesId === seriesId && item.date === date);
      if (!exists) {
        data.transactions.push({
          ...source,
          id: uid(),
          date,
          pending: true,
          recurrenceSource: false,
          createdAt: new Date().toISOString()
        });
        changed = true;
      }
      latest = next;
      next = addByRecurrence(latest, source.recurrence);
      guard += 1;
    }
  }
  if (changed) await saveState();
}

function hydrateForms() {
  refreshCategorySelects();
  refreshAccountSelects();
  els.twoFaToggle.checked = state.data.settings.twoFA;
  els.notifyEmail.value = state.data.settings.notifications.email || "";
  els.notifySms.value = state.data.settings.notifications.sms || "";
  els.currentRole.value = state.data.settings.role || "admin";
}

function renderAll() {
  renderShell();
  renderDashboard();
  renderTransactions();
  renderGoals();
  renderReports();
  renderAccounts();
  renderSecurity();
  renderExtras();
  renderHelp();
  renderCurrencyConverter();
  applyPermissions();
}

function renderShell() {
  const name = state.data.settings.ownerName || state.currentUser.name || "Usuario";
  els.profileInitial.textContent = name.trim().charAt(0).toUpperCase() || "F";
  els.profileRole.textContent = roleLabel(state.data.settings.role);
  updatePageHeader();
  updateActiveNav();
}

function renderDashboard() {
  const stats = computeStats();
  els.incomeTotal.textContent = money.format(stats.monthIncome);
  els.expenseTotal.textContent = money.format(stats.monthExpense);
  els.currentBalance.textContent = money.format(stats.currentBalance);
  els.projectedBalance.textContent = `Projetado: ${money.format(stats.projectedBalance)}`;
  els.pendingCount.textContent = String(stats.pendingCount);
  els.pendingAmount.textContent = `${money.format(stats.pendingAmount)} em aberto`;
  els.incomeTrend.textContent = `${formatTrend(stats.incomeTrend)} vs mes anterior`;
  els.expenseTrend.textContent = `${formatTrend(stats.expenseTrend)} vs mes anterior`;
  renderAlerts(stats);
  renderGoalSummary();
  renderRecentTransactions();
  renderCharts();
}

function computeStats() {
  const now = new Date();
  const current = monthKey(now);
  const previous = monthKey(addMonths(now, -1));
  const monthTx = state.data.transactions.filter((item) => monthKey(parseDate(item.date)) === current);
  const previousTx = state.data.transactions.filter((item) => monthKey(parseDate(item.date)) === previous);
  const monthIncome = sum(monthTx.filter(isIncome), "amount");
  const monthExpense = sum(monthTx.filter(isExpense), "amount");
  const previousIncome = sum(previousTx.filter(isIncome), "amount");
  const previousExpense = sum(previousTx.filter(isExpense), "amount");
  const accountBalance = sum(state.data.accounts, "balance");
  const allSettled = state.data.transactions.filter((item) => !item.pending);
  const cashMovement = sum(allSettled.filter(isIncome), "amount") - sum(allSettled.filter(isExpense), "amount");
  const pending = state.data.transactions.filter((item) => item.pending);
  const pendingIncome = sum(pending.filter(isIncome), "amount");
  const pendingExpense = sum(pending.filter(isExpense), "amount");
  const currentBalance = accountBalance + cashMovement;
  return {
    monthIncome,
    monthExpense,
    currentBalance,
    projectedBalance: currentBalance + pendingIncome - pendingExpense,
    pendingCount: pending.length,
    pendingAmount: pendingIncome + pendingExpense,
    incomeTrend: pctChange(monthIncome, previousIncome),
    expenseTrend: pctChange(monthExpense, previousExpense)
  };
}

function renderCharts() {
  if (!state.data) return;
  drawCashflowChart(els.cashflowChart, Number(els.dashboardPeriod.value || 6));
  drawCategoryChart(els.categoryChart);
  drawReportChart(els.reportChart, getReportTransactions());
  drawInvestmentChart(els.investmentChart);
}

function drawCashflowChart(canvas, monthsCount) {
  const chart = prepareCanvas(canvas);
  if (!chart) return;
  const { ctx, width, height } = chart;
  ctx.clearRect(0, 0, width, height);
  const months = getRecentMonths(monthsCount);
  const rows = months.map((date) => {
    const key = monthKey(date);
    const txs = state.data.transactions.filter((item) => monthKey(parseDate(item.date)) === key);
    return {
      label: date.toLocaleDateString("pt-BR", { month: "short" }).replace(".", ""),
      income: sum(txs.filter(isIncome), "amount"),
      expense: sum(txs.filter(isExpense), "amount")
    };
  });
  let balance = 0;
  rows.forEach((row) => {
    balance += row.income - row.expense;
    row.balance = balance;
  });
  const pad = 34;
  const chartH = height - pad * 2;
  const max = Math.max(1, ...rows.flatMap((row) => [row.income, row.expense, Math.abs(row.balance)]));
  const groupW = (width - pad * 2) / rows.length;
  ctx.strokeStyle = "#dfe8e5";
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i += 1) {
    const y = pad + (chartH / 3) * i;
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(width - pad, y);
    ctx.stroke();
  }
  rows.forEach((row, index) => {
    const x = pad + index * groupW + groupW * 0.18;
    const barW = Math.max(8, groupW * 0.2);
    const incomeH = (row.income / max) * chartH;
    const expenseH = (row.expense / max) * chartH;
    roundRect(ctx, x, height - pad - incomeH, barW, incomeH, 5, "#00b894");
    roundRect(ctx, x + barW + 4, height - pad - expenseH, barW, expenseH, 5, "#e85d4f");
    ctx.fillStyle = "#64726f";
    ctx.font = "12px system-ui";
    ctx.textAlign = "center";
    ctx.fillText(row.label, pad + index * groupW + groupW / 2, height - 8);
  });
  ctx.beginPath();
  rows.forEach((row, index) => {
    const x = pad + index * groupW + groupW / 2;
    const y = height - pad - (Math.max(0, row.balance) / max) * chartH;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = "#2e6ee8";
  ctx.lineWidth = 3;
  ctx.stroke();
}

function drawCategoryChart(canvas) {
  const chart = prepareCanvas(canvas);
  if (!chart) return;
  const { ctx, width, height } = chart;
  ctx.clearRect(0, 0, width, height);
  const current = monthKey(new Date());
  const expenses = state.data.transactions.filter((item) => isExpense(item) && monthKey(parseDate(item.date)) === current);
  const grouped = groupBySum(expenses, "category");
  const entries = Object.entries(grouped).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const total = sum(entries.map(([, value]) => ({ amount: value })), "amount");
  const colors = ["#00b894", "#2e6ee8", "#e85d4f", "#d9921e", "#6d7cff", "#00a3a3"];
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) * 0.34;
  let start = -Math.PI / 2;
  if (!entries.length) {
    roundRect(ctx, cx - radius, cy - radius, radius * 2, radius * 2, radius, "#dfe8e5");
  }
  entries.forEach(([label, value], index) => {
    const slice = (value / total) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, start, start + slice);
    ctx.closePath();
    ctx.fillStyle = colors[index % colors.length];
    ctx.fill();
    start += slice;
  });
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.58, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.fillStyle = "#16211f";
  ctx.font = "700 18px system-ui";
  ctx.textAlign = "center";
  ctx.fillText(money.format(total), cx, cy + 6);
  els.categoryLegend.innerHTML = entries.map(([label, value], index) => `
    <div class="legend-item">
      <span><i class="legend-dot" style="background:${colors[index % colors.length]}"></i> ${escapeHtml(label)}</span>
      <strong>${money.format(value)}</strong>
    </div>
  `).join("") || `<div class="legend-item"><span>Nenhuma despesa no mes</span><strong>${money.format(0)}</strong></div>`;
}

function drawReportChart(canvas, transactions) {
  const chart = prepareCanvas(canvas);
  if (!chart) return;
  const { ctx, width, height } = chart;
  ctx.clearRect(0, 0, width, height);
  const months = getMonthsBetween(els.reportStart.value, els.reportEnd.value);
  const rows = months.map((date) => {
    const key = monthKey(date);
    const txs = transactions.filter((item) => monthKey(parseDate(item.date)) === key);
    return {
      label: date.toLocaleDateString("pt-BR", { month: "short" }).replace(".", ""),
      income: sum(txs.filter(isIncome), "amount"),
      expense: sum(txs.filter(isExpense), "amount")
    };
  });
  const pad = 32;
  const chartH = height - pad * 2;
  const max = Math.max(1, ...rows.flatMap((row) => [row.income, row.expense]));
  const groupW = (width - pad * 2) / Math.max(1, rows.length);
  rows.forEach((row, index) => {
    const baseX = pad + index * groupW + groupW * 0.2;
    const barW = Math.max(8, groupW * 0.22);
    const incomeH = (row.income / max) * chartH;
    const expenseH = (row.expense / max) * chartH;
    roundRect(ctx, baseX, height - pad - incomeH, barW, incomeH, 5, "#00b894");
    roundRect(ctx, baseX + barW + 5, height - pad - expenseH, barW, expenseH, 5, "#e85d4f");
    ctx.fillStyle = "#64726f";
    ctx.font = "12px system-ui";
    ctx.textAlign = "center";
    ctx.fillText(row.label, pad + index * groupW + groupW / 2, height - 8);
  });
}

function drawInvestmentChart(canvas) {
  const chart = prepareCanvas(canvas);
  if (!chart) return;
  const { ctx, width, height } = chart;
  ctx.clearRect(0, 0, width, height);
  const investments = state.data.investments;
  const max = Math.max(1, ...investments.map((item) => item.amount));
  const pad = 28;
  const barH = Math.max(20, (height - pad * 2) / Math.max(1, investments.length) - 10);
  investments.forEach((item, index) => {
    const y = pad + index * (barH + 12);
    const w = ((width - pad * 2) * item.amount) / max;
    roundRect(ctx, pad, y, w, barH, 6, item.returnPct >= 0 ? "#2e6ee8" : "#e85d4f");
    ctx.fillStyle = "#16211f";
    ctx.font = "700 12px system-ui";
    ctx.textAlign = "left";
    ctx.fillText(item.name, pad, y - 5);
    ctx.textAlign = "right";
    ctx.fillText(money.format(item.amount), width - pad, y + barH - 5);
  });
}

function prepareCanvas(canvas) {
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(280, rect.width);
  const height = Math.max(190, Number(canvas.getAttribute("height") || 220));
  canvas.width = Math.floor(width * ratio);
  canvas.height = Math.floor(height * ratio);
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { ctx, width, height };
}

function roundRect(ctx, x, y, width, height, radius, color) {
  const h = Math.max(0, height);
  const r = Math.min(radius, Math.abs(width) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + h - r);
  ctx.quadraticCurveTo(x + width, y + h, x + width - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function renderAlerts(stats) {
  const alerts = [];
  if (stats.pendingCount) {
    alerts.push({ tone: "danger", title: `${stats.pendingCount} transacoes pendentes`, meta: money.format(stats.pendingAmount) });
  }
  for (const [category, limit] of Object.entries(state.data.settings.budgets || {})) {
    const spent = monthlyCategoryExpense(category);
    if (spent > limit) {
      alerts.push({ tone: "danger", title: `${category} acima do limite`, meta: `${money.format(spent)} / ${money.format(limit)}` });
    } else if (spent > limit * 0.85) {
      alerts.push({ tone: "", title: `${category} perto do limite`, meta: `${money.format(spent)} / ${money.format(limit)}` });
    }
  }
  getGoalStatuses().forEach((goal) => {
    if (goal.progress >= 100) alerts.push({ tone: "good", title: `Meta atingida: ${goal.title}`, meta: `${Math.round(goal.progress)}%` });
    else if (daysUntil(goal.endDate) <= 5) alerts.push({ tone: "", title: `Prazo proximo: ${goal.title}`, meta: `${daysUntil(goal.endDate)} dias` });
  });
  els.alertList.innerHTML = alerts.slice(0, 5).map((alert) => `
    <div class="alert-item ${alert.tone}">
      <div>
        <strong>${escapeHtml(alert.title)}</strong>
        <small>${escapeHtml(alert.meta)}</small>
      </div>
    </div>
  `).join("") || `<div class="alert-item good"><div><strong>Tudo em dia</strong><small>Nenhum alerta critico</small></div></div>`;
}

function renderGoalSummary() {
  const goals = getGoalStatuses().slice(0, 3);
  els.goalSummary.innerHTML = goals.map(goalCard).join("") || emptyState("Nenhuma meta cadastrada");
}

function renderGoals() {
  const goals = getGoalStatuses();
  els.goalList.innerHTML = goals.map(goalCard).join("") || emptyState("Crie sua primeira meta financeira");
}

function goalCard(goal) {
  return `
    <div class="goal-item">
      <div class="goal-top">
        <div>
          <strong>${escapeHtml(goal.title)}</strong>
          <div class="goal-meta">
            <span>${escapeHtml(goal.category)}</span>
            <span>${formatDate(goal.startDate)} - ${formatDate(goal.endDate)}</span>
          </div>
        </div>
        <span class="pill">${Math.round(goal.progress)}%</span>
      </div>
      <div class="progress-track">
        <span class="progress-bar" style="width:${Math.min(goal.progress, 100)}%"></span>
      </div>
      <small>${money.format(goal.current)} de ${money.format(goal.target)}</small>
    </div>
  `;
}

function getGoalStatuses() {
  return state.data.goals.map((goal) => {
    let current = Number(goal.current || 0);
    if (goal.type === "reduce" && goal.category) {
      current = monthlyCategoryExpense(goal.category);
    } else if (goal.type === "save" && goal.title.toLowerCase().includes("receita")) {
      const currentMonthTx = state.data.transactions.filter((item) => monthKey(parseDate(item.date)) === monthKey(new Date()));
      current = Math.max(0, sum(currentMonthTx.filter(isIncome), "amount") - sum(currentMonthTx.filter(isExpense), "amount"));
    }
    const progress = goal.type === "reduce"
      ? Math.max(0, Math.min(100, ((goal.target - current) / goal.target) * 100))
      : Math.max(0, (current / Math.max(1, goal.target)) * 100);
    return { ...goal, current, progress };
  }).sort((a, b) => parseDate(a.endDate) - parseDate(b.endDate));
}

function renderRecentTransactions() {
  const recent = getFilteredTransactions()
    .slice(0, 6);
  els.recentTransactions.innerHTML = recent.map(transactionRow).join("") || emptyState("Nenhuma transacao recente");
  bindTransactionActions(els.recentTransactions);
}

function renderTransactions() {
  const transactions = getFilteredTransactions();
  els.transactionList.innerHTML = transactions.map(transactionRow).join("") || emptyState("Nenhuma transacao encontrada");
  bindTransactionActions(els.transactionList);
}

function getFilteredTransactions() {
  const type = els.filterType?.value || "all";
  const category = els.filterCategory?.value || "all";
  const filterMonth = els.filterDate?.value || "";
  const min = parseCurrency(els.filterMin?.value || "");
  const search = state.search;
  return state.data.transactions
    .filter((item) => type === "all" || item.type === type)
    .filter((item) => category === "all" || item.category === category)
    .filter((item) => !filterMonth || monthKey(parseDate(item.date)) === filterMonth)
    .filter((item) => !min || item.amount >= min)
    .filter((item) => {
      if (!search) return true;
      return [item.category, item.description, item.method, item.type].some((value) => String(value).toLowerCase().includes(search));
    })
    .sort((a, b) => parseDate(b.date) - parseDate(a.date));
}

function transactionRow(item) {
  const sign = item.type === "income" ? "" : "-";
  return `
    <div class="transaction-shell" data-id="${item.id}">
      <div class="transaction-actions">
        <button class="edit" type="button" data-action="edit">Editar</button>
        <button class="delete" type="button" data-action="delete">Excluir</button>
      </div>
      <article class="transaction-item">
        <div class="transaction-title">
          <strong>${escapeHtml(item.description)}</strong>
          <small>${escapeHtml(item.category)} · ${escapeHtml(item.method)}</small>
        </div>
        <span class="amount ${item.type}">${sign}${money.format(item.amount)}</span>
        <time datetime="${item.date}">${formatDate(item.date)}</time>
        <span class="pill ${item.pending ? "pending" : ""}">${item.pending ? "Pendente" : typeLabel(item.type)}</span>
      </article>
    </div>
  `;
}

function bindTransactionActions(container) {
  container.querySelectorAll(".transaction-shell").forEach((row) => {
    const id = row.dataset.id;
    row.querySelector("[data-action='edit']").addEventListener("click", () => editTransaction(id));
    row.querySelector("[data-action='delete']").addEventListener("click", () => deleteTransaction(id));
    let startX = 0;
    let startY = 0;
    row.addEventListener("touchstart", (event) => {
      startX = event.touches[0].clientX;
      startY = event.touches[0].clientY;
    }, { passive: true });
    row.addEventListener("touchend", (event) => {
      const touch = event.changedTouches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (Math.abs(dx) > 58 && Math.abs(dx) > Math.abs(dy)) {
        row.classList.toggle("is-swiped", dx < 0);
      }
    }, { passive: true });
  });
}

async function handleTransactionSubmit(event) {
  event.preventDefault();
  if (!canEdit()) return toast("Seu perfil permite apenas visualizacao.", "bad");
  const type = document.querySelector("input[name='transactionType']:checked").value;
  const newCategory = els.newCategory.value.trim();
  const category = newCategory || els.transactionCategory.value;
  if (newCategory && !state.data.categories[type].includes(newCategory)) {
    state.data.categories[type].push(newCategory);
  }
  const amount = parseCurrency(els.transactionAmount.value);
  if (!amount || amount <= 0) {
    toast("Informe um valor valido.", "bad");
    return;
  }
  const id = els.transactionId.value || uid();
  const existing = state.data.transactions.find((item) => item.id === id);
  const transaction = {
    id,
    type,
    amount,
    category,
    date: els.transactionDate.value,
    method: els.transactionMethod.value,
    recurrence: els.transactionRecurrence.value,
    accountId: els.transactionAccount.value,
    pending: els.transactionPending.checked,
    description: els.transactionDescription.value.trim(),
    seriesId: existing?.seriesId || (els.transactionRecurrence.value !== "none" ? id : null),
    recurrenceSource: els.transactionRecurrence.value !== "none" && (!existing || existing.recurrenceSource),
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  if (type === "expense") {
    const limit = state.data.settings.budgets[category];
    if (limit && monthlyCategoryExpense(category, id) + amount > limit) {
      toast(`${category} ultrapassou o limite definido.`, "warn");
    }
  }
  if (existing) {
    Object.assign(existing, transaction);
  } else {
    state.data.transactions.push(transaction);
  }
  await ensureRecurringTransactions();
  await saveState();
  resetTransactionForm();
  refreshCategorySelects();
  renderAll();
  toast("Transacao salva com sucesso.", "good");
}

function editTransaction(id) {
  if (!canEdit()) return toast("Seu perfil permite apenas visualizacao.", "bad");
  const item = state.data.transactions.find((transaction) => transaction.id === id);
  if (!item) return;
  setView("transactions");
  els.transactionId.value = item.id;
  document.querySelector(`input[name='transactionType'][value='${item.type}']`).checked = true;
  refreshCategorySelects();
  els.transactionAmount.value = String(item.amount).replace(".", ",");
  els.transactionCategory.value = item.category;
  els.transactionDate.value = item.date;
  els.transactionMethod.value = item.method;
  els.transactionRecurrence.value = item.recurrence || "none";
  els.transactionAccount.value = item.accountId || "";
  els.transactionPending.checked = item.pending;
  els.transactionDescription.value = item.description;
  els.transactionFormTitle.textContent = "Editar transacao";
  els.cancelTransactionEdit.classList.remove("is-hidden");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function deleteTransaction(id) {
  if (!canEdit()) return toast("Seu perfil permite apenas visualizacao.", "bad");
  state.data.transactions = state.data.transactions.filter((item) => item.id !== id);
  await saveState();
  renderAll();
  toast("Transacao excluida.", "good");
}

function resetTransactionForm() {
  els.transactionForm.reset();
  els.transactionId.value = "";
  els.transactionDate.value = toISO(new Date());
  els.transactionFormTitle.textContent = "Nova transacao";
  els.cancelTransactionEdit.classList.add("is-hidden");
  document.querySelector("input[name='transactionType'][value='income']").checked = true;
  refreshCategorySelects();
}

function clearTransactionFilters() {
  els.filterType.value = "all";
  els.filterCategory.value = "all";
  els.filterDate.value = "";
  els.filterMin.value = "";
  renderTransactions();
}

async function handleGoalSubmit(event) {
  event.preventDefault();
  if (!canEdit()) return toast("Seu perfil permite apenas visualizacao.", "bad");
  const id = els.goalId.value || uid();
  const goal = {
    id,
    title: els.goalTitle.value.trim(),
    type: els.goalType.value,
    category: els.goalCategory.value,
    target: parseCurrency(els.goalTarget.value),
    current: parseCurrency(els.goalCurrent.value),
    startDate: els.goalStart.value,
    endDate: els.goalEnd.value,
    createdAt: new Date().toISOString()
  };
  const existing = state.data.goals.find((item) => item.id === id);
  if (existing) Object.assign(existing, goal);
  else state.data.goals.push(goal);
  await saveState();
  els.goalForm.reset();
  setTodayDefaults();
  renderAll();
  toast("Meta salva.", "good");
}

async function handleAccountSubmit(event) {
  event.preventDefault();
  if (!canEdit()) return toast("Seu perfil permite apenas visualizacao.", "bad");
  const id = els.accountId.value || uid();
  const account = {
    id,
    kind: els.accountKind.value,
    bank: els.accountBank.value.trim(),
    number: els.accountNumber.value.trim(),
    balance: parseCurrency(els.accountBalance.value),
    limit: parseCurrency(els.accountLimit.value),
    autoSync: els.accountAutoSync.checked,
    lastSync: els.accountAutoSync.checked ? new Date().toISOString() : null
  };
  const existing = state.data.accounts.find((item) => item.id === id);
  if (existing) Object.assign(existing, account);
  else state.data.accounts.push(account);
  await saveState();
  els.accountForm.reset();
  refreshAccountSelects();
  renderAll();
  toast("Conta salva.", "good");
}

function renderAccounts() {
  els.accountList.innerHTML = state.data.accounts.map((account) => `
    <article class="account-card">
      <div class="goal-top">
        <div>
          <strong>${escapeHtml(account.bank)}</strong>
          <div class="account-meta">
            <span>${accountKindLabel(account.kind)}</span>
            <span>${escapeHtml(account.number)}</span>
          </div>
        </div>
        <span class="pill">${account.autoSync ? "Auto" : "Manual"}</span>
      </div>
      <strong>${money.format(account.balance)}</strong>
      <small>${account.limit ? `Limite ${money.format(account.limit)}` : "Sem limite cadastrado"}</small>
      <small>${account.lastSync ? `Ultima sinc. ${formatDateTime(account.lastSync)}` : "Sem sincronizacao"}</small>
    </article>
  `).join("") || emptyState("Nenhuma conta cadastrada");
}

async function simulateBankSync() {
  if (!canEdit()) return toast("Seu perfil permite apenas visualizacao.", "bad");
  const synced = state.data.accounts.filter((item) => item.autoSync);
  synced.forEach((account) => {
    account.lastSync = new Date().toISOString();
    account.balance += Math.round((Math.random() * 180 - 50) * 100) / 100;
  });
  await saveState();
  renderAll();
  els.syncStatus.textContent = synced.length ? `${synced.length} conta(s) sincronizada(s).` : "Nenhuma conta com sincronizacao automatica.";
}

async function handleStatementUpload(event) {
  if (!canEdit()) return toast("Seu perfil permite apenas visualizacao.", "bad");
  const file = event.target.files[0];
  if (!file) return;
  if (file.name.toLowerCase().endsWith(".pdf")) {
    els.syncStatus.textContent = `PDF recebido: ${file.name}.`;
    toast("Extrato PDF armazenado para conciliacao.", "good");
    return;
  }
  const text = await file.text();
  const rows = parseCsv(text);
  let imported = 0;
  rows.forEach((row) => {
    const [date, type, amount, category, method, description] = row;
    if (!date || !amount) return;
    const cleanType = String(type || "").toLowerCase().includes("rece") || Number(amount) > 0 ? "income" : "expense";
    const value = Math.abs(parseCurrency(String(amount)));
    state.data.transactions.push({
      id: uid(),
      type: cleanType,
      amount: value,
      category: category || (cleanType === "income" ? "Reembolso" : "Outros"),
      date: normalizeCsvDate(date),
      method: method || "Extrato",
      description: description || `Importado de ${file.name}`,
      recurrence: "none",
      accountId: "",
      pending: false,
      createdAt: new Date().toISOString()
    });
    imported += 1;
  });
  await saveState();
  refreshCategorySelects();
  renderAll();
  els.syncStatus.textContent = `${imported} transacao(oes) importada(s).`;
  toast("Extrato conciliado.", "good");
}

function parseCsv(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/).map((cell) => cell.replace(/^"|"$/g, "").trim()))
    .filter((row, index) => index > 0 || !row[0]?.toLowerCase().includes("data"));
}

function normalizeCsvDate(value) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const match = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (match) return `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  return toISO(new Date());
}

function renderReports() {
  const transactions = getReportTransactions();
  const income = sum(transactions.filter(isIncome), "amount");
  const expense = sum(transactions.filter(isExpense), "amount");
  const balance = income - expense;
  els.reportSummary.innerHTML = [
    ["Receitas", money.format(income)],
    ["Despesas", money.format(expense)],
    ["Saldo", money.format(balance)],
    ["Transacoes", String(transactions.length)]
  ].map(([label, value]) => `<div class="summary-item"><span>${label}</span><strong>${value}</strong></div>`).join("");
  els.reportTable.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Data</th>
          <th>Tipo</th>
          <th>Categoria</th>
          <th>Pagamento</th>
          <th>Descricao</th>
          <th>Valor</th>
        </tr>
      </thead>
      <tbody>
        ${transactions.map((item) => `
          <tr>
            <td>${formatDate(item.date)}</td>
            <td>${typeLabel(item.type)}</td>
            <td>${escapeHtml(item.category)}</td>
            <td>${escapeHtml(item.method)}</td>
            <td>${escapeHtml(item.description)}</td>
            <td>${money.format(item.amount)}</td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
  els.goalReport.innerHTML = getGoalStatuses().map(goalCard).join("") || emptyState("Nenhuma meta no periodo");
  drawReportChart(els.reportChart, transactions);
}

function getReportTransactions() {
  if (!state.data) return [];
  const start = els.reportStart.value ? parseDate(els.reportStart.value) : new Date("1970-01-01");
  const end = els.reportEnd.value ? parseDate(els.reportEnd.value) : new Date("2999-12-31");
  const category = els.reportCategory.value || "all";
  const method = els.reportMethod.value || "all";
  return state.data.transactions
    .filter((item) => {
      const date = parseDate(item.date);
      return date >= start && date <= end;
    })
    .filter((item) => category === "all" || item.category === category)
    .filter((item) => method === "all" || item.method === method)
    .filter((item) => {
      if (!state.search) return true;
      return [item.category, item.description, item.method].some((value) => String(value).toLowerCase().includes(state.search));
    })
    .sort((a, b) => parseDate(a.date) - parseDate(b.date));
}

function exportReportCsv() {
  const transactions = getReportTransactions();
  const header = ["data", "tipo", "categoria", "pagamento", "descricao", "valor"];
  const rows = transactions.map((item) => [
    item.date,
    typeLabel(item.type),
    item.category,
    item.method,
    item.description,
    item.amount
  ]);
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");
  downloadFile(`relatorio-fluxo360-${toISO(new Date())}.csv`, csv, "text/csv;charset=utf-8");
}

function exportReportPdf() {
  const transactions = getReportTransactions();
  const win = window.open("", "_blank");
  if (!win) {
    toast("Permita pop-ups para gerar PDF.", "warn");
    return;
  }
  const income = sum(transactions.filter(isIncome), "amount");
  const expense = sum(transactions.filter(isExpense), "amount");
  win.document.write(`
    <!doctype html>
    <html>
      <head>
        <title>Relatorio Fluxo360</title>
        <style>
          body { font-family: Arial, sans-serif; color: #16211f; padding: 28px; }
          h1 { margin: 0 0 8px; }
          .summary { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin: 18px 0; }
          .box { border: 1px solid #dfe8e5; padding: 12px; border-radius: 8px; }
          table { width: 100%; border-collapse: collapse; }
          th, td { border-bottom: 1px solid #dfe8e5; padding: 8px; text-align: left; font-size: 12px; }
          th { color: #64726f; text-transform: uppercase; }
        </style>
      </head>
      <body>
        <h1>Relatorio financeiro</h1>
        <p>${formatDate(els.reportStart.value)} ate ${formatDate(els.reportEnd.value)}</p>
        <section class="summary">
          <div class="box"><strong>Receitas</strong><br>${money.format(income)}</div>
          <div class="box"><strong>Despesas</strong><br>${money.format(expense)}</div>
          <div class="box"><strong>Saldo</strong><br>${money.format(income - expense)}</div>
        </section>
        <table>
          <thead><tr><th>Data</th><th>Tipo</th><th>Categoria</th><th>Descricao</th><th>Valor</th></tr></thead>
          <tbody>${transactions.map((item) => `<tr><td>${formatDate(item.date)}</td><td>${typeLabel(item.type)}</td><td>${escapeHtml(item.category)}</td><td>${escapeHtml(item.description)}</td><td>${money.format(item.amount)}</td></tr>`).join("")}</tbody>
        </table>
      </body>
    </html>
  `);
  win.document.close();
  win.focus();
  win.print();
}

function renderSecurity() {
  els.memberList.innerHTML = state.data.members.map((member) => `
    <div class="member-item">
      <div>
        <strong>${escapeHtml(member.name)}</strong>
        <small>${escapeHtml(member.email)}</small>
      </div>
      <span class="pill">${roleLabel(member.role)}</span>
    </div>
  `).join("") || emptyState("Nenhum membro convidado");
}

async function updateSecuritySettings() {
  state.data.settings.twoFA = els.twoFaToggle.checked;
  state.data.settings.notifications.email = els.notifyEmail.value.trim();
  state.data.settings.notifications.sms = els.notifySms.value.trim();
  await saveState();
  toast("Seguranca atualizada.", "good");
}

async function updateRole() {
  state.data.settings.role = els.currentRole.value;
  await saveState();
  renderShell();
  applyPermissions();
  toast("Perfil atualizado.", "good");
}

async function addMember() {
  if (!canEdit()) return toast("Seu perfil permite apenas visualizacao.", "bad");
  const number = state.data.members.length + 1;
  state.data.members.push({
    id: uid(),
    name: `Convidado ${number}`,
    email: `convidado${number}@empresa.com`,
    role: number % 2 ? "viewer" : "editor"
  });
  await saveState();
  renderSecurity();
  toast("Usuario adicionado.", "good");
}

async function enablePushNotifications() {
  if (!("Notification" in window)) {
    toast("Notificacoes indisponiveis neste navegador.", "warn");
    return;
  }
  const permission = await Notification.requestPermission();
  state.data.settings.notifications.push = permission === "granted";
  await saveState();
  if (permission === "granted") {
    new Notification("Fluxo360", { body: "Notificacoes ativadas." });
    toast("Push ativado.", "good");
  } else {
    toast("Permissao de push nao concedida.", "warn");
  }
}

async function lockDevice() {
  state.data.settings.remoteLocked = true;
  await saveState();
  toast("Acesso bloqueado.", "warn");
  setTimeout(logout, 700);
}

function renderExtras() {
  els.investmentList.innerHTML = state.data.investments.map((item) => `
    <div class="investment-item">
      <div>
        <strong>${escapeHtml(item.name)}</strong>
        <small>${compactNumber.format(item.returnPct || 0)}% no periodo</small>
      </div>
      <strong>${money.format(item.amount)}</strong>
    </div>
  `).join("") || emptyState("Nenhum investimento cadastrado");
  drawInvestmentChart(els.investmentChart);
}

async function handleInvestmentSubmit(event) {
  event.preventDefault();
  if (!canEdit()) return toast("Seu perfil permite apenas visualizacao.", "bad");
  state.data.investments.push({
    id: uid(),
    name: els.investmentName.value.trim(),
    amount: parseCurrency(els.investmentAmount.value),
    returnPct: parseCurrency(els.investmentReturn.value)
  });
  await saveState();
  els.investmentForm.reset();
  renderExtras();
  toast("Investimento adicionado.", "good");
}

async function fetchCurrencyRates() {
  if (!navigator.onLine) return;
  try {
    const response = await fetch("https://api.frankfurter.app/latest?from=BRL&to=USD,EUR,GBP");
    if (!response.ok) return;
    const result = await response.json();
    state.currencyRates = { ...state.currencyRates, ...result.rates };
    els.currencyStatus.textContent = `Taxas atualizadas em ${result.date}.`;
  } catch {
    els.currencyStatus.textContent = "Taxas locais.";
  }
}

async function renderCurrencyConverter() {
  await fetchCurrencyRates();
  const amount = parseCurrency(els.currencyAmount.value);
  const target = els.currencyTarget.value;
  const converted = amount * (state.currencyRates[target] || 1);
  els.currencyResult.textContent = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: target
  }).format(converted);
}

async function connectPartner(name) {
  const existing = state.data.integrations.find((item) => item.name === name);
  if (existing) {
    existing.connectedAt = new Date().toISOString();
  } else {
    state.data.integrations.push({ id: uid(), name, connectedAt: new Date().toISOString() });
  }
  await saveState();
  els.partnerStatus.textContent = `${name} conectado.`;
  toast("Integracao atualizada.", "good");
}

function renderHelp() {
  els.ticketList.innerHTML = state.data.tickets.slice(-4).reverse().map((ticket) => `
    <div class="ticket-item">
      <div>
        <strong>${escapeHtml(ticket.channel)}</strong>
        <small>${escapeHtml(ticket.message)}</small>
      </div>
      <span class="pill">Aberto</span>
    </div>
  `).join("");
}

async function handleSupportSubmit(event) {
  event.preventDefault();
  state.data.tickets.push({
    id: uid(),
    channel: els.supportChannel.value,
    message: els.supportMessage.value.trim(),
    createdAt: new Date().toISOString()
  });
  await saveState();
  els.supportForm.reset();
  renderHelp();
  toast("Solicitacao enviada.", "good");
}

function refreshCategorySelects() {
  if (!state.data) return;
  const type = document.querySelector("input[name='transactionType']:checked")?.value || "income";
  const transactionOptions = state.data.categories[type].map((category) => `<option>${escapeHtml(category)}</option>`).join("");
  els.transactionCategory.innerHTML = transactionOptions;
  const all = [...new Set([...state.data.categories.income, ...state.data.categories.expense])];
  const allOptions = all.map((category) => `<option>${escapeHtml(category)}</option>`).join("");
  els.filterCategory.innerHTML = `<option value="all">Todas categorias</option>${allOptions}`;
  els.reportCategory.innerHTML = `<option value="all">Todas categorias</option>${allOptions}`;
  els.goalCategory.innerHTML = `<option>Geral</option>${allOptions}`;
}

function refreshAccountSelects() {
  const options = state.data.accounts.map((account) => `<option value="${account.id}">${escapeHtml(account.bank)} - ${escapeHtml(account.number)}</option>`).join("");
  els.transactionAccount.innerHTML = `<option value="">Nao vincular</option>${options}`;
}

function setView(view) {
  state.view = view;
  document.querySelectorAll(".view").forEach((section) => {
    section.classList.toggle("active", section.id === `${view}View`);
  });
  updatePageHeader();
  updateActiveNav();
  renderCharts();
}

function updatePageHeader() {
  const titles = {
    dashboard: "Dashboard",
    transactions: "Transacoes",
    goals: "Metas",
    reports: "Relatorios",
    accounts: "Contas",
    security: "Seguranca",
    extras: "Extras",
    help: "Ajuda"
  };
  els.pageTitle.textContent = titles[state.view] || "Dashboard";
  els.pageEyebrow.textContent = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" });
}

function updateActiveNav() {
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === state.view);
  });
}

function openSidebar() {
  els.sidebar.classList.add("open");
  els.sidebarBackdrop.classList.add("open");
  document.body.classList.add("is-locked");
}

function closeSidebar() {
  els.sidebar.classList.remove("open");
  els.sidebarBackdrop.classList.remove("open");
  document.body.classList.remove("is-locked");
}

function updateOnlineStatus() {
  if (!els.offlineBadge) return;
  const online = navigator.onLine;
  els.offlineBadge.textContent = online ? "Online" : "Offline";
  els.offlineBadge.classList.toggle("offline", !online);
}

function applyPermissions() {
  const allowed = canEdit();
  document.querySelectorAll("form input, form select, form textarea, form button").forEach((el) => {
    if (el.closest("#authForm") || el.id === "currentRole") return;
    el.disabled = !allowed && !el.closest("#supportForm");
  });
  [
    els.simulateSync,
    els.addMember,
    els.remoteLock,
    els.lockButton,
    els.enablePush
  ].forEach((button) => {
    if (button) button.disabled = !allowed && button.id !== "lockButton";
  });
}

function canEdit() {
  return state.data && state.data.settings.role !== "viewer" && !state.data.settings.remoteLocked;
}

function monthlyCategoryExpense(category, excludeId) {
  const current = monthKey(new Date());
  return sum(state.data.transactions.filter((item) => (
    item.id !== excludeId &&
    isExpense(item) &&
    item.category === category &&
    monthKey(parseDate(item.date)) === current
  )), "amount");
}

function getRecentMonths(count) {
  const current = startOfMonth(new Date());
  return Array.from({ length: count }, (_, index) => addMonths(current, index - count + 1));
}

function getMonthsBetween(startValue, endValue) {
  const start = startOfMonth(startValue ? parseDate(startValue) : addMonths(new Date(), -5));
  const end = startOfMonth(endValue ? parseDate(endValue) : new Date());
  const months = [];
  let cursor = start;
  let guard = 0;
  while (cursor <= end && guard < 36) {
    months.push(new Date(cursor));
    cursor = addMonths(cursor, 1);
    guard += 1;
  }
  return months.length ? months : getRecentMonths(6);
}

function groupBySum(items, field) {
  return items.reduce((acc, item) => {
    acc[item[field]] = (acc[item[field]] || 0) + Number(item.amount || 0);
    return acc;
  }, {});
}

function sum(items, field) {
  return items.reduce((total, item) => total + Number(item[field] || 0), 0);
}

function isIncome(item) {
  return item.type === "income";
}

function isExpense(item) {
  return item.type === "expense";
}

function pctChange(current, previous) {
  if (!previous) return current ? 100 : 0;
  return ((current - previous) / previous) * 100;
}

function formatTrend(value) {
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${compactNumber.format(value)}%`;
}

function typeLabel(type) {
  return type === "income" ? "Receita" : "Despesa";
}

function roleLabel(role) {
  return ({
    admin: "Admin",
    editor: "Editor",
    viewer: "Visualizador"
  })[role] || "Admin";
}

function accountKindLabel(kind) {
  return ({
    bank: "Conta bancaria",
    credit: "Cartao de credito",
    debit: "Cartao de debito"
  })[kind] || "Conta";
}

function formatDate(value) {
  if (!value) return "";
  return parseDate(value).toLocaleDateString("pt-BR");
}

function formatDateTime(value) {
  return new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function parseDate(value) {
  if (value instanceof Date) return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  const [year, month, day] = String(value).slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day || 1);
}

function toISO(date) {
  const clean = parseDate(date);
  const year = clean.getFullYear();
  const month = String(clean.getMonth() + 1).padStart(2, "0");
  const day = String(clean.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function monthKey(date) {
  const clean = parseDate(date);
  return `${clean.getFullYear()}-${String(clean.getMonth() + 1).padStart(2, "0")}`;
}

function startOfMonth(date) {
  const clean = parseDate(date);
  return new Date(clean.getFullYear(), clean.getMonth(), 1);
}

function endOfMonth(date) {
  const clean = parseDate(date);
  return new Date(clean.getFullYear(), clean.getMonth() + 1, 0);
}

function addMonths(date, amount) {
  const clean = parseDate(date);
  const day = clean.getDate();
  const next = new Date(clean.getFullYear(), clean.getMonth() + amount, 1);
  next.setDate(Math.min(day, new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
  return next;
}

function addByRecurrence(date, recurrence) {
  const clean = parseDate(date);
  if (recurrence === "weekly") {
    clean.setDate(clean.getDate() + 7);
    return clean;
  }
  if (recurrence === "yearly") {
    clean.setFullYear(clean.getFullYear() + 1);
    return clean;
  }
  return addMonths(clean, 1);
}

function daysUntil(value) {
  return Math.ceil((parseDate(value) - parseDate(new Date())) / 86400000);
}

function parseCurrency(value) {
  if (typeof value === "number") return value;
  const clean = String(value || "")
    .replace(/[^\d,.-]/g, "")
    .replace(/\.(?=\d{3}(?:\D|$))/g, "")
    .replace(",", ".");
  const parsed = Number(clean);
  return Number.isFinite(parsed) ? parsed : 0;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function emptyState(message) {
  return `<div class="alert-item"><div><strong>${escapeHtml(message)}</strong><small>Fluxo360</small></div></div>`;
}

function csvCell(value) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function toast(message, tone = "") {
  const item = document.createElement("div");
  item.className = `toast ${tone}`;
  item.textContent = message;
  els.toastStack.appendChild(item);
  setTimeout(() => {
    item.style.opacity = "0";
    item.style.transform = "translateY(8px)";
  }, 2800);
  setTimeout(() => item.remove(), 3300);
}

function debounce(fn, delay) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function randomBase64(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytesToBase64(bytes);
}

function bytesToBase64(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function base64ToBytes(value) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

async function derivePasswordHash(password, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt: base64ToBytes(salt),
    iterations: 120000,
    hash: "SHA-256"
  }, key, 256);
  return bytesToBase64(bits);
}

async function deriveDataKey(password, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({
    name: "PBKDF2",
    salt: base64ToBytes(salt),
    iterations: 120000,
    hash: "SHA-256"
  }, key, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function encryptData(data, key) {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  return {
    iv: bytesToBase64(iv),
    cipher: bytesToBase64(cipher)
  };
}

async function decryptData(payload, key) {
  const plain = await crypto.subtle.decrypt({
    name: "AES-GCM",
    iv: base64ToBytes(payload.iv)
  }, key, base64ToBytes(payload.cipher));
  return JSON.parse(new TextDecoder().decode(plain));
}
