const API_ROOT = "/api/v1";
const PAGE_SIZE = 20;
const ALL_PAGE_SIZE = 100;
const state = {
    wallets: [],
    wallet: null,
    transactions: [],
    ledgerPage: 0,
    ledgerPages: 0,
    ledgerCount: 0,
    ledgerSearchResults: null,
    ledgerSearchPage: 0,
    operation: "transfer",
    hideBalance: false,
    cashflowChart: null,
    typeChart: null,
    receipts: new Map(),
    idempotencyHistory: new Map(),
    toastTimer: null
};

const byId = id => document.getElementById(id);
const elements = {
    serviceStatus: byId("service-status"),
    serviceStatusText: byId("service-status-text"),
    activeWalletSelect: byId("active-wallet-select"),
    seedHeaderButton: byId("seed-sample-data-header"),
    seedEmptyButton: byId("seed-sample-data-empty"),
    toastRegion: byId("toast-region"),
    inspector: byId("api-inspector"),
    inspectorScrim: byId("inspector-scrim"),
    inspectorEmpty: byId("inspector-empty"),
    inspectorContent: byId("inspector-content"),
    inspectorActivity: byId("inspector-activity-dot"),
    accountModal: byId("account-modal"),
    receiptModal: byId("receipt-modal"),
    operationForm: byId("operation-form"),
    operationSource: byId("operation-source"),
    operationDestination: byId("operation-destination"),
    operationAmount: byId("operation-amount"),
    operationDescription: byId("operation-description"),
    idempotencyKey: byId("idempotency-key"),
    lockKey: byId("lock-idempotency-key"),
    labSource: byId("lab-source"),
    labDestination: byId("lab-destination")
};

class ApiError extends Error {
    constructor(status, statusText, message, body) {
        super(message);
        this.status = status;
        this.statusText = statusText;
        this.body = body;
    }
}

function renderInspector(details) {
    elements.inspectorEmpty.hidden = true;
    elements.inspectorContent.hidden = false;
    elements.inspectorActivity.classList.add("active");
    byId("inspector-method").textContent = details.method;
    byId("inspector-status").textContent = details.status
        ? `${details.status} ${details.statusText || ""}`.trim()
        : "Network error";
    byId("inspector-status").className = details.status >= 200 && details.status < 300 ? "positive" : "negative";
    byId("inspector-latency").textContent = `${details.latency} ms`;
    byId("inspector-endpoint").textContent = details.endpoint;
    byId("inspector-key").textContent = details.idempotencyKey || "—";
    byId("inspector-request").textContent = details.requestBody === null
        ? "No request body"
        : JSON.stringify(details.requestBody, null, 2);
    byId("inspector-response").textContent = details.responseBody === null
        ? "No response body"
        : JSON.stringify(details.responseBody, null, 2);
}

async function apiRequest(path, options = {}) {
    const method = options.method || "GET";
    const started = performance.now();
    const requestBody = options.body === undefined ? null
        : typeof options.body === "string" ? JSON.parse(options.body) : options.body;
    const headers = { ...(options.headers || {}) };
    const idempotencyKey = headers["Idempotency-Key"] || "";
    let response;
    let responseBody = null;
    try {
        response = await fetch(`${API_ROOT}${path}`, { ...options, headers });
        const contentType = response.headers.get("content-type") || "";
        const responseText = await response.text();
        if (responseText && contentType.includes("application/json")) {
            try {
                responseBody = JSON.parse(responseText);
            } catch {
                responseBody = responseText;
            }
        } else if (responseText) {
            responseBody = responseText;
        }
        const latency = Math.round(performance.now() - started);
        renderInspector({
            method,
            endpoint: `${API_ROOT}${path}`,
            idempotencyKey,
            requestBody,
            status: response.status,
            statusText: response.statusText,
            latency,
            responseBody
        });
        if (!response.ok) {
            throw new ApiError(
                response.status,
                response.statusText,
                responseBody && responseBody.message
                    ? responseBody.message
                    : `Request failed with status ${response.status}.`,
                responseBody
            );
        }
        elements.serviceStatus.classList.remove("is-error");
        elements.serviceStatusText.textContent = "API & database online";
        return { data: responseBody, status: response.status, statusText: response.statusText };
    } catch (error) {
        if (error instanceof ApiError) {
            throw error;
        }
        const latency = Math.round(performance.now() - started);
        renderInspector({
            method,
            endpoint: `${API_ROOT}${path}`,
            idempotencyKey,
            requestBody,
            status: 0,
            statusText: "Network error",
            latency,
            responseBody: { message: error.message }
        });
        elements.serviceStatus.classList.add("is-error");
        elements.serviceStatusText.textContent = "API unavailable";
        throw new ApiError(0, "Network error", "Could not reach the wallet API. Check that the backend is running.", null);
    }
}

function showToast(message, status = 200, statusText = "OK", isError = false) {
    const toast = document.createElement("div");
    toast.className = `toast${isError ? " error" : ""}`;
    const symbol = document.createElement("span");
    symbol.className = "toast-symbol";
    symbol.textContent = isError ? "!" : "✓";
    const copy = document.createElement("span");
    copy.className = "toast-copy";
    const title = document.createElement("strong");
    title.textContent = message;
    const subtitle = document.createElement("span");
    subtitle.textContent = isError && status === 0 ? statusText : `${status} ${statusText}`.trim();
    const code = document.createElement("span");
    code.className = "toast-code";
    code.textContent = status ? String(status) : "ERR";
    copy.append(title, subtitle);
    toast.append(symbol, copy, code);
    elements.toastRegion.appendChild(toast);
    window.setTimeout(() => {
        toast.classList.add("removing");
        window.setTimeout(() => toast.remove(), 200);
    }, 4200);
}

function setLoading(element, loading) {
    element.classList.toggle("skeleton", loading);
    element.setAttribute("aria-busy", String(loading));
}

