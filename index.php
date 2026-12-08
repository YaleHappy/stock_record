<?php
// index.php
// 只負責顯示畫面，不處理 API。
// 若看到「未知的 action」，通常代表你打開的是 api.php，不是 index.php。
header('Cache-Control: no-cache, no-store, must-revalidate');
header('Pragma: no-cache');
header('Expires: 0');
?>
<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="theme-color" content="#111722">
  <title>投資組合管理</title>
  <link rel="stylesheet" href="assets/style.css?v=<?= filemtime(__DIR__ . '/assets/style.css') ?>">
</head>
<body>
  <div class="container">
    <div class="topbar"><header class="header">
      <div class="brand"><span class="brand-icon" aria-hidden="true">▥</span><div><h1>投資組合</h1></div></div>
    </header>
    <nav class="workspace-nav" aria-label="主要功能">
      <button type="button" class="active" data-view="overview" aria-current="page" onclick="showWorkspace('overview')">持股總覽</button>
      <button type="button" data-view="market" onclick="showWorkspace('market')">行情與 EPS</button>
      <button type="button" data-view="settings" onclick="showWorkspace('settings')">帳戶與備份</button>
    </nav></div>
    <div class="account-bar">
      <div class="account-picker"><label for="portfolioSelect">目前帳戶</label><select id="portfolioSelect" onchange="handlePortfolioSelectChange()" aria-label="切換目前帳戶"></select></div>
      <span class="account-context" id="accountContext">載入中…</span>

    </div>
    <main>
      <section id="view-overview" class="workspace-view">
        <div class="page-heading overview-heading"><h2 id="currentPortfolioName">載入中</h2><div class="account-cost"><span id="costLabel">投入成本</span> <strong id="stockTotal">—</strong></div><div class="account-market"><span>預估總市值</span><strong id="marketValueTotal">—</strong></div><button class="gray-btn intraday-jump" onclick="openIntraday()">盤中工具 ↗</button></div>
        <div class="workstation"><div class="holdings-area">
        <section class="card portfolio-card">
          <div class="section-title"><h3>持股明細 <span class="count-badge" id="holdingCount">0</span></h3><button class="primary-btn" onclick="openStockForm()">＋ 新增持股</button></div>
          <div class="holdings-toolbar">
            <div class="search-field"><label class="sr-only" for="holdingSearch">搜尋持股</label><input id="holdingSearch" type="search" placeholder="搜尋代號或名稱" oninput="updateView()"></div>
            <div class="sort-field"><label for="holdingSort">排序</label><select id="holdingSort" onchange="updateView()"><option value="manual">自訂順序</option><option value="code">股票代號</option><option value="cost">成本由高到低</option><option value="profit">預估損益由高到低</option><option value="return">報酬率由高到低</option><option value="pe">本益比由低到高</option></select></div>
            <label class="checkbox-label"><input type="checkbox" id="showValuation" onchange="toggleValuationColumns()">顯示 EPS／本益比</label>
          </div>
          <div id="mobilePortfolioList" class="mobile-portfolio-list"></div>
          <div class="table-scroll"><table><thead><tr>
            <th aria-label="自訂排序">排序</th><th>代號</th><th>名稱</th><th>股數</th><th>成本金額</th><th>均價</th><th>收盤價</th><th>目前市值</th><th class="valuation-col">預估 EPS</th><th class="valuation-col">本益比</th><th>預估損益</th><th>預估報酬率</th><th>市值占比</th><th>操作</th>
          </tr></thead><tbody id="portfolioTable"></tbody></table></div>
          <div class="table-footer"><span id="visibleCount"></span><span>總資產（含現金）：<strong id="assetTotal">—</strong></span><span>未實現損益：<strong id="unrealizedProfitTotal">—</strong></span></div>
        </section>
        <details class="card stock-entry" id="stockEntry">
          <summary><span id="formTitle">新增持股</span><span class="details-hint">展開填寫 ＋</span></summary>
          <div class="details-body">
      <div class="stock-row">
        <div>
          <label for="stockCode">股票代號</label>
          <input type="text" id="stockCode" placeholder="例如：8046">
        </div>
        <div>
          <label for="stockName">股票名稱</label>
          <input type="text" id="stockName" placeholder="例如：南電">
        </div>
        <div>
          <label for="stockShares">股數</label>
          <input type="number" id="stockShares" placeholder="未知可留空" min="0" step="0.0001">
        </div>
        <div>
          <label for="stockCost">成本金額</label>
          <input type="number" id="stockCost" placeholder="未知可留空" min="0" step="0.01">
        </div>
        <div>
          <label for="averagePrice">均價</label>
          <input type="number" id="averagePrice" placeholder="例如：91.5" min="0" step="0.01">
        </div>
