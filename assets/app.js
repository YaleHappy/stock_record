let toastTimer;
function showToast(message) {
  const toast = document.getElementById("saveToast");
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3500);
}

function showWorkspace(view) {
  document.querySelectorAll(".workspace-view").forEach(panel => { panel.hidden = panel.id !== `view-${view}`; });
  document.querySelectorAll(".workspace-nav button").forEach(button => {
    const active = button.dataset.view === view;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}

function openStockForm() {
  showWorkspace("overview");
  const entry = document.getElementById("stockEntry");
  entry.open = true;
  entry.scrollIntoView({behavior: "smooth", block: "center"});
  document.getElementById("stockCode").focus({preventScroll: true});
}

function toggleValuationColumns() {
  document.querySelector(".portfolio-card").classList.toggle("show-valuation", document.getElementById("showValuation").checked);
}

const API_URL = "api.php";

let portfolios = [];
let currentPortfolioId = Number(localStorage.getItem("stockCurrentAccount")) || null;
let currentPortfolio = null;
let editingStockId = null;
let dragFromIndex = null;
let modalReturnFocus = null;
let storedQuotes;
try { storedQuotes = JSON.parse(localStorage.getItem("stockQuoteDrafts") || "[]"); } catch { storedQuotes = []; }
const quoteDrafts = new Map(Array.isArray(storedQuotes) ? storedQuotes : []);
function persistQuoteDrafts() { localStorage.setItem("stockQuoteDrafts", JSON.stringify([...quoteDrafts])); }

async function api(action, data = null) {
  const url = `${API_URL}?action=${encodeURIComponent(action)}`;

  const options = data === null
    ? { method: "GET" }
    : {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      };

  const res = await fetch(url, options);
  const text = await res.text();

  let json;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new Error("伺服器回傳不是 JSON，請確認你是從 http://localhost/... 開啟 index.php，而不是直接雙擊檔案。回傳內容：" + text.slice(0, 120));
  }

  if (!json.ok) {
    throw new Error(json.message || "操作失敗");
  }

  return json;
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString() + " 元";
}

function formatShares(value) {
  if (value === null || value === undefined) return "待補";
  return Number(value || 0).toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4
  });
}

function formatOptionalNumber(value, fractionDigits = 2) {
  if (value === null || value === undefined || value === "") return "";
  return Number(value).toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: fractionDigits
  });
}

function parseOptionalNumber(elementId) {
  const value = document.getElementById(elementId).value.trim();
  return value === "" ? null : Number(value);
}

function formatPeRatio(closePrice, estimatedEps) {
  const close = Number(closePrice);
  const eps = Number(estimatedEps);
  if (!Number.isFinite(close) || !Number.isFinite(eps) || close <= 0 || eps <= 0) return "—";
  return (close / eps).toFixed(2) + " 倍";
}

function estimateReturnRate(averagePrice, closePrice) {
  const average = Number(averagePrice);
  const close = Number(closePrice);

  if (!average || average <= 0 || !close || close <= 0) return null;

  return (close - average) / average * 100;
}

function formatReturnRate(averagePrice, closePrice) {
  const rate = estimateReturnRate(averagePrice, closePrice);
  if (rate === null) return "";

  const sign = rate > 0 ? "+" : "";
  return `${sign}${rate.toFixed(2)}%`;
}

async function loadData(keepId = null) {
  try {
    const data = await api("load");
    portfolios = data.portfolios || [];

    if (portfolios.length === 0) {
      currentPortfolioId = null;
      currentPortfolio = null;
    } else if (keepId && portfolios.some(p => Number(p.id) === Number(keepId))) {
      currentPortfolioId = Number(keepId);
    } else if (!currentPortfolioId || !portfolios.some(p => Number(p.id) === Number(currentPortfolioId))) {
      currentPortfolioId = Number(portfolios[0].id);
    }

    currentPortfolio = portfolios.find(p => Number(p.id) === Number(currentPortfolioId)) || portfolios[0] || null;
    localStorage.setItem("stockCurrentAccount", String(currentPortfolioId || ""));
    refreshPortfolioSelect();

    if (editingStockId !== null) {
      const stillExists = currentPortfolio && currentPortfolio.stocks.some(s => Number(s.id) === Number(editingStockId));
      if (!stillExists) {
        resetStockFormForAccountSwitch();
      }
    }

    if (draftAccountId !== String(currentPortfolioId)) restoreAccountDraft();
    updateView();
    refreshAllocationTool();
    updateClosePriceManager();
  } catch (e) {
    alert(e.message);
    throw e;
  }
}

function refreshPortfolioSelect() {
  const select = document.getElementById("portfolioSelect");
  select.innerHTML = "";

  portfolios.forEach(p => {
    const option = document.createElement("option");
    option.value = p.id;
    option.textContent = p.name;
    option.selected = Number(p.id) === Number(currentPortfolioId);
    select.appendChild(option);
  });

  select.onchange = handlePortfolioSelectChange;
}

function handlePortfolioSelectChange() { switchPortfolio(); }

function switchPortfolio() {
  stashAccountDraft();

  const select = document.getElementById("portfolioSelect");
  currentPortfolioId = Number(select.value);
  localStorage.setItem("stockCurrentAccount", String(currentPortfolioId));
  currentPortfolio = portfolios.find(p => Number(p.id) === currentPortfolioId);

  const portfolioName = document.getElementById("portfolioName");
  if (portfolioName) portfolioName.value = "";
  selectedTradeStockId = null;
  document.getElementById("targetPercentInput").value = "";
  document.getElementById("reduceTargetPercentInput").value = "";

  restoreAccountDraft();
  updateView();
  refreshAllocationTool();
  updateClosePriceManager();
}