function setOverviewLoading(loading) {
    for (const id of ["metric-balance", "metric-credits", "metric-debits", "metric-count"]) {
        setLoading(byId(id), loading);
    }
    if (loading) {
        byId("metric-credits").textContent = "Loading";
        byId("metric-debits").textContent = "Loading";
        byId("metric-count").textContent = "Loading";
    }
}

function formatInr(amount, fractionDigits = 2) {
    const value = Number(amount);
    if (!Number.isFinite(value)) {
        return "₹ —";
    }
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: 4
    }).format(value);
}

function formatDate(value, includeTime = true) {
    if (!value) {
        return "—";
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "—";
    }
    return new Intl.DateTimeFormat("en-IN", includeTime
        ? { dateStyle: "medium", timeStyle: "short" }
        : { dateStyle: "medium" }).format(date);
}

function newKey() {
    return crypto.randomUUID();
}

function setRequestButton(button, busy, label) {
    if (busy) {
        button.dataset.label = button.textContent;
        button.disabled = true;
        button.textContent = label;
    } else {
        button.disabled = false;
        button.textContent = button.dataset.label || label;
    }
}

function textElement(tag, className, value) {
    const element = document.createElement(tag);
    if (className) {
        element.className = className;
    }
    element.textContent = value == null || value === "" ? "—" : String(value);
    return element;
}

function makeEmptyState(title, message, glyph = "⌕") {
    const wrapper = document.createElement("div");
    wrapper.className = "empty-state";
    wrapper.append(
        textElement("span", "empty-icon", glyph),
        textElement("strong", "", title),
        textElement("span", "", message)
    );
    return wrapper;
}

function walletLabel(wallet) {
    return `${wallet.fullName} · #${wallet.id} · ${wallet.accountNumber} · ${formatInr(wallet.balance)}`;
}

function makeWalletOption(wallet, placeholder) {
    return new Option(placeholder || walletLabel(wallet), String(wallet.id));
}

function populateWalletSelectors() {
    const previousActiveId = state.wallet ? String(state.wallet.id) : localStorage.getItem("walletId") || "";
    for (const select of [
        elements.activeWalletSelect,
        elements.operationSource,
        elements.operationDestination,
        elements.labSource,
        elements.labDestination
    ]) {
        const oldValue = select.value;
        select.replaceChildren(new Option(select === elements.activeWalletSelect ? "Select a wallet" : "Choose wallet", ""));
        for (const wallet of state.wallets) {
            select.add(makeWalletOption(wallet));
        }
        if (state.wallets.some(wallet => String(wallet.id) === oldValue)) {
            select.value = oldValue;
        }
    }
    if (state.wallets.some(wallet => String(wallet.id) === previousActiveId)) {
        elements.activeWalletSelect.value = previousActiveId;
    }
    if (!elements.operationSource.value && previousActiveId) {
        elements.operationSource.value = previousActiveId;
    }
    updateOperationWallets();
}

async function refreshWalletList() {
    const { data } = await apiRequest("/wallets");
    state.wallets = Array.isArray(data) ? data : [];
    populateWalletSelectors();
    const hasWallets = state.wallets.length > 0;
    elements.seedHeaderButton.hidden = hasWallets;
    elements.seedEmptyButton.hidden = hasWallets;
    if (!hasWallets && !state.wallet) {
        byId("wallet-holder").textContent = "No wallets yet";
        byId("wallet-account-number").textContent = "—";
    }
    elements.serviceStatus.classList.remove("is-error");
    elements.serviceStatusText.textContent = "API & database online";
    return state.wallets;
}

function updateOperationWallets() {
    const selected = elements.operationSource.value;
    const operation = state.operation;
    byId("destination-field").hidden = operation !== "transfer";
    byId("operation-title").textContent = operation === "transfer"
        ? "Send a transfer"
        : operation === "deposit" ? "Add funds" : "Withdraw funds";
    byId("operation-subtitle").textContent = operation === "transfer"
        ? "Move funds securely between wallets."
        : operation === "deposit" ? "Credit funds to the selected wallet."
            : "Withdraw funds from the selected wallet.";
    byId("operation-icon").textContent = operation === "transfer" ? "⇄" : operation === "deposit" ? "↓" : "↑";
    byId("submit-operation").firstChild.textContent = operation === "transfer"
        ? "Review transaction "
        : operation === "deposit" ? "Review deposit " : "Review withdrawal ";
    const target = state.wallets.find(wallet => String(wallet.id) === selected);
    const subtitle = target ? `${target.fullName} · ${target.currency} ${target.balance}` : "Choose a source wallet";
    elements.operationSource.title = subtitle;
}

function setActiveWallet(wallet) {
    state.wallet = wallet;
    localStorage.setItem("walletId", String(wallet.id));
    elements.activeWalletSelect.value = String(wallet.id);
    populateWalletSelectors();
    elements.activeWalletSelect.value = String(wallet.id);
    updateWalletView(wallet);
}

function updateWalletView(wallet) {
    const pill = byId("overview-status-pill");
    pill.classList.toggle("frozen", wallet.status === "FROZEN");
    pill.replaceChildren(textElement("i", "", ""), document.createTextNode(wallet.status));
    byId("wallet-holder").textContent = wallet.fullName || "Wallet holder";
    byId("wallet-account-number").textContent = wallet.accountNumber || "—";
    byId("copy-account").disabled = !wallet.accountNumber;
    byId("freeze-toggle").disabled = false;
    byId("freeze-toggle").classList.toggle("is-active", wallet.status === "ACTIVE");
    byId("freeze-toggle").classList.toggle("is-frozen", wallet.status === "FROZEN");
    byId("freeze-label").textContent = wallet.status === "ACTIVE" ? "Freeze" : "Activate";
    const balance = state.hideBalance ? "••••••••" : formatInr(wallet.balance, 4);
    byId("wallet-balance").textContent = balance;
    byId("metric-balance").textContent = state.hideBalance ? "••••••" : formatInr(wallet.balance);
    byId("metric-balance-foot").textContent = `${wallet.currency} wallet · #${wallet.id}`;
    const selected = String(wallet.id);
    if (elements.operationSource.value !== selected && state.operation !== "transfer") {
        elements.operationSource.value = selected;
    }
    if (!elements.operationSource.value) {
        elements.operationSource.value = selected;
    }
    if (elements.labSource.value !== selected && !elements.labSource.value) {
        elements.labSource.value = selected;
    }
    updateOperationWallets();
}