<button class="primary-btn" id="stockSubmitBtn" onclick="saveStockForm()">新增股票</button>
      </div>

          </div>
        </details>
        </div><aside class="intraday-panel" id="intradayPanel" aria-label="盤中工具">
          <section class="card cash-card"><div class="section-title"><h3>可用現金</h3><span class="cash-edit-state" id="cashEditState" hidden>未儲存</span><button class="text-btn mobile-return" onclick="backToHoldings()">返回持股 ↑</button><span class="cash-icon" aria-hidden="true">＄</span></div><div id="cashTotal" class="cash-value">—</div><div class="cash-row"><label class="sr-only" for="cashInput">修改可用現金</label><input id="cashInput" oninput="updateCashDraft()" type="number" min="0" step="1" placeholder="輸入剩餘現金"><button class="primary-btn" onclick="saveCash()">儲存</button></div></section>
          <section class="card trading-card"><div class="section-title"><h3>盤中試算</h3><button class="text-btn" onclick="editIntradayStock()">修改持股 ↗</button></div>
            <div class="trade-tabs" role="group" aria-label="加減碼模式"><button class="active" type="button" data-trade-mode="add" aria-pressed="true" onclick="setTradeMode('add')">加碼</button><button type="button" data-trade-mode="reduce" aria-pressed="false" onclick="setTradeMode('reduce')">減碼</button></div>
            <div id="trade-add" class="trade-pane"><label for="targetStockSelect">加碼標的</label><select id="targetStockSelect" onchange="selectTradeStock(this.value)"></select><label for="targetPercentInput">目標市值占比（%）</label><input type="number" id="targetPercentInput" placeholder="例如：70" min="0" max="100" step="0.1" oninput="updateAllocationPreview()"><div id="allocationPreview" class="trade-result" aria-live="polite">輸入目標比例</div></div>
            <div id="trade-reduce" class="trade-pane" hidden><label for="reduceStockSelect">減碼標的</label><select id="reduceStockSelect" onchange="selectTradeStock(this.value)"></select><label for="reduceTargetPercentInput">降至市值占比（%）</label><input type="number" id="reduceTargetPercentInput" placeholder="例如：30" min="0" max="100" step="0.1" oninput="updateReduceAllocationPreview()"><div id="reduceAllocationPreview" class="trade-result" aria-live="polite">輸入目標比例</div></div>
          </section>
        </aside></div>
      </section>
      <section id="view-market" class="workspace-view" hidden>
        <div class="page-heading"><div><h2>行情與 EPS</h2></div><span class="subtle-tag">所有帳戶共用</span></div>
        <section class="card">
          <div class="market-toolbar"><div><h3>股票行情</h3></div><div class="search-field"><label class="sr-only" for="marketSearch">搜尋行情</label><input id="marketSearch" type="search" placeholder="搜尋代號或名稱" oninput="updateClosePriceManager()"></div></div>
          <div id="closePricePanel" class="close-price-panel"><div id="closePriceManager" class="close-price-manager"></div></div>
        </section>
      </section>
      <section id="view-settings" class="workspace-view" hidden>
        <div class="page-heading"><div><h2>帳戶與備份</h2></div></div>
        <div class="settings-grid">
          <section class="card"><div class="section-title"><h3>帳戶管理</h3></div><label for="portfolioName">新增帳戶或修改目前帳戶名稱</label><input id="portfolioName" placeholder="例如：群益、富邦、第一金"><div class="button-row"><button class="primary-btn" onclick="createPortfolio()">建立新帳戶</button><button class="gray-btn" onclick="renamePortfolio()">修改目前名稱</button></div></section>

          <section class="card"><div class="section-title"><h3>資料備份</h3></div><p class="hint">匯出包含所有帳戶。匯入 JSON 會覆蓋所有帳戶資料，請先備份。</p><div class="button-row"><button class="primary-btn" onclick="exportData()">匯出 JSON</button><button class="gray-btn" onclick="document.getElementById('importFile').click()">匯入 JSON</button></div><input type="file" id="importFile" accept=".json,application/json" onchange="importData(event)" hidden></section>
          <section class="card danger-zone"><div class="section-title"><h3>刪除與清空</h3></div><p class="hint">僅操作目前選擇的帳戶，執行前會再次確認。</p><div class="button-row"><button class="red-btn" onclick="clearAll()">清空目前持股及現金</button><button class="red-btn" onclick="deletePortfolio()">刪除目前帳戶</button></div></section>
        </div>
      </section>
    </main>
  </div>
  <div class="toast" id="saveToast" role="status" hidden></div>
  <div class="modal-backdrop" id="editStockModal" hidden>
    <div class="modal-panel" role="dialog" aria-modal="true" aria-labelledby="editStockTitle">
      <div class="modal-header">
        <h2 id="editStockTitle">修改股票資料</h2>
        <button class="icon-btn" type="button" onclick="requestCloseEditModal()" aria-label="關閉">×</button>
      </div>
      <div class="modal-grid">
        <div>
          <label for="editStockCode">股票代號</label>
          <input type="text" id="editStockCode">
        </div>
        <div>
          <label for="editStockName">股票名稱</label>
          <input type="text" id="editStockName">
        </div>
        <div>
          <label for="editStockShares">股數</label>
          <input type="number" id="editStockShares" placeholder="未知可留空" min="0" step="0.0001">
        </div>
        <div>
          <label for="editStockCost">成本金額</label>
          <input type="number" id="editStockCost" placeholder="未知可留空" min="0" step="0.01">
        </div>
        <div>
          <label for="editAveragePrice">均價</label>
          <input type="number" id="editAveragePrice" min="0" step="0.01">
        </div>
</div>
      <div class="modal-actions"><button class="text-btn" type="button" onclick="openQuoteManager()">行情與 EPS ↗</button>
        <button class="gray-btn" type="button" onclick="requestCloseEditModal()">取消</button>
        <button id="editSubmitBtn" class="primary-btn" type="button" onclick="saveEditStockModal()">儲存修改</button>
      </div>
    </div>
  </div>

  <script src="assets/app.js?v=<?= filemtime(__DIR__ . '/assets/app.js') ?>"></script>
</body>
</html>