async function createPortfolio() {
  const input = document.getElementById("portfolioName");
  const name = input.value.trim();
  if (!name) return alert("請輸入投資組合名稱");

  try {
    stashAccountDraft();
    const result = await api("createPortfolio", { name });
    input.value = "";
    currentPortfolioId = result.id || currentPortfolioId;
    await loadData(currentPortfolioId);
  } catch (e) {
    alert(e.message);
  }
}

async function renamePortfolio() {
  if (!currentPortfolio) return;
  const input = document.getElementById("portfolioName");
  const name = input.value.trim();
  if (!name) return alert("請輸入新的帳戶名稱");

  try {
    await api("renamePortfolio", { id: currentPortfolio.id, name });
    input.value = "";
    await loadData(currentPortfolio.id);
  } catch (e) {
    alert(e.message);
  }
}

async function deletePortfolio() {
  if (!currentPortfolio) return;

  if (!confirm(`確定要刪除「${currentPortfolio.name}」嗎？`)) return;

  try {
    const deletedId = currentPortfolio.id;
    await api("deletePortfolio", { id: deletedId });
    delete accountDrafts[deletedId]; persistDrafts();
    currentPortfolioId = null;
    await loadData();
  } catch (e) {
    alert(e.message);
  }
}

const savingActions = new Set();
const stockDraftIds = ["stockCode", "stockName", "stockShares", "stockCost", "averagePrice"];
let accountDrafts;
try { accountDrafts = JSON.parse(localStorage.getItem("stockAccountDrafts") || "{}"); } catch { accountDrafts = {}; }
let draftAccountId = null;
let editSnapshot = "";

function persistDrafts() { localStorage.setItem("stockAccountDrafts", JSON.stringify(accountDrafts)); }
function stashAccountDraft() {
  if (!currentPortfolioId || draftAccountId !== String(currentPortfolioId)) return;
  const draft = accountDrafts[currentPortfolioId] || {};
  draft.fields = Object.fromEntries(stockDraftIds.map(id => [id, document.getElementById(id).value]));
  const cash = document.getElementById("cashInput").value;
  if (cash.trim() === "" || Number(cash) !== Number(currentPortfolio?.cash || 0)) draft.cash = cash;
  else delete draft.cash;
  draft.open = document.getElementById("stockEntry").open;
  accountDrafts[currentPortfolioId] = draft;
  persistDrafts();
}
function restoreAccountDraft() {
  const draft = accountDrafts[currentPortfolioId] || {};
  stockDraftIds.forEach(id => { document.getElementById(id).value = draft.fields?.[id] ?? ""; });
  document.getElementById("stockEntry").open = Boolean(draft.open);
  draftAccountId = String(currentPortfolioId);
}
function positionPayload(prefix = "") {
  const key = name => document.getElementById(prefix ? "edit" + name : name[0].toLowerCase() + name.slice(1));
  const code = key("StockCode").value.trim();
  const name = key("StockName").value.trim();
  const shares = parseOptionalNumber(prefix ? "editStockShares" : "stockShares");
  const cost = parseOptionalNumber(prefix ? "editStockCost" : "stockCost");
  const average = parseOptionalNumber(prefix ? "editAveragePrice" : "averagePrice");
  if (!code || !name) throw Error("請輸入股票代號與名稱");
  for (const [label, value] of [["股數",shares],["成本",cost],["均價",average]]) {
    if (value !== null && (!Number.isFinite(value) || value < 0 || value >= 1e14)) throw Error(`請輸入正確的${label}`);
  }
  return {code,name,shares,cost,average_price:average};
}
async function saveStockForm() {
  if (!currentPortfolio || savingActions.has("new-stock")) return;
  const accountId = currentPortfolio.id;
  const button = document.getElementById("stockSubmitBtn");
  try {
    const payload = positionPayload();
    stashAccountDraft();
    const draft = accountDrafts[accountId] || {};
    draft.requestKey ||= crypto.randomUUID();
    accountDrafts[accountId] = draft;
    persistDrafts();
    savingActions.add("new-stock"); button.disabled = true;
    stockDraftIds.forEach(id => { document.getElementById(id).disabled = true; });
    await api("saveStock", {...payload, portfolio_id:accountId, request_key:draft.requestKey});
    delete accountDrafts[accountId].fields; delete accountDrafts[accountId].requestKey; accountDrafts[accountId].open = false;
    persistDrafts();
    if (Number(currentPortfolioId) === Number(accountId)) { restoreAccountDraft(); document.getElementById("stockEntry").open = false; }
    await loadData();
    showToast("已新增持股");
  } catch (e) { alert(e.message); }
  finally { savingActions.delete("new-stock"); button.disabled = false; stockDraftIds.forEach(id => { document.getElementById(id).disabled = false; }); }
}

function editStock(id) {
  const stock = currentPortfolio.stocks.find(s => Number(s.id) === Number(id));
  if (!stock) return;

  editingStockId = stock.id;
  document.getElementById("editStockCode").value = stock.code;
  document.getElementById("editStockName").value = stock.name;
  document.getElementById("editStockShares").value = stock.shares ?? "";
  document.getElementById("editStockCost").value = stock.cost ?? "";
  document.getElementById("editAveragePrice").value = stock.average_price ?? "";
  editSnapshot = JSON.stringify(positionPayload("edit"));
  modalReturnFocus = document.activeElement;
  document.getElementById("editStockModal").hidden = false;
  document.body.classList.add("modal-open");
  document.querySelector("#editStockModal .icon-btn").focus({ preventScroll: true });
}

function clearStockForm() {
  document.getElementById("stockCode").value = "";
  document.getElementById("stockName").value = "";
  document.getElementById("stockShares").value = "";
  document.getElementById("stockCost").value = "";
  document.getElementById("averagePrice").value = "";
  cancelEditStock();
}

function cancelEditStock() {
  editingStockId = null;
  document.getElementById("formTitle").textContent = "新增持股";
  document.getElementById("stockSubmitBtn").textContent = "新增持股";
}