async function fetchAllTransactions(walletId) {
    const first = await apiRequest(`/wallets/${walletId}/transactions?page=0&size=${ALL_PAGE_SIZE}`);
    const pageData = first.data || {};
    const all = [...(pageData.content || [])];
    const pages = Number(pageData.totalPages || 0);
    for (let start = 1; start < pages; start += 4) {
        const batch = [];
        for (let page = start; page < Math.min(start + 4, pages); page += 1) {
            batch.push(apiRequest(`/wallets/${walletId}/transactions?page=${page}&size=${ALL_PAGE_SIZE}`));
        }
        const results = await Promise.all(batch);
        for (const result of results) {
            all.push(...((result.data && result.data.content) || []));
        }
    }
    return all;
}

function transactionDirection(transaction, walletId = state.wallet && state.wallet.id) {
    if (transaction.destinationWalletId === walletId) {
        return "credit";
    }
    return "debit";
}

function drawCashflow(transactions) {
    const canvas = byId("cashflow-chart");
    if (!window.Chart) {
        canvas.hidden = true;
        return;
    }
    canvas.hidden = false;
    const dates = [];
    const labels = [];
    const dayBuckets = new Map();
    for (let offset = 6; offset >= 0; offset -= 1) {
        const date = new Date();
        date.setHours(0, 0, 0, 0);
        date.setDate(date.getDate() - offset);
        const key = date.toISOString().slice(0, 10);
        dates.push(key);
        labels.push(new Intl.DateTimeFormat("en", { weekday: "short" }).format(date));
        dayBuckets.set(key, { credit: 0, debit: 0 });
    }
    for (const transaction of transactions) {
        if (transaction.status !== "SUCCESS" || !transaction.createdAt) {
            continue;
        }
        const key = new Date(transaction.createdAt).toISOString().slice(0, 10);
        const bucket = dayBuckets.get(key);
        if (bucket) {
            bucket[transactionDirection(transaction)] += Number(transaction.amount || 0);
        }
    }
    const styles = getComputedStyle(document.documentElement);
    const gridColor = styles.getPropertyValue("--border").trim();
    const mutedColor = styles.getPropertyValue("--text-muted").trim();
    const creditColor = styles.getPropertyValue("--emerald").trim();
    const debitColor = styles.getPropertyValue("--rose").trim();
    if (state.cashflowChart) {
        state.cashflowChart.destroy();
    }
    state.cashflowChart = new Chart(canvas, {
        type: "bar",
        data: {
            labels,
            datasets: [
                { label: "Credits", data: dates.map(date => dayBuckets.get(date).credit), backgroundColor: creditColor, borderRadius: 4, maxBarThickness: 18 },
                { label: "Debits", data: dates.map(date => dayBuckets.get(date).debit), backgroundColor: debitColor, borderRadius: 4, maxBarThickness: 18 }
            ]
        },
        options: {
            maintainAspectRatio: false,
            responsive: true,
            interaction: { mode: "index", intersect: false },
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: context => `${context.dataset.label}: ${formatInr(context.raw)}` } }
            },
            scales: {
                x: { grid: { display: false }, border: { display: false }, ticks: { color: mutedColor, font: { family: "Inter", size: 9 } } },
                y: { beginAtZero: true, grid: { color: gridColor }, border: { display: false }, ticks: { color: mutedColor, maxTicksLimit: 4, font: { family: "JetBrains Mono", size: 8 }, callback: value => `₹${Number(value).toLocaleString("en-IN")}` } }
            }
        }
    });
}

function drawTypeChart(transactions) {
    const types = ["DEPOSIT", "WITHDRAWAL", "P2P_TRANSFER"];
    const labels = ["Deposits", "Withdrawals", "P2P transfers"];
    const colors = [
        getComputedStyle(document.documentElement).getPropertyValue("--emerald").trim(),
        getComputedStyle(document.documentElement).getPropertyValue("--rose").trim(),
        getComputedStyle(document.documentElement).getPropertyValue("--indigo").trim()
    ];
    const counts = types.map(type => transactions.filter(item => item.type === type).length);
    byId("chart-total").textContent = String(transactions.length);
    const legend = byId("type-legend");
    legend.replaceChildren();
    labels.forEach((label, index) => {
        const row = document.createElement("div");
        row.className = "type-legend-row";
        const dot = document.createElement("span");
        dot.className = "legend-dot";
        dot.style.backgroundColor = colors[index];
        row.append(dot, textElement("span", "", label), textElement("strong", "", String(counts[index])));
        legend.appendChild(row);
    });
    const canvas = byId("type-chart");
    if (!window.Chart) {
        canvas.hidden = true;
        return;
    }
    canvas.hidden = false;
    if (state.typeChart) {
        state.typeChart.destroy();
    }
    state.typeChart = new Chart(canvas, {
        type: "doughnut",
        data: {
            labels,
            datasets: [{ data: counts, backgroundColor: colors, borderColor: getComputedStyle(document.documentElement).getPropertyValue("--surface").trim(), borderWidth: 3, hoverOffset: 4 }]
        },
        options: {
            cutout: "76%",
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: context => `${context.label}: ${context.raw}` } }
            }
        }
    });
}

function storeReceipts(transactions) {
    state.receipts.clear();
    for (const transaction of transactions) {
        state.receipts.set(transaction.referenceId, transaction);
    }
}

function statusBadge(status) {
    const badge = document.createElement("span");
    badge.className = `transaction-status${status === "FAILED" ? " failed" : ""}`;
    badge.append(document.createElement("i"), document.createTextNode(status || "UNKNOWN"));
    return badge;
}

