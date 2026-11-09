<?php
// api.php
ini_set('display_errors', '0');
require_once __DIR__ . '/database.php';

$action = $_GET['action'] ?? $_POST['action'] ?? '';

try {
    $db = pdo();

    if ($action === '') {
        json_response([
            'ok' => false,
            'message' => '未知的 action：請用 index.php 開啟網頁，不要直接開 api.php'
        ], 400);
    }

    switch ($action) {
        case 'load':
            load_data($db);
            break;

        case 'createPortfolio':
            create_portfolio($db, get_payload());
            break;

        case 'renamePortfolio':
            rename_portfolio($db, get_payload());
            break;

        case 'deletePortfolio':
            delete_portfolio($db, get_payload());
            break;

        case 'saveCash':
            save_cash($db, get_payload());
            break;

        case 'updateEpsByCode':
            $payload = get_payload();
            $code = trim((string)($payload['code'] ?? ''));
            if ($code === '' || !array_key_exists('estimated_eps', $payload)) {
                json_response(['ok' => false, 'message' => '缺少股票代號或預估 EPS'], 400);
            }
            $eps = parse_estimated_eps($payload['estimated_eps']);
            $stmt = $db->prepare('UPDATE stocks SET estimated_eps = ? WHERE code = ?');
            $stmt->execute([$eps, $code]);
            json_response(['ok' => true, 'updated' => $stmt->rowCount()]);
            break;

        case 'saveStock':
            save_stock($db, get_payload());
            break;

        case 'updateClosePriceByCode':
            update_close_price_by_code($db, get_payload());
            break;

        case 'deleteStock':
            delete_stock($db, get_payload());
            break;

        case 'clearPortfolio':
            clear_portfolio($db, get_payload());
            break;

        case 'reorderStocks':
            reorder_stocks($db, get_payload());
            break;

        case 'validateImport':
            $normalized = normalize_import_data(get_payload());
            json_response(['ok' => true, 'summary' => import_summary($normalized), 'confirmation_hash' => import_hash($normalized)]);
            break;

        case 'import':
            import_backup($db, get_payload());
            break;

        case 'export':
            export_backup($db);
            break;

        default:
            json_response([
                'ok' => false,
                'message' => '未知的 action：' . $action
            ], 400);
    }
} catch (InvalidArgumentException $e) {
    json_response(['ok' => false, 'message' => $e->getMessage()], 400);
} catch (Throwable $e) {
    json_response([
        'ok' => false,
        'message' => $e->getMessage()
    ], 500);
}