function closeEditStockModal() {
  document.getElementById("editStockModal").hidden = true;
  document.body.classList.remove("modal-open");
  editingStockId = null;
  modalReturnFocus?.focus({ preventScroll: true });
}

function requestCloseEditModal() {
  if (savingActions.has("edit-stock")) return false;
  let changed = true;
  try { changed = JSON.stringify(positionPayload("edit")) !== editSnapshot; } catch {}
  if (changed && !confirm("修改尚未儲存，確定放棄嗎？")) return false;
  closeEditStockModal(); return true;
}
function openQuoteManager() {
  if (requestCloseEditModal()) showWorkspace("market");
}
async function saveEditStockModal() {
  if (!currentPortfolio || editingStockId === null || savingActions.has("edit-stock")) return;
  const button = document.getElementById("editSubmitBtn");
  const accountId = currentPortfolio.id;
  const stockId = editingStockId;
  try {
    const payload = positionPayload("edit");
    savingActions.add("edit-stock"); button.disabled = true;
    await api("saveStock", {...payload, id:stockId, portfolio_id:accountId});
    closeEditStockModal();
    await loadData(); showToast("已儲存修改");
  } catch (e) { alert(e.message); }
  finally { savingActions.delete("edit-stock"); button.disabled = false; }
}

function resetStockFormForAccountSwitch() {
  editingStockId = null;

  const stockCode = document.getElementById("stockCode");
  const stockName = document.getElementById("stockName");
  const stockShares = document.getElementById("stockShares");
  const stockCost = document.getElementById("stockCost");
  const averagePrice = document.getElementById("averagePrice");
  const formTitle = document.getElementById("formTitle");
  const stockSubmitBtn = document.getElementById("stockSubmitBtn");

  if (stockCode) stockCode.value = "";
  if (stockName) stockName.value = "";
  if (stockShares) stockShares.value = "";
  if (stockCost) stockCost.value = "";
  if (averagePrice) averagePrice.value = "";
  if (formTitle) formTitle.textContent = "新增持股";
  if (stockSubmitBtn) stockSubmitBtn.textContent = "新增持股";
}

async function deleteStock(id) {
  if (!confirm("確定要刪除這筆股票資料嗎？")) return;

  try {
    await api("deleteStock", { id });
    await loadData(currentPortfolio.id);
  } catch (e) {
    alert(e.message);
  }
}

async function saveCash() {
  if (!currentPortfolio || savingActions.has("cash")) return;
  const input = document.getElementById("cashInput");
  const cash = Number(input.value);
  if (input.value.trim() === "" || input.validity.badInput || cash < 0 || !Number.isFinite(cash)) return alert("請輸入正確的現金餘額");
  const accountId = currentPortfolio.id;
  savingActions.add("cash");
  try {
    await api("saveCash", {id:accountId,cash});
    if (accountDrafts[accountId]) delete accountDrafts[accountId].cash;
    persistDrafts(); await loadData(); showToast("現金已更新");
  } catch(e) { alert(e.message); }
  finally { savingActions.delete("cash"); }
}

async function clearAll() {
  if (!currentPortfolio) return;
  if (!confirm("確定要清空目前帳戶資料嗎？")) return;

  try {
    const accountId = currentPortfolio.id;
    await api("clearPortfolio", { id: accountId });
    delete accountDrafts[accountId]; persistDrafts(); draftAccountId = null;
    await loadData();
  } catch (e) {
    alert(e.message);
  }
}

function estimatedProfit(stock) {
  const average = Number(stock.average_price);
  const close = Number(stock.close_price);
  if (stock.shares === null || stock.shares === undefined || stock.shares_known === false) return null;
  const shares = Number(stock.shares);
  if (!Number.isFinite(average) || !Number.isFinite(close) || !Number.isFinite(shares) || average <= 0 || close <= 0 || shares < 0) return null;
  return (close - average) * shares;
}

function estimatedMarketValue(stock) {
  if (stock.shares === null || stock.shares === undefined || stock.shares_known === false) return null;
  const shares = Number(stock.shares);
  const close = Number(stock.close_price);
  if (!Number.isFinite(shares) || shares < 0) return null;
  if (shares === 0) return 0;
  if (!Number.isFinite(close) || close <= 0) return null;
  return shares * close;
}

function totalWhenComplete(stocks, calculate) {
  let total = 0;
  for (const stock of stocks) {
    const value = calculate(stock);
    if (value === null || !Number.isFinite(value)) return null;
    total += value;
  }
  return total;
}

function roundedProfit(value) {
  const magnitude = Math.round(Math.abs(value));
  return magnitude === 0 ? 0 : Math.sign(value) * magnitude;
}

function formatProfit(value) {
  if (value === null || !Number.isFinite(value)) return "—";
  const rounded = roundedProfit(value);
  return (rounded > 0 ? "+" : "") + rounded.toLocaleString("zh-TW", {maximumFractionDigits:0});
}

function profitClass(value) {
  if (value === null || !Number.isFinite(value)) return "neutral";
  const rounded = roundedProfit(value);
  return rounded === 0 ? "neutral" : rounded > 0 ? "return-up" : "return-down";
}

function getVisibleStocks() {
  const query = document.getElementById("holdingSearch").value.trim().toLowerCase();
  const mode = document.getElementById("holdingSort").value;
  const stocks = (currentPortfolio?.stocks || []).filter(stock => `${stock.code} ${stock.name}`.toLowerCase().includes(query));
  if (mode === "manual") return stocks;
  if (mode === "code") return stocks.sort((a, b) => a.code.localeCompare(b.code, "zh-Hant", {numeric: true}));
  const value = stock => {
    if (mode === "profit") return estimatedProfit(stock);
    if (mode === "return") return estimateReturnRate(stock.average_price, stock.close_price);
    if (mode === "pe") return Number(stock.close_price) > 0 && Number(stock.estimated_eps) > 0 ? Number(stock.close_price) / Number(stock.estimated_eps) : null;
    return stock.cost === null ? null : Number(stock.cost || 0);
  };
  return stocks.sort((a, b) => {
    const left = value(a), right = value(b);
    if (left === null) return right === null ? 0 : 1;
    if (right === null) return -1;
    return mode === "pe" ? left - right : right - left;
  });
}