function appendReference(cell, referenceId) {
    const button = document.createElement("button");
    button.className = "reference-copy";
    button.type = "button";
    button.title = "Copy reference ID";
    button.append(textElement("span", "", referenceId || "—"));
    const copy = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    copy.setAttribute("viewBox", "0 0 20 20");
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    rect.setAttribute("x", "7");
    rect.setAttribute("y", "7");
    rect.setAttribute("width", "10");
    rect.setAttribute("height", "10");
    rect.setAttribute("rx", "2");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2");
    copy.append(rect, path);
    button.appendChild(copy);
    button.addEventListener("click", async event => {
        event.stopPropagation();
        try {
            await navigator.clipboard.writeText(referenceId);
            showToast("Reference copied", 200, "OK");
        } catch {
            showToast("Could not access clipboard", 0, "Permission denied", true);
        }
    });
    cell.appendChild(button);
}

function makeRecentRow(transaction) {
    const row = document.createElement("tr");
    row.dataset.receipt = transaction.referenceId;
    const typeCell = document.createElement("td");
    const type = document.createElement("span");
    type.className = "transaction-type";
    const glyph = textElement("span", "type-glyph", transaction.type === "DEPOSIT" ? "↓" : transaction.type === "WITHDRAWAL" ? "↑" : "⇄");
    type.append(glyph, document.createTextNode(transaction.type.replaceAll("_", " ")));
    typeCell.appendChild(type);
    const reference = document.createElement("td");
    appendReference(reference, transaction.referenceId);
    const date = textElement("td", "", formatDate(transaction.createdAt));
    const status = document.createElement("td");
    status.appendChild(statusBadge(transaction.status));
    const amount = textElement("td", transactionDirection(transaction) === "credit" ? "align-right amount-credit" : "align-right amount-debit",
        `${transactionDirection(transaction) === "credit" ? "+" : "−"}${formatInr(transaction.amount)}`);
    row.append(typeCell, reference, date, status, amount);
    row.addEventListener("click", () => openReceipt(transaction));
    return row;
}

function renderRecent(transactions) {
    const body = byId("recent-transactions");
    body.replaceChildren();
    if (transactions.length === 0) {
        const cell = document.createElement("td");
        cell.colSpan = 5;
        cell.appendChild(makeEmptyState("No activity yet", "Transactions for this wallet will appear here.", "↔"));
        const row = document.createElement("tr");
        row.appendChild(cell);
        body.appendChild(row);
        return;
    }
    for (const transaction of transactions.slice(0, 5)) {
        body.appendChild(makeRecentRow(transaction));
    }
}

function updateMetrics(transactions) {
    let credits = 0;
    let debits = 0;
    for (const transaction of transactions) {
        if (transaction.status !== "SUCCESS") {
            continue;
        }
        if (transaction.destinationWalletId === state.wallet.id) {
            credits += Number(transaction.amount);
        }
        if (transaction.sourceWalletId === state.wallet.id) {
            debits += Number(transaction.amount);
        }
    }
    byId("metric-credits").textContent = formatInr(credits);
    byId("metric-debits").textContent = formatInr(debits);
    byId("metric-count").textContent = transactions.length.toLocaleString("en-IN");
    byId("metric-balance").textContent = state.hideBalance ? "••••••" : formatInr(state.wallet.balance);
}

async function loadOverviewData() {
    if (!state.wallet) {
        return;
    }
    setOverviewLoading(true);
    try {
        const transactions = await fetchAllTransactions(state.wallet.id);
        state.transactions = transactions;
        storeReceipts(transactions);
        updateMetrics(transactions);
        renderRecent(transactions);
        drawCashflow(transactions);
        drawTypeChart(transactions);
    } catch (error) {
        showApiError(error);
    } finally {
        setOverviewLoading(false);
    }
}

async function loadWallet(walletId, options = {}) {
    const { data } = await apiRequest(`/wallets/${encodeURIComponent(walletId)}`);
    const listed = state.wallets.find(item => String(item.id) === String(data.id));
    const wallet = { ...data, fullName: listed ? listed.fullName : `Wallet #${data.id}` };
    setActiveWallet(wallet);
    if (options.overview !== false) {
        await loadOverviewData();
    }
    if (options.ledger) {
        await loadLedger();
    }
}

async function initialize() {
    try {
        const wallets = await refreshWalletList();
        if (wallets.length === 0) {
            showToast("Wallet engine connected", 200, "OK");
            return;
        }
        await loadWallet(wallets[0].id);
    } catch (error) {
        showApiError(error);
    }
}

function showApiError(error) {
    const status = error instanceof ApiError ? error.status : 0;
    const statusText = error instanceof ApiError ? error.statusText : "Network error";
    showToast(error.message || "Request failed", status, statusText, true);
}

function setView(viewName) {
    document.querySelectorAll("[data-view-panel]").forEach(panel => {
        panel.classList.toggle("active", panel.dataset.viewPanel === viewName);
    });
    document.querySelectorAll(".nav-link[data-view]").forEach(link => {
        link.classList.toggle("active", link.dataset.view === viewName);
    });
    const activeLink = document.querySelector(`.nav-link[data-view="${viewName}"] span`);
    byId("current-view-label").textContent = activeLink ? activeLink.textContent : "Overview";
    if (viewName === "ledger") {
        loadLedger().catch(showApiError);
    }
}

function openReceipt(transaction) {
    byId("receipt-title").textContent = transaction.type.replaceAll("_", " ");
    const isCredit = transactionDirection(transaction) === "credit";
    byId("receipt-amount").textContent = `${isCredit ? "+" : "−"}${formatInr(transaction.amount)}`;
    const details = byId("receipt-details");
    details.replaceChildren();
    const source = state.wallets.find(wallet => wallet.id === transaction.sourceWalletId);
    const destination = state.wallets.find(wallet => wallet.id === transaction.destinationWalletId);
    const fields = [
        ["Reference ID", transaction.referenceId],
        ["Status", transaction.status],
        ["From wallet", source ? `${source.fullName} · #${source.id}` : transaction.sourceWalletId || "External source"],
        ["To wallet", destination ? `${destination.fullName} · #${destination.id}` : transaction.destinationWalletId || "External destination"],
        ["Description", transaction.description || "—"],
        ["Created", formatDate(transaction.createdAt)]
    ];
    for (const [label, value] of fields) {
        const row = document.createElement("div");
        row.append(textElement("dt", "", label), textElement("dd", "", value));
        details.appendChild(row);
    }
    elements.receiptModal.showModal();
}

