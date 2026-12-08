# 投資組合管理（Railway）

## 部署

1. 在同一個 Railway 專案、同一個環境建立網站與 MySQL 服務。
2. `config.php` 已使用指定的固定連線設定：`mysql.railway.internal:3306`、資料庫 `stock_portfolio`、使用者 `root`。
3. 在 MySQL 建立資料庫（已存在可略過）：

   ```sql
   CREATE DATABASE IF NOT EXISTS stock_portfolio
     CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```

4. 從儲存庫部署網站，Root Directory 使用本專案根目錄。使用附帶的 Dockerfile；Build Command、Start Command 保持空白。
5. 部署完成後產生公開網址，Target Port 使用 Railway `PORT` 的值；未提供時預設為 `8080`。
6. 首頁是 `/`（`index.php`）；開啟 `/api.php?action=load` 確認回傳 `ok: true`，再確認帳戶與持股資料。

Docker 映像使用 PHP 8.4 + Apache，包含 `pdo_mysql` 及匯入驗證需要的 `mbstring`。啟動流程停用其他 Apache MPM、保留 `mpm_prefork`，並檢查 Apache 設定。

`PORT` 控制網站埠，與 MySQL 的 `DB_PORT=3306` 分開。健康檢查 `/` 確認網站可啟動，資料庫連線仍需以 API 驗證。

`mysql.railway.internal` 僅供 Railway 私網使用，目前設定不適用本機 XAMPP。固定帳密請放在私人儲存庫；Docker 僅複製網站檔案，不包含 README、tests、SQL 備份或 Git 資料。

## 資料搬遷

部署設定不會自動搬移本機資料庫。搬遷前請備份目前 SQL 與網站 JSON，再將最新資料匯入 Railway 的 `stock_portfolio`。

首次連線會建立缺少的資料表與欄位，包含未知股數／成本的狀態欄位及防重複提交索引；既有持股數字不會自動改成未知。

也可先使用空資料庫，再從網站匯入 JSON。匯入會先檢查格式、數值與同代號行情是否一致，顯示帳戶／股票筆數後才確認覆蓋；覆蓋範圍是所有帳戶。

## 使用

- 持股總覽整合現金編輯與加減碼試算；試算沿用收盤價，不會自動修改持股或現金。
- 股數或成本未知可留空，均價仍可記錄。報酬率與本益比可繼續顯示，缺少股數時不計算損益金額。
- 預估損益＝（收盤價 − 均價）× 股數，未扣交易費用；股數或收盤價不完整時暫停市值占比試算。
- 收盤價及預估 EPS 由「行情與 EPS」依代號跨帳戶更新，修改持股不會覆寫共用行情。
- 草稿保存在目前瀏覽器、目前網站來源；本機與 Railway 網址的瀏覽器草稿不會自動互通。

## 回歸測試

`tests/review-integration.php` 是獨立的本機 CLI 測試，不包含在正式 Docker 映像內。測試使用本機 MySQL root 空密碼建立暫存測試資料庫，結束後刪除；不會讀寫 Railway 正式資料庫。

## 總額顯示

- 投入成本：目前帳戶已填入的成本金額合計；成本未齊時標示「部分」。
- 預估總市值：目前帳戶所有持股的股數 × 收盤價合計，不含現金。
- 未實現損益：依既有個股公式（收盤價 − 均價）× 股數逐筆加總，不含現金；與投入成本欄位因均價或費用差異可能不完全相等。
- 個股與合計損益皆四捨五入至整數顯示，計算仍保留原始精度。股數、均價或價格不足時，相應合計顯示「資料待補」。搜尋持股不改變帳戶合計。
- 金額回歸測試：`node tests/valuation.test.cjs`。

## 市值配置與現金

持股明細包含固定在底部的現金項目，可直接跳至現金編輯；股票排序與搜尋不會改動現金順序，也不會改變帳戶總額。

市值占比＝各項股票市值或現金 ÷（所有股票市值＋現金）。加減碼以此占比為目標，沿用收盤價，不計交易費用。買賣同價格估值時，股票與現金互相轉換，不會把帳面盈虧另外扣加現金。減碼會另列按均價估算的已實現損益；試算不自動修改持股或現金。若現金不足，會明確顯示不足金額與最多可買股數。

加碼數量向上取至整股；減碼有小數股數時保留四位精度，否則取整股，所以試算後占比可能略超過／低於目標。

- 回歸檢查：`node tests/allocation.test.cjs`、`node tests/valuation.test.cjs`。
- 無資料庫的唯讀介面預覽：`C:\xampp\php\php.exe -S 127.0.0.1:8088 -t . tests/ui-preview.php`。使用固定測試數字，所有儲存請求均拒絕；不讀寫正式資料庫。