function updateView() {
  const table = document.getElementById("portfolioTable");
  const mobileList = document.getElementById("mobilePortfolioList");
  const expandedIds = new Set([...mobileList.querySelectorAll("details[open]")].map(item => item.dataset.stockId));
  table.replaceChildren();
  mobileList.replaceChildren();
  const allStocks = currentPortfolio?.stocks || [];
  const stocks = getVisibleStocks();
  const cash = Number(currentPortfolio?.cash || 0);
  const stockTotal = allStocks.reduce((sum, stock) => sum + Number(stock.cost || 0), 0);
  const incompleteCost = allStocks.some(stock => stock.cost === null || stock.cost_known === false);
  const marketValue = totalWhenComplete(allStocks, estimatedMarketValue);
  const totalAssets = marketValue === null ? null : marketValue + cash;
  const unrealizedProfit = totalWhenComplete(allStocks, estimatedProfit);
  document.getElementById("currentPortfolioName").textContent = currentPortfolio?.name || "尚無帳戶";
  document.getElementById("accountContext").textContent = `${portfolios.length} 個帳戶 · ${allStocks.length} 筆持股`;
  document.getElementById("stockTotal").textContent = formatNumber(stockTotal) + (incompleteCost ? "（部分）" : "");
  document.getElementById("cashTotal").textContent = formatNumber(cash);
  document.getElementById("marketValueTotal").textContent = marketValue === null ? "資料待補" : formatNumber(marketValue);
  const profitTotal = document.getElementById("unrealizedProfitTotal");
  profitTotal.textContent = unrealizedProfit === null ? "資料待補" : formatProfit(unrealizedProfit) + " 元";
  profitTotal.className = profitClass(unrealizedProfit);
  document.getElementById("costLabel").textContent = "投入成本";
  document.getElementById("holdingCount").textContent = allStocks.length;
  document.getElementById("assetTotal").textContent = totalAssets === null ? "資料待補" : formatNumber(totalAssets);
  document.getElementById("visibleCount").textContent = `顯示 ${stocks.length} / ${allStocks.length} 檔股票＋現金`;
  // Search and sorting should not discard unsaved cash edits.
  const cashInput = document.getElementById("cashInput");
  if (cashInput.dataset.account !== String(currentPortfolioId) || cashInput.dataset.saved !== String(cash)) {
    cashInput.value = accountDrafts[currentPortfolioId]?.cash ?? String(cash);
    cashInput.dataset.account = String(currentPortfolioId);
    cashInput.dataset.saved = String(cash);
  }
  updateCashDraft();
  const manual = document.getElementById("holdingSort").value === "manual" && !document.getElementById("holdingSearch").value.trim();
  document.getElementById("holdingSort").title = manual ? "可拖曳股票調整順序" : "檢視排序，不改變自訂順序";
  if (stocks.length === 0) {
    const message = allStocks.length ? "找不到符合的股票，試試其他代號或名稱。" : "還沒有持股，按「＋ 新增持股」建立第一筆。";
    table.innerHTML = `<tr><td colspan="14" class="empty">${message}</td></tr>`;
    mobileList.innerHTML = `<div class="empty">${message}</div>`;
  }
  if (stocks.length) mobileList.innerHTML = `<div class="mobile-list-head" aria-hidden="true"><span>股票／代號</span><span>收盤／均價</span><span>損益／報酬率</span><span></span></div>`;
  stocks.forEach(stock => {
    const index = allStocks.indexOf(stock);
    const profit = estimatedProfit(stock);
    const value = estimatedMarketValue(stock);
    const percent = totalAssets === null || value === null ? null : totalAssets === 0 ? 0 : value / totalAssets * 100;
    const row = document.createElement("tr");
    row.draggable = manual;
    row.dataset.index = index;
    row.classList.toggle("selected-position", Number(stock.id) === selectedTradeStockId);
    if (manual) {
      row.addEventListener("dragstart", handleDragStart);
      row.addEventListener("dragover", handleDragOver);
      row.addEventListener("dragleave", handleDragLeave);
      row.addEventListener("drop", handleDrop);
      row.addEventListener("dragend", handleDragEnd);
    }
    row.innerHTML = `
      <td data-label="排序"><span class="drag-handle">${manual ? "⠿" : "·"}</span></td>
      <td data-label="代號"><span class="code-pill">${escapeHtml(stock.code)}</span></td>
      <td data-label="名稱" class="name-cell" title="${escapeHtml(stock.name)}">${escapeHtml(stock.name)}</td>
      <td data-label="股數">${formatShares(stock.shares)}</td>
      <td data-label="成本金額">${stock.cost === null ? "待補" : formatOptionalNumber(stock.cost)}</td>
      <td data-label="均價">${formatOptionalNumber(stock.average_price) || "—"}</td>
      <td data-label="收盤價">${formatOptionalNumber(stock.close_price) || "—"}</td>
      <td data-label="目前市值">${value === null ? "待補" : formatOptionalNumber(value)}</td>
      <td class="valuation-col" data-label="預估 EPS">${formatOptionalNumber(stock.estimated_eps, 4) || "—"}</td>
      <td class="valuation-col" data-label="本益比">${formatPeRatio(stock.close_price, stock.estimated_eps)}</td>
      <td data-label="預估損益" class="${profitClass(profit)}">${formatProfit(profit)}</td>
      <td data-label="預估報酬率" class="${returnRateClass(stock.average_price, stock.close_price)}">${formatReturnRate(stock.average_price, stock.close_price) || "—"}</td>
      <td data-label="市值占比"><span class="percent">${percent === null ? "—" : percent.toFixed(2) + "%"}</span></td>
      <td data-label="操作"><div class="action-wrap"><button class="trade-btn" onclick="openIntraday(${Number(stock.id)})">加減碼</button><button class="edit-btn" onclick="editStock(${Number(stock.id)})">修改</button><button class="delete-stock-btn" aria-label="刪除 ${escapeHtml(stock.name)}" onclick="deleteStock(${Number(stock.id)})">刪除</button></div></td>`;
    table.appendChild(row);
    const item = document.createElement("details");
    item.className = "mobile-stock";
    item.dataset.stockId = String(stock.id);
    item.open = expandedIds.has(String(stock.id));
    item.innerHTML = `
      <summary><span class="mobile-stock-identity"><strong>${escapeHtml(stock.name)}</strong><small>${escapeHtml(stock.code)}</small></span>
      <span class="mobile-stock-amount"><strong>${formatOptionalNumber(stock.close_price) || "—"}</strong><small>均 ${formatOptionalNumber(stock.average_price) || "—"}</small></span>
      <span class="mobile-stock-return"><strong class="${profitClass(profit)}">${formatProfit(profit)}</strong><small class="${returnRateClass(stock.average_price, stock.close_price)}">${formatReturnRate(stock.average_price, stock.close_price) || "—"}</small></span><span class="disclosure-chevron" aria-hidden="true"></span></summary>
      <div class="mobile-stock-detail"><dl>
        <div><dt>預估損益</dt><dd class="${profitClass(profit)}">${profit === null ? "—" : formatProfit(profit) + " 元"}</dd></div>
        <div><dt>股數</dt><dd>${formatShares(stock.shares)}</dd></div>
        <div><dt>成本金額</dt><dd>${stock.cost === null ? "待補" : formatOptionalNumber(stock.cost) + " 元"}</dd></div>
        <div><dt>均價</dt><dd>${formatOptionalNumber(stock.average_price) || "—"}</dd></div>
        <div><dt>收盤價</dt><dd>${formatOptionalNumber(stock.close_price) || "—"}</dd></div>
        <div><dt>目前市值</dt><dd>${value === null ? "待補" : formatOptionalNumber(value) + " 元"}</dd></div>
        <div><dt>預估 EPS</dt><dd>${formatOptionalNumber(stock.estimated_eps, 4) || "—"}</dd></div>
        <div><dt>本益比</dt><dd>${formatPeRatio(stock.close_price, stock.estimated_eps)}</dd></div>
        <div><dt>市值占比</dt><dd>${percent === null ? "—" : percent.toFixed(2) + "%"}</dd></div>
      </dl><div class="mobile-stock-actions"><div class="mobile-sort-actions">
        <button type="button" class="gray-btn" data-move="-1" aria-label="上移" ${!manual || index === 0 ? "disabled" : ""}>↑</button>
        <button type="button" class="gray-btn" data-move="1" aria-label="下移" ${!manual || index === allStocks.length - 1 ? "disabled" : ""}>↓</button>
      </div><button type="button" class="trade-btn" data-action="trade">加減碼</button><button type="button" class="edit-btn" data-action="edit">修改</button><button type="button" class="delete-stock-btn" data-action="delete">刪除</button></div></div>`;
    item.querySelector('[data-action="trade"]').addEventListener("click", () => openIntraday(stock.id));
    item.querySelector('[data-action="edit"]').addEventListener("click", () => editStock(stock.id));
    item.querySelector('[data-action="delete"]').addEventListener("click", () => deleteStock(stock.id));
    item.querySelectorAll("[data-move]").forEach(button => button.addEventListener("click", () => moveMobileStock(stock.id, Number(button.dataset.move))));
    mobileList.appendChild(item);
  });
  // Cash is a fixed account asset, independent of stock filtering and reordering.
  const cashPercent = totalAssets === null ? "—" : (totalAssets === 0 ? 0 : cash / totalAssets * 100).toFixed(2) + "%";
  const cashRow = document.createElement("tr");
  cashRow.className = "cash-position";
  cashRow.innerHTML = `<td>—</td><td><span class="code-pill">CASH</span></td><td class="name-cell">現金</td><td>—</td><td>—</td><td>—</td><td>—</td><td data-label="目前市值">${formatOptionalNumber(cash)}</td><td class="valuation-col">—</td><td class="valuation-col">—</td><td>—</td><td>—</td><td><span class="percent">${cashPercent}</span></td><td><button class="edit-btn" type="button">調整現金</button></td>`;
  cashRow.querySelector("button").addEventListener("click", openCashEditor);
  table.appendChild(cashRow);
  const cashCard = document.createElement("div");
  cashCard.className = "mobile-cash-position";
  cashCard.innerHTML = `<div><strong>現金</strong><small>CASH</small></div><div class="mobile-cash-amount"><strong>${formatOptionalNumber(cash)} 元</strong><small>市值占比 ${cashPercent}</small></div><button class="edit-btn" type="button">調整</button>`;
  cashCard.querySelector("button").addEventListener("click", openCashEditor);
  mobileList.appendChild(cashCard);
}