async function refreshAllWallets() {
    const selectedId = state.wallet && state.wallet.id;
    await refreshWalletList();
    if (selectedId) {
        const refreshed = state.wallets.find(wallet => wallet.id === selectedId);
        if (refreshed) {
            await loadWallet(refreshed.id);
        }
    }
}

async function changeWalletStatus() {
    if (!state.wallet) {
        return;
    }
    const nextStatus = state.wallet.status === "ACTIVE" ? "FROZEN" : "ACTIVE";
    try {
        const result = await apiRequest(`/wallets/${state.wallet.id}/status`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: nextStatus })
        });
        await refreshAllWallets();
        showToast(`Wallet ${nextStatus.toLowerCase()}`, 200, "OK");
        setView("overview");
    } catch (error) {
        showApiError(error);
    }
}

function makeJsonOptions(body, key) {
    const headers = { "Content-Type": "application/json" };
    if (key) {
        headers["Idempotency-Key"] = key;
    }
    return {
        method: "POST",
        headers,
        body: JSON.stringify(body)
    };
}

function makeOperationPayload() {
    const sourceId = Number(elements.operationSource.value);
    const amount = elements.operationAmount.value;
    const description = byId("operation-description").value.trim() || null;
    if (state.operation === "transfer") {
        return {
            sourceWalletId: sourceId,
            destinationWalletId: Number(elements.operationDestination.value),
            amount,
            description
        };
    }
    return { amount, description };
}

async function submitOperation(event) {
    event.preventDefault();
    if (!state.wallets.length) {
        showToast("Create an account first", 0, "No wallets available", true);
        return;
    }
    if (!elements.operationSource.value) {
        showToast("Select a source wallet", 400, "Bad Request", true);
        return;
    }
    if (state.operation === "transfer" && !elements.operationDestination.value) {
        showToast("Select a destination wallet", 400, "Bad Request", true);
        return;
    }
    const payload = makeOperationPayload();
    if (state.operation === "transfer" && payload.sourceWalletId === payload.destinationWalletId) {
        showToast("Choose two different wallets", 400, "Bad Request", true);
        return;
    }
    let key = elements.idempotencyKey.value.trim();
    if (!key) {
        key = newKey();
        elements.idempotencyKey.value = key;
    }
    if (!elements.lockKey.checked) {
        key = newKey();
        elements.idempotencyKey.value = key;
    }
    const previous = state.idempotencyHistory.get(key);
    const button = byId("submit-operation");
    setRequestButton(button, true, "Processing...");
    try {
        let path;
        let requestBody;
        if (state.operation === "transfer") {
            path = "/transfers";
            requestBody = payload;
        } else {
            path = `/wallets/${payload.sourceId || elements.operationSource.value}/${state.operation}`;
            requestBody = payload;
        }
        const response = await apiRequest(path, makeJsonOptions(requestBody, key));
        state.idempotencyHistory.set(key, { payload: JSON.stringify(payload), referenceId: response.data.referenceId });
        await refreshAllWallets();
        const replay = previous && previous.payload === JSON.stringify(payload)
            && previous.referenceId === response.data.referenceId;
        showToast(replay ? "Idempotent replay · same transaction reference" : "Transaction completed",
            response.status, response.statusText);
        if (!elements.lockKey.checked) {
            elements.idempotencyKey.value = newKey();
        }
    } catch (error) {
        showApiError(error);
    } finally {
        setRequestButton(button, false, "Review transaction →");
        button.innerHTML = `${state.operation === "transfer" ? "Review transaction" : state.operation === "deposit" ? "Review deposit" : "Review withdrawal"} <span>→</span>`;
    }
}

function resolveWalletSelect(select, selectedValue) {
    select.replaceChildren(new Option("Choose a wallet", ""));
    for (const wallet of state.wallets) {
        select.add(makeWalletOption(wallet));
    }
    if (state.wallets.some(wallet => String(wallet.id) === String(selectedValue))) {
        select.value = String(selectedValue);
    }
}

async function refreshOperationWallets() {
    const activeId = state.wallet && state.wallet.id;
    await refreshWalletList();
    resolveWalletSelect(elements.operationSource, activeId);
    resolveWalletSelect(elements.operationDestination, "");
    resolveWalletSelect(elements.labSource, activeId);
    resolveWalletSelect(elements.labDestination, "");
}

let ledgerDebounce;

async function fetchLedgerPage(page, type, status, size = PAGE_SIZE) {
    const query = new URLSearchParams({ page: String(page), size: String(size) });
    if (type) query.set("type", type);
    if (status) query.set("status", status);
    const result = await apiRequest(`/wallets/${state.wallet.id}/transactions?${query}`);
    return result.data || { content: [], totalPages: 0, totalElements: 0 };
}

async function searchAllLedger(type, status, search) {
    const firstPage = await fetchLedgerPage(0, type, status, ALL_PAGE_SIZE);
    let all = [...(firstPage.content || [])];
    for (let start = 1; start < Number(firstPage.totalPages || 0); start += 4) {
        const pages = [];
        for (let page = start; page < Math.min(start + 4, firstPage.totalPages); page += 1) {
            pages.push(fetchLedgerPage(page, type, status, ALL_PAGE_SIZE));
        }
        const batch = await Promise.all(pages);
        batch.forEach(page => all.push(...(page.content || [])));
    }
    const needle = search.toLocaleLowerCase();
    return all.filter(transaction =>
        (transaction.referenceId || "").toLocaleLowerCase().includes(needle)
        || (transaction.description || "").toLocaleLowerCase().includes(needle));
}