function load_data(PDO $db): void {
    $portfolios = $db->query("SELECT * FROM portfolios ORDER BY sort_order ASC, id ASC")->fetchAll();
    $result = [];

    foreach ($portfolios as $p) {
        $stmt = $db->prepare("
            SELECT id, code, name, shares, cost, average_price, close_price, estimated_eps, cost_known, shares_known
            FROM stocks
            WHERE portfolio_id = ?
            ORDER BY sort_order ASC, id ASC
        ");
        $stmt->execute([$p['id']]);
        $stocks = $stmt->fetchAll();

        foreach ($stocks as &$s) {
            $s['id'] = (int)$s['id'];
            $s['shares_known'] = $s['shares_known'] === null ? true : (bool)$s['shares_known'];
            $s['cost_known'] = cost_is_known($s);
            $s['shares'] = $s['shares_known'] ? normalize_number($s['shares']) : null;
            $s['cost'] = $s['cost_known'] ? normalize_number($s['cost']) : null;
            $s['average_price'] = normalize_nullable_number($s['average_price']);
            $s['close_price'] = normalize_close_price($s['close_price']);
            $s['estimated_eps'] = normalize_nullable_number($s['estimated_eps']);
            $s['cost_known'] = cost_is_known($s);
        }

        $result[] = [
            'id' => (int)$p['id'],
            'name' => $p['name'],
            'cash' => normalize_number($p['cash']),
            'stocks' => $stocks
        ];
    }

    json_response([
        'ok' => true,
        'portfolios' => $result
    ]);
}

function create_portfolio(PDO $db, array $data): void {
    $name = trim((string)($data['name'] ?? ''));

    if ($name === '') {
        json_response(['ok' => false, 'message' => '請輸入帳戶名稱'], 400);
    }

    $sort = (int)$db->query("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM portfolios")->fetchColumn();

    $stmt = $db->prepare("INSERT INTO portfolios (name, cash, sort_order) VALUES (?, 0, ?)");
    $stmt->execute([$name, $sort]);

    json_response(['ok' => true, 'id' => (int)$db->lastInsertId()]);
}

function rename_portfolio(PDO $db, array $data): void {
    $id = (int)($data['id'] ?? 0);
    $name = trim((string)($data['name'] ?? ''));

    if ($id <= 0 || $name === '') {
        json_response(['ok' => false, 'message' => '資料不完整'], 400);
    }

    $stmt = $db->prepare("UPDATE portfolios SET name = ? WHERE id = ?");
    $stmt->execute([$name, $id]);

    json_response(['ok' => true]);
}

function delete_portfolio(PDO $db, array $data): void {
    $id = (int)($data['id'] ?? 0);

    if ($id <= 0) {
        json_response(['ok' => false, 'message' => '缺少帳戶 ID'], 400);
    }

    $count = (int)$db->query("SELECT COUNT(*) FROM portfolios")->fetchColumn();

    if ($count <= 1) {
        json_response(['ok' => false, 'message' => '至少要保留一個帳戶'], 400);
    }

    $stmt = $db->prepare("DELETE FROM portfolios WHERE id = ?");
    $stmt->execute([$id]);

    json_response(['ok' => true]);
}

function save_cash(PDO $db, array $data): void {
    $id = (int)($data['id'] ?? 0);
    $cash = checked_number($data['cash'] ?? null, '現金', 0);

    if ($id <= 0) {
        json_response(['ok' => false, 'message' => '缺少帳戶 ID'], 400);
    }

    if ($cash < 0) {
        json_response(['ok' => false, 'message' => '現金不可小於 0'], 400);
    }

    $stmt = $db->prepare("UPDATE portfolios SET cash = ? WHERE id = ?");
    $stmt->execute([$cash, $id]);

    json_response(['ok' => true]);
}

function save_stock(PDO $db, array $data): void {
    $portfolioId = (int)($data['portfolio_id'] ?? 0);
    $stockId = (int)($data['id'] ?? 0);
    $code = trim((string)($data['code'] ?? ''));
    $name = trim((string)($data['name'] ?? ''));
    $sharesKnown = isset($data['shares']) && $data['shares'] !== '';
    $shares = $sharesKnown ? checked_number($data['shares'], '股數', 0) : 0;
    $costKnown = isset($data['cost']) && $data['cost'] !== '';
    $cost = $costKnown ? checked_number($data['cost'], '成本金額', 0) : 0;
    $averagePrice = checked_optional_number($data['average_price'] ?? null, '均價', 0);
    if ($portfolioId <= 0 || $code === '' || strlen($code) > 30 || $name === '') throw new InvalidArgumentException('股票資料不完整');
    $account = $db->prepare('SELECT id FROM portfolios WHERE id = ?');
    $account->execute([$portfolioId]);
    if (!$account->fetch()) throw new InvalidArgumentException('帳戶不存在，請重新整理');
    $requestKey = $stockId ? null : ($data['request_key'] ?? '');
    if (!$stockId && (!is_string($requestKey) || !preg_match('/^[a-zA-Z0-9_-]{16,64}$/', $requestKey))) throw new InvalidArgumentException('缺少有效的儲存識別碼，請重新整理');
    $db->beginTransaction();
    try {
        // Quotes are shared by code; a position edit must never overwrite them.
        $quote = $db->prepare('SELECT close_price, estimated_eps FROM stocks WHERE code = ? ORDER BY updated_at DESC, id DESC LIMIT 1');
        $quote->execute([$code]);
        $shared = $quote->fetch() ?: ['close_price' => null, 'estimated_eps' => null];
        if ($stockId > 0) {
            $existing = $db->prepare('SELECT code FROM stocks WHERE id = ? AND portfolio_id = ? FOR UPDATE');
            $existing->execute([$stockId, $portfolioId]);
            $old = $existing->fetch();
            if (!$old) throw new InvalidArgumentException('此持股已不存在，請重新整理');
            $stmt = $db->prepare('UPDATE stocks SET code = ?, name = ?, shares = ?, cost = ?, average_price = ?, cost_known = ?, shares_known = ? WHERE id = ? AND portfolio_id = ?');
            $stmt->execute([$code, $name, $shares, $cost, $averagePrice, (int)$costKnown, (int)$sharesKnown, $stockId, $portfolioId]);
            if ($old['code'] !== $code) {
                $stmt = $db->prepare('UPDATE stocks SET close_price = ?, estimated_eps = ? WHERE id = ?');
                $stmt->execute([$shared['close_price'], $shared['estimated_eps'], $stockId]);
            }
        } else {
            $prior = $db->prepare('SELECT * FROM stocks WHERE request_key = ? FOR UPDATE');
            $prior->execute([$requestKey]);
            $prior = $prior->fetch();
            if ($prior && ((int)$prior['portfolio_id'] !== $portfolioId || $prior['code'] !== $code || $prior['name'] !== $name || (float)$prior['shares'] != $shares || (float)$prior['cost'] != $cost || (bool)$prior['shares_known'] !== $sharesKnown || (bool)$prior['cost_known'] !== $costKnown || $prior['average_price'] != $averagePrice)) {
                throw new InvalidArgumentException('先前的新增已完成，請重新整理確認；如需變更，請修改既有持股');
            }
            $sort = $db->prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 FROM stocks WHERE portfolio_id = ?');
            $sort->execute([$portfolioId]);
            $stmt = $db->prepare('INSERT INTO stocks (portfolio_id, code, name, shares, cost, average_price, close_price, estimated_eps, cost_known, shares_known, sort_order, request_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)');
            $stmt->execute([$portfolioId, $code, $name, $shares, $cost, $averagePrice, $shared['close_price'], $shared['estimated_eps'], (int)$costKnown, (int)$sharesKnown, (int)$sort->fetchColumn(), $requestKey]);
        }
        $db->commit();
    } catch (Throwable $e) {
        if ($db->inTransaction()) $db->rollBack();
        throw $e;
    }
    json_response(['ok' => true]);
}

function delete_stock(PDO $db, array $data): void {
    $id = (int)($data['id'] ?? 0);

    if ($id <= 0) {
        json_response(['ok' => false, 'message' => '缺少股票 ID'], 400);
    }

    $stmt = $db->prepare("DELETE FROM stocks WHERE id = ?");
    $stmt->execute([$id]);

    json_response(['ok' => true]);
}

function update_close_price_by_code(PDO $db, array $data): void {
    $code = trim((string)($data['code'] ?? ''));
    $closePrice = parse_nullable_number($data['close_price'] ?? null);

    if ($code === '' || $closePrice === null || $closePrice < 0) {
        json_response(['ok' => false, 'message' => '請輸入正確的股票代號與收盤價'], 400);
    }

    $stmt = $db->prepare("UPDATE stocks SET close_price = ? WHERE code = ?");
    $stmt->execute([$closePrice, $code]);

    json_response([
        'ok' => true,
        'updated' => $stmt->rowCount()
    ]);
}

function clear_portfolio(PDO $db, array $data): void {
    $id = (int)($data['id'] ?? 0);

    if ($id <= 0) {
        json_response(['ok' => false, 'message' => '缺少帳戶 ID'], 400);
    }

    $db->beginTransaction();

    try {
        $stmt = $db->prepare("DELETE FROM stocks WHERE portfolio_id = ?");
        $stmt->execute([$id]);

        $stmt = $db->prepare("UPDATE portfolios SET cash = 0 WHERE id = ?");
        $stmt->execute([$id]);

        $db->commit();
        json_response(['ok' => true]);
    } catch (Throwable $e) {
        $db->rollBack();
        throw $e;
    }
}

function reorder_stocks(PDO $db, array $data): void {
    $ids = $data['ids'] ?? [];

    if (!is_array($ids)) {
        json_response(['ok' => false, 'message' => '排序資料錯誤'], 400);
    }

    $stmt = $db->prepare("UPDATE stocks SET sort_order = ? WHERE id = ?");

    foreach ($ids as $index => $id) {
        $stmt->execute([$index + 1, (int)$id]);
    }

    json_response(['ok' => true]);
}

function export_backup(PDO $db): void {
    $portfolios = $db->query("SELECT * FROM portfolios ORDER BY sort_order ASC, id ASC")->fetchAll();

    $output = [
        'version' => 2,
        'exportedAt' => gmdate('c'),
        'currentPortfolio' => current_export_name($portfolios),
        'portfolios' => []
    ];

    foreach ($portfolios as $p) {
        $stmt = $db->prepare("
            SELECT code, name, shares, cost, average_price, close_price, estimated_eps, cost_known, shares_known
            FROM stocks
            WHERE portfolio_id = ?
            ORDER BY sort_order ASC, id ASC
        ");
        $stmt->execute([$p['id']]);
        $stocks = $stmt->fetchAll();

        foreach ($stocks as &$s) {
            $s['shares_known'] = $s['shares_known'] === null ? true : (bool)$s['shares_known'];
            $s['cost_known'] = cost_is_known($s);
            $s['shares'] = $s['shares_known'] ? normalize_number($s['shares']) : null;
            $s['cost'] = $s['cost_known'] ? normalize_number($s['cost']) : null;
            $s['average_price'] = normalize_nullable_number($s['average_price']);
            $s['close_price'] = normalize_close_price($s['close_price']);
            $s['estimated_eps'] = normalize_nullable_number($s['estimated_eps']);
            $s['cost_known'] = cost_is_known($s);
        }

        $output['portfolios'][$p['name']] = [
            'stocks' => $stocks,
            'cash' => normalize_number($p['cash'])
        ];
    }

    header('Content-Type: application/json; charset=utf-8');
    header('Content-Disposition: attachment; filename="portfolio-backup-' . date('Y-m-d') . '.json"');
    echo json_encode($output, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    exit;
}

function current_export_name(array $portfolios): string {
    $id = (int)($_GET['portfolio_id'] ?? 0);
    foreach ($portfolios as $portfolio) if ((int)$portfolio['id'] === $id) return $portfolio['name'];
    return $portfolios[0]['name'] ?? '';
}

function import_backup(PDO $db, array $data): void {
    $normalized = normalize_import_data($data['import_data'] ?? []);
    if (!isset($data['confirmation_hash']) || !hash_equals(import_hash($normalized), (string)$data['confirmation_hash'])) throw new InvalidArgumentException('請先驗證並確認匯入內容');

    $rawPortfolios = $normalized['portfolios'];
    $currentName = $normalized['currentPortfolio'];

    $db->beginTransaction();

    try {
        $db->exec("DELETE FROM stocks");
        $db->exec("DELETE FROM portfolios");

        $portfolioSort = 1;

        foreach ($rawPortfolios as $portfolioName => $portfolioData) {
            $portfolioName = trim((string)$portfolioName);

            if ($portfolioName === '') {
                continue;
            }

            $cash = isset($portfolioData['cash']) ? (float)$portfolioData['cash'] : 0;

            $stmt = $db->prepare("INSERT INTO portfolios (name, cash, sort_order) VALUES (?, ?, ?)");
            $stmt->execute([$portfolioName, $cash, $portfolioSort]);
            $portfolioId = (int)$db->lastInsertId();

            $stocks = $portfolioData['stocks'] ?? [];
            $stockSort = 1;

            foreach ($stocks as $stock) {
                $code = trim((string)($stock['code'] ?? ''));
                $name = trim((string)($stock['name'] ?? ''));
                $shares = $stock['shares'] === null ? 0 : (float)$stock['shares'];
                $cost = isset($stock['cost']) ? (float)$stock['cost'] : 0;
                $averagePrice = parse_nullable_number($stock['average_price'] ?? $stock['averagePrice'] ?? null);
                $closePrice = parse_nullable_number($stock['close_price'] ?? $stock['closePrice'] ?? null);
                $estimatedEps = parse_estimated_eps($stock['estimated_eps'] ?? $stock['estimatedEps'] ?? null);


                $stmt = $db->prepare("
                    INSERT INTO stocks (portfolio_id, code, name, shares, cost, average_price, close_price, estimated_eps, cost_known, shares_known, sort_order)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ");
                $stmt->execute([$portfolioId, $code, $name, $shares, $cost, $averagePrice, $closePrice, $estimatedEps, (int)$stock['cost_known'], (int)$stock['shares_known'], $stockSort]);
                $stockSort++;
            }

            $portfolioSort++;
        }

        $count = (int)$db->query("SELECT COUNT(*) FROM portfolios")->fetchColumn();

        if ($count === 0) {
            $stmt = $db->prepare("INSERT INTO portfolios (name, cash, sort_order) VALUES (?, 0, 1)");
            $stmt->execute(['預設帳戶']);
            $currentName = '預設帳戶';
        }

        $db->commit();

        json_response([
            'ok' => true,
            'currentPortfolio' => $currentName
        ]);
    } catch (Throwable $e) {
        $db->rollBack();
        json_response([
            'ok' => false,
            'message' => '匯入失敗：' . $e->getMessage()
        ], 500);
    }
}

function normalize_import_data(array $data): array {
    if (isset($data['data']) && is_array($data['data'])) $data = $data['data'];
    $currentName = isset($data['currentPortfolio']) && is_string($data['currentPortfolio']) ? trim($data['currentPortfolio']) : '';
    if (array_key_exists('portfolios', $data)) {
        if (!is_array($data['portfolios'])) throw new InvalidArgumentException('portfolios 必須是帳戶物件');
        $portfolios = $data['portfolios'];
    } else {
        $portfolios = $data;
        unset($portfolios['version'], $portfolios['exportedAt'], $portfolios['currentPortfolio']);
    }
    if (!$portfolios) throw new InvalidArgumentException('找不到可匯入的帳戶');
    $clean = [];
    foreach ($portfolios as $portfolioName => $portfolioData) {
        $portfolioName = trim((string)$portfolioName);
        if ($portfolioName === '' || mb_strlen($portfolioName) > 100 || isset($clean[$portfolioName])) throw new InvalidArgumentException('帳戶名稱不正確或重複');
        if (!is_array($portfolioData)) throw new InvalidArgumentException('帳戶內容必須是物件：' . $portfolioName);
        $key = array_key_exists('stocks', $portfolioData) ? 'stocks' : 'items';
        if (!array_key_exists($key, $portfolioData) || !is_array($portfolioData[$key]) || array_values($portfolioData[$key]) !== $portfolioData[$key]) throw new InvalidArgumentException('帳戶「' . $portfolioName . '」缺少有效的股票清單 stocks');
        $cash = checked_number($portfolioData['cash'] ?? 0, '現金', 0);
        $stocks = [];
        foreach ($portfolioData[$key] as $index => $stock) {
            if (!is_array($stock)) throw new InvalidArgumentException('股票第 ' . ($index + 1) . ' 筆不是物件');
            $code = $stock['code'] ?? $stock['stockCode'] ?? null;
            $name = $stock['name'] ?? $stock['stockName'] ?? $code;
            if (!is_string($code) || trim($code) === '' || strlen(trim($code)) > 30 || !is_string($name) || trim($name) === '' || mb_strlen(trim($name)) > 100) throw new InvalidArgumentException('股票代號或名稱不正確，第 ' . ($index + 1) . ' 筆');
            if (!array_key_exists('shares', $stock) && !array_key_exists('qty', $stock) && !array_key_exists('quantity', $stock)) throw new InvalidArgumentException('股票缺少股數欄位，第 ' . ($index + 1) . ' 筆');
            $rawShares = $stock['shares'] ?? $stock['qty'] ?? $stock['quantity'] ?? null;
            $sharesKnown = $rawShares !== null && checked_bool($stock['shares_known'] ?? true, '股數狀態');
            $shares = $sharesKnown ? checked_number($rawShares, '股數', 0) : null;
            $rawCost = $stock['cost'] ?? $stock['amount'] ?? $stock['totalCost'] ?? null;
            if (!array_key_exists('cost', $stock) && !array_key_exists('amount', $stock) && !array_key_exists('totalCost', $stock)) throw new InvalidArgumentException('股票缺少成本欄位，第 ' . ($index + 1) . ' 筆');
            $known = $rawCost !== null && checked_bool($stock['cost_known'] ?? true, '成本狀態');
            $cost = $known ? checked_number($rawCost, '成本金額', 0) : null;
            $stocks[] = [
                'code' => trim($code), 'name' => trim($name), 'shares' => $shares,
                'cost' => $cost, 'cost_known' => $known, 'shares_known' => (bool)$sharesKnown,
                'average_price' => checked_optional_number($stock['average_price'] ?? $stock['averagePrice'] ?? null, '均價', 0),
                'close_price' => checked_optional_number($stock['close_price'] ?? $stock['closePrice'] ?? null, '收盤價', 0),
                'estimated_eps' => parse_estimated_eps($stock['estimated_eps'] ?? $stock['estimatedEps'] ?? null)
            ];
        }
        $clean[$portfolioName] = ['stocks' => $stocks, 'cash' => $cash];
    }
    $quotes = [];
    foreach ($clean as $portfolio) foreach ($portfolio['stocks'] as $stock) {
        foreach (['close_price', 'estimated_eps'] as $field) {
            if ($stock[$field] === null) continue;
            $code = $stock['code'];
            if (isset($quotes[$code][$field]) && $quotes[$code][$field] != $stock[$field]) throw new InvalidArgumentException('同代號 ' . $code . ' 的行情或 EPS 不一致，請先統一再匯入');
            $quotes[$code][$field] = $stock[$field];
        }
    }
    foreach ($clean as &$portfolio) foreach ($portfolio['stocks'] as &$stock) {
        $stock['close_price'] = $quotes[$stock['code']]['close_price'] ?? null;
        $stock['estimated_eps'] = $quotes[$stock['code']]['estimated_eps'] ?? null;
    }
    unset($portfolio, $stock);
    return ['currentPortfolio' => $currentName, 'portfolios' => $clean];
}

function import_hash(array $normalized): string {
    return hash('sha256', json_encode($normalized, JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR));
}

function import_summary(array $normalized): array {
    $stocks = 0;
    foreach ($normalized['portfolios'] as $p) $stocks += count($p['stocks']);
    return ['accounts' => count($normalized['portfolios']), 'stocks' => $stocks];
}

function checked_number($value, string $label, float $minimum): float {
    if (is_bool($value) || !is_scalar($value) || !is_numeric($value) || !is_finite((float)$value) || (float)$value < $minimum || abs((float)$value) >= 100000000000000) throw new InvalidArgumentException($label . '不正確');
    return (float)$value;
}

function checked_optional_number($value, string $label, float $minimum) {
    return $value === null || $value === '' ? null : checked_number($value, $label, $minimum);
}

function checked_bool($value, string $label): bool {
    if (!in_array($value, [true, false, 0, 1, '0', '1'], true)) throw new InvalidArgumentException($label . '不正確');
    return (bool)$value;
}

function cost_is_known(array $stock): bool {
    return ($stock['cost_known'] ?? null) === null ? $stock['cost'] !== null : (bool)$stock['cost_known'];
}

function normalize_number($value) {
    $number = (float)$value;

    if (abs($number - round($number)) < 0.000001) {
        return (int)round($number);
    }

    return $number;
}

function normalize_nullable_number($value) {
    if ($value === null || $value === '') {
        return null;
    }

    return normalize_number($value);
}

function normalize_close_price($value) {
    $number = normalize_nullable_number($value);

    if ($number === null || (float)$number <= 0) {
        return null;
    }

    return $number;
}

function parse_estimated_eps($value) {
    if ($value === null || $value === '') return null;
    if (!is_numeric($value) || !is_finite((float)$value) || abs((float)$value) >= 100000000000000) {
        throw new InvalidArgumentException('請輸入正確的預估 EPS');
    }
    return (float)$value;
}

function parse_nullable_number($value) {
    if ($value === null || $value === '') {
        return null;
    }

    return (float)$value;
}

?>