async function moveMobileStock(id, offset) {
  const stocks = [...currentPortfolio.stocks];
  const index = stocks.findIndex(stock => Number(stock.id) === Number(id));
  const nextIndex = index + offset;
  if (index < 0 || nextIndex < 0 || nextIndex >= stocks.length) return;
  const moved = stocks.splice(index, 1)[0];
  stocks.splice(nextIndex, 0, moved);
  try {
    await api("reorderStocks", { ids: stocks.map(stock => stock.id) });
    await loadData(currentPortfolio.id);
  } catch (e) {
    alert(e.message);
  }
}

function refreshAllocationTool() {
  const addSelect = document.getElementById("targetStockSelect");
  const reduceSelect = document.getElementById("reduceStockSelect");
  if (!addSelect || !reduceSelect) return;

  populateAllocationSelect(addSelect);
  populateAllocationSelect(reduceSelect);
  const stocks = currentPortfolio?.stocks || [];
  if (!stocks.some(stock => Number(stock.id) === selectedTradeStockId)) selectedTradeStockId = Number(stocks[0]?.id) || null;
  addSelect.value = selectedTradeStockId ?? "";
  reduceSelect.value = selectedTradeStockId ?? "";
  refreshTradePreviews();
}

function populateAllocationSelect(select) {
  const previousValue = select.value;
  select.innerHTML = "";

  if (!currentPortfolio || !currentPortfolio.stocks || currentPortfolio.stocks.length === 0) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "目前沒有股票";
    select.appendChild(option);
    return;
  }

  currentPortfolio.stocks.forEach(stock => {
    const option = document.createElement("option");
    option.value = stock.id;
    option.textContent = `${stock.code} ${stock.name}`;
    select.appendChild(option);
  });

  if (previousValue && [...select.options].some(option => option.value === previousValue)) {
    select.value = previousValue;
  }
}