function getWalletById(walletId) {
    return state.wallets.find(wallet => wallet.id === walletId);
}

function appendLedgerRow(transaction) {
    const row = document.createElement("tr");
    row.dataset.receipt = transaction.referenceId;
    const typeCell = document.createElement("td");
    const type = document.createElement("span");
    type.className = "transaction-type";
    const glyph = textElement("span", "type-glyph", transaction.type === "DEPOSIT" ? "↓" : transaction.type === "WITHDRAWAL" ? "↑" : "⇄");
    type.append(glyph, document.createTextNode(transaction.type.replaceAll("_", " ")));
    typeCell.appendChild(type);
    const referenceCell = document.createElement("td");
    appendReference(referenceCell, transaction.referenceId);
    const flowCell = document.createElement("td");
    const source = getWalletById(transaction.sourceWalletId);
    const destination = getWalletById(transaction.destinationWalletId);
    const from = source ? `#${source.id} ${source.fullName}` : "External";
    const to = destination ? `#${destination.id} ${destination.fullName}` : "External";
    flowCell.textContent = `${from} → ${to}`;
    const descriptionCell = document.createElement("td");
    descriptionCell.appendChild(textElement("span", "ledger-description", transaction.description || "—"));
    const dateCell = textElement("td", "", formatDate(transaction.createdAt));
    const statusCell = document.createElement("td");
    statusCell.appendChild(statusBadge(transaction.status));
    const amountClass = transactionDirection(transaction) === "credit" ? "align-right amount-credit" : "align-right amount-debit";
    const amountCell = textElement("td", amountClass,
        `${transactionDirection(transaction) === "credit" ? "+" : "−"}${formatInr(transaction.amount)}`);
    row.append(typeCell, referenceCell, flowCell, descriptionCell, dateCell, statusCell, amountCell);
    row.addEventListener("click", () => openReceipt(transaction));
    return row;
}

async function loadLedger() {
    if (!state.wallet) {
        return;
    }
    const body = byId("ledger-rows");
    body.setAttribute("aria-busy", "true");
    const type = byId("ledger-type-filter").value;
    const status = byId("ledger-status-filter").value;
    const search = byId("ledger-search").value.trim();
    try {
        let rows;
        let total;
        let pageCount;
        if (search) {
            if (!state.ledgerSearchResults || state.ledgerSearchResults.query !== `${type}|${status}|${search.toLocaleLowerCase()}`) {
                const results = await searchAllLedger(type, status, search);
                state.ledgerSearchResults = {
                    query: `${type}|${status}|${search.toLocaleLowerCase()}`,
                    content: results
                };
                state.ledgerSearchPage = 0;
            }
            const results = state.ledgerSearchResults.content;
            total = results.length;
            pageCount = Math.ceil(total / PAGE_SIZE);
            rows = results.slice(state.ledgerSearchPage * PAGE_SIZE, (state.ledgerSearchPage + 1) * PAGE_SIZE);
            state.ledgerPage = state.ledgerSearchPage;
        } else {
            state.ledgerSearchResults = null;
            const page = await fetchLedgerPage(state.ledgerPage, type, status);
            rows = page.content || [];
            total = page.totalElements || 0;
            pageCount = page.totalPages || 0;
        }
        state.ledgerPages = pageCount;
        state.ledgerCount = total;
        body.replaceChildren();
        if (!rows.length) {
            const cell = document.createElement("td");
            cell.colSpan = 7;
            cell.appendChild(makeEmptyState(search ? "No matches found" : "No transactions yet",
                search ? "Try another reference or description." : "Transactions will appear here as your wallet is used.", "⌕"));
            const emptyRow = document.createElement("tr");
            emptyRow.appendChild(cell);
            body.appendChild(emptyRow);
        } else {
            rows.forEach(transaction => {
                state.receipts.set(transaction.referenceId, transaction);
                body.appendChild(appendLedgerRow(transaction));
            });
        }
        const first = total === 0 ? 0 : state.ledgerPage * PAGE_SIZE + 1;
        const last = Math.min((state.ledgerPage + 1) * PAGE_SIZE, total);
        byId("ledger-summary").textContent = `${first}–${last} of ${total.toLocaleString("en-IN")} transactions`;
        byId("ledger-page").textContent = `${state.ledgerPage + 1} / ${Math.max(pageCount, 1)}`;
        byId("ledger-prev").disabled = state.ledgerPage <= 0;
        byId("ledger-next").disabled = pageCount === 0 || state.ledgerPage >= pageCount - 1;
    } finally {
        body.removeAttribute("aria-busy");
    }
}

function exportLedgerCsv() {
    if (!state.wallet) {
        showToast("Select a wallet first", 400, "Bad Request", true);
        return;
    }
    const transactions = state.transactions;
    if (!transactions.length) {
        showToast("No transactions to export", 200, "OK");
        return;
    }
    const quote = value => `"${String(value ?? "").replaceAll("\"", "\"\"")}"`;
    const header = ["referenceId", "sourceWalletId", "destinationWalletId", "amount", "type", "status", "description", "createdAt"];
    const rows = transactions.map(item => [
        item.referenceId, item.sourceWalletId, item.destinationWalletId,
        item.amount, item.type, item.status, item.description, item.createdAt
    ]);
    const csv = [header, ...rows].map(row => row.map(quote).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `wallet-${state.wallet.id}-transactions.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    showToast("CSV export ready", 200, "OK");
}

async function fireConcurrencyTest(event) {
    event.preventDefault();
    const sourceId = Number(elements.labSource.value);
    const destinationId = Number(elements.labDestination.value);
    const amount = byId("lab-amount").value;
    const count = Number(byId("lab-count").value);
    if (!sourceId || !destinationId) {
        showToast("Choose source and destination wallets", 400, "Bad Request", true);
        return;
    }
    if (sourceId === destinationId) {
        showToast("Source and destination must differ", 400, "Bad Request", true);
        return;
    }
    const button = byId("run-concurrency");
    setRequestButton(button, true, "Requests in flight...");
    byId("lab-result-list").replaceChildren(makeEmptyState("Requests in flight", `Sending ${count} simultaneous transfers.`, "↗"));
    const started = performance.now();
    try {
        const before = (await apiRequest(`/wallets/${sourceId}`)).data;
        byId("lab-before").textContent = formatInr(before.balance);
        const results = await Promise.all(Array.from({ length: count }, async (_, index) => {
            const payload = {
                sourceWalletId: sourceId,
                destinationWalletId: destinationId,
                amount,
                description: `Concurrency lab request ${index + 1}`
            };
            const key = newKey();
            try {
                const response = await apiRequest("/transfers", makeJsonOptions(payload, key));
                return { index, status: response.status, statusText: response.statusText, data: response.data, key };
            } catch (error) {
                return { index, status: error.status || 0, statusText: error.statusText || "Network error", message: error.message, body: error.body, key };
            }
        }));
        const after = (await apiRequest(`/wallets/${sourceId}`)).data;
        const duration = Math.round(performance.now() - started);
        const succeeded = results.filter(result => result.status >= 200 && result.status < 300).length;
        byId("lab-succeeded").textContent = String(succeeded);
        byId("lab-blocked").textContent = String(results.length - succeeded);
        byId("lab-after").textContent = formatInr(after.balance);
        byId("lab-duration").textContent = `${duration} ms`;
        byId("lab-result-caption").textContent = `${count} parallel requests · ${formatDate(new Date().toISOString())}`;
        const list = byId("lab-result-list");
        list.replaceChildren();
        results.forEach(result => {
            const row = document.createElement("div");
            row.className = "lab-result-row";
            row.appendChild(textElement("span", "lab-result-index", `#${String(result.index + 1).padStart(2, "0")}`));
            const detail = document.createElement("span");
            detail.appendChild(textElement("span", "lab-result-reference mono",
                result.data ? result.data.referenceId : result.key));
            detail.appendChild(textElement("span", "lab-result-message",
                result.data ? `${result.data.type} · ${result.data.amount} INR` : result.message));
            const code = result.status ? `${result.status} ${result.statusText}` : "NETWORK ERROR";
            row.append(detail, textElement("span", `lab-result-status ${result.status >= 200 && result.status < 300 ? "success" : "failed"}`, code.toUpperCase()));
            list.appendChild(row);
        });
        await refreshAllWallets();
        showToast(`${succeeded} succeeded · ${count - succeeded} rejected`, 200, "Test complete");
    } catch (error) {
        showApiError(error);
    } finally {
        setRequestButton(button, false, "Fire simultaneous requests");
        button.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4 3 13 7-13 7V3Z"/></svg>Fire simultaneous requests';
    }
}

function openInspector() {
    elements.inspector.classList.add("open");
    elements.inspectorScrim.classList.add("open");
    elements.inspector.setAttribute("aria-hidden", "false");
}

function closeInspector() {
    elements.inspector.classList.remove("open");
    elements.inspectorScrim.classList.remove("open");
    elements.inspector.setAttribute("aria-hidden", "true");
}

function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("wallet-theme-preference", theme);
    const button = byId("theme-toggle");
    button.setAttribute("aria-label", theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
    if (state.transactions.length) {
        drawCashflow(state.transactions);
        drawTypeChart(state.transactions);
    }
}

async function createAccount(form) {
    const button = form.querySelector('button[type="submit"]');
    setRequestButton(button, true, "Creating account...");
    const values = Object.fromEntries(new FormData(form).entries());
    try {
        const result = await apiRequest("/accounts", makeJsonOptions(values));
        await refreshWalletList();
        await loadWallet(result.data.wallet.id);
        if (elements.accountModal.open) {
            elements.accountModal.close();
        }
        form.reset();
        setView("overview");
        showToast(`Wallet created for ${result.data.fullName}`, 201, "Created");
    } catch (error) {
        showApiError(error);
    } finally {
        setRequestButton(button, false, "Create account →");
        button.innerHTML = "Create account <span>→</span>";
    }
}

async function seedSampleData() {
    if (state.wallets.length) {
        showToast("Sample data is only available when no wallets exist.", 409, "Conflict", true);
        return;
    }

    const seedButtons = [elements.seedHeaderButton, elements.seedEmptyButton];
    seedButtons.forEach(button => setRequestButton(button, true, "Seeding sample data..."));
    const runId = newKey().replaceAll("-", "");
    const accounts = [];
    let completedTransactions = 0;
    try {
        for (let index = 0; index < 3; index += 1) {
            const result = await apiRequest("/accounts", makeJsonOptions({
                fullName: `Sample User ${index + 1}`,
                email: `sample.${runId}.${index + 1}@example.com`,
                phone: `+91${Date.now()}${index + 1}`
            }));
            accounts.push(result.data.wallet);
        }

        const [first, second, third] = accounts;
        const transactions = [
            {
                path: `/wallets/${first.id}/deposit`,
                body: { amount: "10000.0000", description: "Sample opening deposit" }
            },
            {
                path: `/wallets/${second.id}/deposit`,
                body: { amount: "7000.0000", description: "Sample opening deposit" }
            },
            {
                path: `/wallets/${third.id}/deposit`,
                body: { amount: "3000.0000", description: "Sample opening deposit" }
            },
            {
                path: "/transfers",
                body: {
                    sourceWalletId: first.id,
                    destinationWalletId: second.id,
                    amount: "1500.0000",
                    description: "Sample P2P transfer"
                }
            },
            {
                path: `/wallets/${second.id}/withdraw`,
                body: { amount: "500.0000", description: "Sample withdrawal" }
            }
        ];

        for (const transaction of transactions) {
            await apiRequest(transaction.path, makeJsonOptions(transaction.body, newKey()));
            completedTransactions += 1;
        }

        await refreshWalletList();
        await loadWallet(state.wallets[0].id);
        setView("overview");
        showToast("Sample data created: 3 accounts and 5 transactions", 201, "Created");
    } catch (error) {
        try {
            await refreshWalletList();
            if (state.wallets.length) {
                await loadWallet(state.wallets[0].id);
            }
        } catch (refreshError) {
            showApiError(refreshError);
        }
        const status = error instanceof ApiError ? error.status : 0;
        const statusText = error instanceof ApiError ? error.statusText : "Network error";
        const progress = `${accounts.length} accounts and ${completedTransactions} transactions completed`;
        showToast(`Sample data setup stopped (${progress}): ${error.message}`, status, statusText, true);
    } finally {
        seedButtons.forEach(button => setRequestButton(button, false, "Seed sample data"));
    }
}