let selectedTradeStockId = null;
let tradeMode = "add";

function updateCashDraft() {
  const input = document.getElementById("cashInput");
  const dirty = input.validity.badInput || input.value.trim() === "" || Number(input.value) !== Number(currentPortfolio?.cash || 0);
  document.getElementById("cashEditState").hidden = !dirty;
}

function setTradeMode(mode) {
  tradeMode = mode;
  document.getElementById("trade-add").hidden = mode !== "add";
  document.getElementById("trade-reduce").hidden = mode !== "reduce";
  document.querySelectorAll("[data-trade-mode]").forEach(button => {
    const active = button.dataset.tradeMode === mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  refreshTradePreviews();
}

function selectTradeStock(id) {
  const nextId = Number(id) || null;
  selectedTradeStockId = nextId;
  document.getElementById("targetStockSelect").value = id;
  document.getElementById("reduceStockSelect").value = id;
  refreshTradePreviews();
  updateView();
}

function openIntraday(stockId = null) {
  showWorkspace("overview");
  if (stockId !== null) selectTradeStock(stockId);
  const panel = document.getElementById("intradayPanel");
  if (window.innerWidth < 1600) panel.scrollIntoView({behavior:"smooth", block:"start"});
  document.getElementById(tradeMode === "add" ? "targetPercentInput" : "reduceTargetPercentInput").focus({preventScroll:true});
}

function backToHoldings() {
  document.querySelector(".portfolio-card").scrollIntoView({behavior:"smooth", block:"start"});
}

function editIntradayStock() {
  if (selectedTradeStockId !== null) editStock(selectedTradeStockId);
  else showToast("請先新增持股");
}

function refreshTradePreviews() {
  updateAllocationPreview();
  updateReduceAllocationPreview();
}

function openCashEditor() {
  showWorkspace("overview");
  const input = document.getElementById("cashInput");
  input.scrollIntoView({behavior:"smooth",block:"center"});
  input.focus({preventScroll:true});
}

function calculateAllocation(stock, portfolio, targetPercent, price, mode) {
  if (!stock || !portfolio) return {message:"請先新增持股"};
  if (!['add','reduce'].includes(mode)) return {message:"試算模式不正確"};
  if (targetPercent === null || !Number.isFinite(targetPercent) || targetPercent < 0 || targetPercent > 100 || (mode === "add" && targetPercent === 0)) return {message:"輸入目標比例"};
  const marketValue = totalWhenComplete(portfolio.stocks, estimatedMarketValue);
  if (marketValue === null) return {message:"股數或收盤價尚未完整，無法試算市值占比"};
  const cash = Number(portfolio.cash || 0);
  const total = marketValue + cash;
  if (!Number.isFinite(cash) || cash < 0 || total <= 0) return {message:"資產資料不足，無法試算"};
  if (!Number.isFinite(price) || price <= 0) return {message:"請先填收盤價"};
  const value = estimatedMarketValue(stock);
  if (value === null) return {message:"此持股資料待補"};
  const shares = Number(stock.shares);
  const targetValue = total * targetPercent / 100;
  const delta = mode === 'add' ? targetValue - value : value - targetValue;
  if (delta <= 1e-8) return {message:mode === 'add' ? "已達目標市值占比" : "目前未超過目標市值占比"};
  const step = mode === 'reduce' && !Number.isInteger(shares) ? 0.0001 : 1;
  let quantity = Math.ceil(delta / price / step - 1e-10) * step;
  quantity = Number(quantity.toFixed(4));
  if (mode === 'reduce') quantity = Math.min(shares, quantity);
  const amount = quantity * price;
  const afterCash = cash + (mode === 'add' ? -amount : amount);
  const afterValue = value + (mode === 'add' ? amount : -amount);
  const average = Number(stock.average_price);
  const realizedProfit = mode === 'reduce' && Number.isFinite(average) && average > 0 ? (price - average) * quantity : null;
  return {quantity, amount, cash:Math.abs(afterCash) < 1e-8 ? 0 : afterCash,
    currentPercent:value / total * 100, resultingPercent:Math.max(0,afterValue) / total * 100,
    totalAssets:total, realizedProfit, affordableQuantity:Math.floor(cash / price + 1e-10),
    feasible:afterCash >= -1e-8};
}

function renderAllocation(mode) {
  const isAdd = mode === "add";
  const target = document.getElementById(isAdd ? "targetPercentInput" : "reduceTargetPercentInput");
  const output = document.getElementById(isAdd ? "allocationPreview" : "reduceAllocationPreview");
  const stock = currentPortfolio?.stocks?.find(item => Number(item.id) === selectedTradeStockId);
  const raw = target.value.trim();
  const result = calculateAllocation(stock, currentPortfolio, raw === "" ? null : Number(raw), Number(stock?.close_price), mode);
  if (result.message) { output.innerHTML = `<div class="trade-placeholder">${result.message}</div>`; return; }
  output.innerHTML = `<div><span>目前市值占比</span><strong>${result.currentPercent.toFixed(2)}%</strong></div><div><span>預估${isAdd ? "買入" : "賣出"}</span><strong>${formatShares(result.quantity)} 股</strong></div><div><span>試算金額</span><strong>${formatOptionalNumber(result.amount)} 元</strong></div><div><span>試算後占比</span><strong>${result.resultingPercent.toFixed(2)}%</strong></div>${!isAdd ? `<div><span>預估已實現損益</span><strong class="${profitClass(result.realizedProfit)}">${formatProfit(result.realizedProfit)}${result.realizedProfit === null ? '' : ' 元'}</strong></div>` : ''}<div class="cash-projection"><span>試算後現金</span><strong class="${result.cash < 0 ? "return-up" : ""}">${formatOptionalNumber(result.cash)} 元</strong></div>${!result.feasible ? `<div class="cash-warning">現金不足 ${formatOptionalNumber(-result.cash)} 元；現金最多可買 ${formatShares(result.affordableQuantity)} 股</div>` : ""}<p class="trade-estimate-note">依收盤價試算，未計交易費用</p>`;
}

function updateAllocationPreview() { renderAllocation("add"); }
function updateReduceAllocationPreview() { renderAllocation("reduce"); }

function returnRateClass(averagePrice, closePrice) {
  const rate = estimateReturnRate(averagePrice, closePrice);
  if (rate === null) return "return-rate";
  if (rate > 0) return "return-rate return-up";
  if (rate < 0) return "return-rate return-down";
  return "return-rate";
}

function getStockGroupsByCode() {
  const groups = new Map();
  portfolios.forEach(portfolio => {
    (portfolio.stocks || []).forEach(stock => {
      const code = String(stock.code || "").trim();
      if (!code) return;
      if (!groups.has(code)) groups.set(code, {code, name: stock.name || "", closeValues: new Set(), epsValues: new Set(), accountNames: new Set(), count: 0});
      const group = groups.get(code);
      group.closeValues.add(stock.close_price == null ? null : Number(stock.close_price));
      group.epsValues.add(stock.estimated_eps == null ? null : Number(stock.estimated_eps));
      group.accountNames.add(portfolio.name);
      group.count++;
    });
  });
  return [...groups.values()].sort((a, b) => a.code.localeCompare(b.code, "zh-Hant", {numeric:true}));
}

function updateClosePriceManager() {
  const container = document.getElementById("closePriceManager");
  const query = document.getElementById("marketSearch").value.trim().toLowerCase();
  const groups = getStockGroupsByCode().filter(group => `${group.code} ${group.name}`.toLowerCase().includes(query));
  container.replaceChildren();
  if (!groups.length) {
    container.innerHTML = `<div class="empty close-price-empty">${query ? "找不到符合的股票" : "新增持股後，即可在這裡統一更新行情。"}</div>`;
    return;
  }
  groups.forEach(group => {
    const item = document.createElement("div");
    item.className = "close-price-item";
    const draft = quoteDrafts.get(group.code) || {};
    const close = draft.close ?? (group.closeValues.size === 1 ? [...group.closeValues][0] ?? "" : "");
    const eps = draft.eps ?? (group.epsValues.size === 1 ? [...group.epsValues][0] ?? "" : "");
    item.innerHTML = `
      <div class="close-price-meta"><span class="code-pill">${escapeHtml(group.code)}</span><span class="close-price-name">${escapeHtml(group.name)}</span><span class="close-price-accounts">${escapeHtml([...group.accountNames].join("、"))} · ${group.accountNames.size} 個帳戶</span></div>
      <div class="close-price-actions"><label>收盤價<input type="number" id="bulkClosePrice-${escapeHtml(group.code)}" value="${escapeHtml(close)}" placeholder="${group.closeValues.size > 1 ? "各帳戶不同" : "填入收盤價"}" min="0" step="0.0001"></label><button type="button" class="primary-btn" data-save="close">儲存股價</button></div>
      <div class="close-price-actions"><label>預估 EPS<input type="number" id="bulkEps-${escapeHtml(group.code)}" value="${escapeHtml(eps)}" placeholder="${group.epsValues.size > 1 ? "各帳戶不同" : "可留空"}" step="0.0001"></label><button type="button" class="gray-btn" data-save="eps">儲存 EPS</button></div>
      <div class="market-pe">本益比：<strong>${formatPeRatio(close, eps)}</strong>${group.closeValues.size > 1 || group.epsValues.size > 1 ? " · 各帳戶數值不同，儲存後統一" : " · 收盤價 ÷ 預估 EPS"}</div>`;
    const closeInput = item.querySelector('[id^="bulkClosePrice-"]');
    const epsInput = item.querySelector('[id^="bulkEps-"]');
    [[closeInput,"close"],[epsInput,"eps"]].forEach(([input,field]) => {
      input.addEventListener("input", () => {
        quoteDrafts.set(group.code, {...(quoteDrafts.get(group.code) || {}), [field]: input.value});
        persistQuoteDrafts();
        item.querySelector(".market-pe strong").textContent = formatPeRatio(closeInput.value, epsInput.value);
      });
      input.addEventListener("keydown", event => {
        if (event.key === "Enter") field === "close" ? saveBulkClosePrice(group.code) : saveBulkEps(group.code);
      });
    });
    item.querySelector('[data-save="close"]').addEventListener("click", () => saveBulkClosePrice(group.code));
    item.querySelector('[data-save="eps"]').addEventListener("click", () => saveBulkEps(group.code));
    container.appendChild(item);
  });
}

async function saveBulkEps(code) {
  const input = document.getElementById(`bulkEps-${code}`);
  if (!input) return;
  const raw = input.value.trim();
  if (input.validity.badInput) return alert("請輸入正確的預估 EPS");
  const eps = raw === "" ? null : Number(raw);
  if (eps !== null && (!Number.isFinite(eps) || Math.abs(eps) >= 1e14)) return alert("請輸入正確的預估 EPS");
  try {
    const result = await api("updateEpsByCode", { code, estimated_eps: eps });
    if (quoteDrafts.get(code)?.eps === raw) delete quoteDrafts.get(code).eps;
    persistQuoteDrafts();
    await loadData(currentPortfolio?.id || currentPortfolioId);
    showToast(`已同步 ${code} 預估 EPS，${result.updated || 0} 筆變更`);
  } catch (e) {
    alert(e.message);
  }
}

function handleBulkClosePriceKeydown(event, code) {
  if (event.key === "Enter") saveBulkClosePrice(code);
}

async function saveBulkClosePrice(code) {
  const input = document.getElementById(`bulkClosePrice-${code}`);
  if (!input) return;

  const closePrice = Number(input.value);
  if (input.value.trim() === "" || closePrice < 0 || !Number.isFinite(closePrice)) {
    alert("請輸入正確的收盤價");
    return;
  }

  try {
    const result = await api("updateClosePriceByCode", {
      code,
      close_price: closePrice
    });
    if (quoteDrafts.get(code)?.close === input.value) delete quoteDrafts.get(code).close;
    persistQuoteDrafts();
    await loadData(currentPortfolio?.id || currentPortfolioId);
    showToast(`已同步 ${code} 收盤價，${result.updated || 0} 筆變更`);
  } catch (e) {
    alert(e.message);
  }
}

function handleDragStart(event) {
  dragFromIndex = Number(this.dataset.index);
  this.classList.add("dragging");
  event.dataTransfer.effectAllowed = "move";
}

function handleDragOver(event) {
  event.preventDefault();
  this.classList.add("drag-over");
}

function handleDragLeave() {
  this.classList.remove("drag-over");
}

async function handleDrop(event) {
  event.preventDefault();

  const dragToIndex = Number(this.dataset.index);
  if (dragFromIndex === null || dragFromIndex === dragToIndex) return;

  const stocks = [...currentPortfolio.stocks];
  const moved = stocks.splice(dragFromIndex, 1)[0];
  stocks.splice(dragToIndex, 0, moved);

  try {
    await api("reorderStocks", { ids: stocks.map(s => s.id) });
    await loadData(currentPortfolio.id);
  } catch (e) {
    alert(e.message);
  }
}

function handleDragEnd() {
  dragFromIndex = null;
  document.querySelectorAll("tr").forEach(row => {
    row.classList.remove("dragging", "drag-over");
  });
}

function exportData() {
  window.location.href = `${API_URL}?action=export&portfolio_id=${currentPortfolioId || ""}`;
}

function importData(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();

  reader.onload = async function(e) {
    if (savingActions.has("import")) return;
    savingActions.add("import");
    try {
      const imported = JSON.parse(e.target.result);

      const validation = await api("validateImport", imported);
      if (!confirm(`將匯入 ${validation.summary.accounts} 個帳戶、${validation.summary.stocks} 筆持股，並覆蓋目前所有資料。確定匯入？`)) {
        event.target.value = "";
        savingActions.delete("import");
        return;
      }

      const result = await api("import", {import_data:imported, confirmation_hash:validation.confirmation_hash});
      accountDrafts = {}; persistDrafts(); quoteDrafts.clear(); persistQuoteDrafts(); draftAccountId = null;
      await loadData();

      if (result.currentPortfolio) {
        const found = portfolios.find(p => p.name === result.currentPortfolio);
        if (found) {
          currentPortfolioId = found.id;
          currentPortfolio = found;
          refreshPortfolioSelect();
          updateView();
        }
      }

      resetStockFormForAccountSwitch();
      document.getElementById("portfolioName").value = "";
      alert("匯入成功，已同步儲存到 MySQL");
    } catch (err) {
      alert("匯入失敗：" + err.message);
    }

    savingActions.delete("import");
    event.target.value = "";
  };

  reader.readAsText(file);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeJsString(value) {
  return String(value)
    .replaceAll("\\", "\\\\")
    .replaceAll("'", "\\'")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r");
}

document.getElementById("stockCost").addEventListener("keydown", event => {
  if (event.key === "Enter") saveStockForm();
});

document.getElementById("cashInput").addEventListener("keydown", event => {
  if (event.key === "Enter") saveCash();
});

document.getElementById("editStockModal").addEventListener("click", event => {
  if (event.target === event.currentTarget) requestCloseEditModal();
});
document.getElementById("editStockModal").addEventListener("keydown", event => {
  if (event.key === "Escape") return requestCloseEditModal();
  if (event.key !== "Tab") return;
  const controls = [...event.currentTarget.querySelectorAll("button, input")];
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});

stockDraftIds.forEach(id => document.getElementById(id).addEventListener("input", stashAccountDraft));
document.getElementById("cashInput").addEventListener("input", stashAccountDraft);
document.getElementById("stockEntry").addEventListener("toggle", stashAccountDraft);
window.addEventListener("beforeunload", event => {
  stashAccountDraft();
  if (!document.getElementById("editStockModal").hidden) { event.preventDefault(); event.returnValue = ""; }
});
toggleValuationColumns();
loadData().catch(() => {});