function configureNavigation() {
    document.querySelectorAll(".nav-link[data-view]").forEach(button => {
        button.addEventListener("click", () => setView(button.dataset.view));
    });
    document.querySelectorAll("[data-view-link]").forEach(button => {
        button.addEventListener("click", () => setView(button.dataset.viewLink));
    });
}

function configureEvents() {
    configureNavigation();
    elements.activeWalletSelect.addEventListener("change", async () => {
        if (elements.activeWalletSelect.value) {
            try {
                await loadWallet(elements.activeWalletSelect.value);
            } catch (error) {
                showApiError(error);
            }
        }
    });
    document.querySelectorAll("[data-operation]").forEach(button => {
        button.addEventListener("click", () => {
            state.operation = button.dataset.operation;
            document.querySelectorAll("[data-operation]").forEach(tab => tab.classList.toggle("active", tab === button));
            updateOperationWallets();
        });
    });
    elements.operationSource.addEventListener("change", updateOperationWallets);
    byId("operation-form").addEventListener("submit", submitOperation);
    byId("new-account-form").addEventListener("submit", event => {
        event.preventDefault();
        createAccount(event.currentTarget);
    });
    byId("open-account-modal").addEventListener("click", () => elements.accountModal.showModal());
    elements.seedHeaderButton.addEventListener("click", seedSampleData);
    elements.seedEmptyButton.addEventListener("click", seedSampleData);
    byId("refresh-overview").addEventListener("click", async () => {
        try {
            await refreshAllWallets();
            if (state.wallet) {
                await loadOverviewData();
            }
            showToast("Dashboard refreshed", 200, "OK");
        } catch (error) {
            showApiError(error);
        }
    });
    byId("freeze-toggle").addEventListener("click", changeWalletStatus);
    byId("copy-account").addEventListener("click", async () => {
        if (state.wallet && state.wallet.accountNumber) {
            try {
                await navigator.clipboard.writeText(state.wallet.accountNumber);
                showToast("Account number copied", 200, "OK");
            } catch {
                showToast("Could not access clipboard", 0, "Permission denied", true);
            }
        }
    });
    byId("balance-visibility").addEventListener("click", () => {
        state.hideBalance = !state.hideBalance;
        document.body.classList.toggle("balance-hidden", state.hideBalance);
        byId("balance-visibility").setAttribute("aria-label", state.hideBalance ? "Show balance" : "Hide balance");
        if (state.wallet) {
            updateWalletView(state.wallet);
            updateMetrics(state.transactions);
        }
    });
    document.querySelectorAll("[data-amount]").forEach(button => {
        button.addEventListener("click", () => {
            elements.operationAmount.value = button.dataset.amount;
            elements.operationAmount.focus();
        });
    });
    byId("lock-idempotency-key").addEventListener("change", () => {
        elements.idempotencyKey.disabled = elements.lockKey.checked;
        byId("regenerate-key").disabled = elements.lockKey.checked;
        if (!elements.lockKey.checked) {
            elements.idempotencyKey.value = newKey();
        }
    });
    byId("regenerate-key").addEventListener("click", () => {
        elements.idempotencyKey.value = newKey();
    });
    byId("concurrency-form").addEventListener("submit", fireConcurrencyTest);
    byId("export-ledger").addEventListener("click", exportLedgerCsv);
    byId("ledger-type-filter").addEventListener("change", () => {
        state.ledgerPage = 0;
        state.ledgerSearchResults = null;
        loadLedger().catch(showApiError);
    });
    byId("ledger-status-filter").addEventListener("change", () => {
        state.ledgerPage = 0;
        state.ledgerSearchResults = null;
        loadLedger().catch(showApiError);
    });
    byId("ledger-search").addEventListener("input", () => {
        window.clearTimeout(ledgerDebounce);
        ledgerDebounce = window.setTimeout(() => {
            state.ledgerPage = 0;
            state.ledgerSearchPage = 0;
            state.ledgerSearchResults = null;
            loadLedger().catch(showApiError);
        }, 250);
    });
    byId("ledger-prev").addEventListener("click", () => {
        if (state.ledgerPage > 0) {
            state.ledgerPage -= 1;
            if (state.ledgerSearchResults) state.ledgerSearchPage = state.ledgerPage;
            loadLedger().catch(showApiError);
        }
    });
    byId("ledger-next").addEventListener("click", () => {
        if (state.ledgerPage + 1 < state.ledgerPages) {
            state.ledgerPage += 1;
            if (state.ledgerSearchResults) state.ledgerSearchPage = state.ledgerPage;
            loadLedger().catch(showApiError);
        }
    });
    byId("open-inspector").addEventListener("click", openInspector);
    byId("close-inspector").addEventListener("click", closeInspector);
    elements.inspectorScrim.addEventListener("click", closeInspector);
    byId("theme-toggle").addEventListener("click", () => {
        const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
        applyTheme(next);
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            closeInspector();
        }
    });
}

configureEvents();
elements.idempotencyKey.value = newKey();
elements.idempotencyKey.disabled = false;
byId("regenerate-key").disabled = false;
applyTheme(localStorage.getItem("wallet-theme-preference") || "light");
initialize();
