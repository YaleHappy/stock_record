<?php
// database.php
require_once __DIR__ . '/config.php';

function pdo(): PDO {
    static $pdo = null;

    if ($pdo !== null) {
        return $pdo;
    }

    $dsn = 'mysql:host=' . DB_HOST .
        ';port=' . DB_PORT .
        ';dbname=' . DB_NAME .
        ';charset=' . DB_CHARSET;

    $pdo = new PDO($dsn, DB_USER, DB_PASS, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false
    ]);

    $pdo->exec("SET time_zone = '+08:00'");

    ensure_tables($pdo);
    return $pdo;
}

function ensure_tables(PDO $pdo): void {
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS portfolios (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100) NOT NULL UNIQUE,
            cash DECIMAL(18,2) NOT NULL DEFAULT 0,
            sort_order INT NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS stocks (
            id INT AUTO_INCREMENT PRIMARY KEY,
            portfolio_id INT NOT NULL,
            code VARCHAR(30) NOT NULL,
            name VARCHAR(100) NOT NULL,
            shares DECIMAL(18,4) NOT NULL DEFAULT 0,
            cost DECIMAL(18,2) NOT NULL DEFAULT 0,
            average_price DECIMAL(18,4) NULL,
            close_price DECIMAL(18,4) NULL,
            estimated_eps DECIMAL(18,4) NULL,
            cost_known TINYINT NULL DEFAULT NULL,
            shares_known TINYINT NULL DEFAULT NULL,
            request_key VARCHAR(64) NULL,
            UNIQUE KEY idx_stock_request (request_key),
            sort_order INT NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_portfolio_sort (portfolio_id, sort_order),
            CONSTRAINT fk_stocks_portfolio
                FOREIGN KEY (portfolio_id) REFERENCES portfolios(id)
                ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");

    ensure_column($pdo, 'stocks', 'average_price', 'DECIMAL(18,4) NULL AFTER cost');
    ensure_column($pdo, 'stocks', 'close_price', 'DECIMAL(18,4) NULL AFTER average_price');
    ensure_column($pdo, 'stocks', 'estimated_eps', 'DECIMAL(18,4) NULL AFTER close_price');
    ensure_column($pdo, 'stocks', 'cost_known', 'TINYINT NULL DEFAULT NULL');
    ensure_column($pdo, 'stocks', 'shares_known', 'TINYINT NULL DEFAULT NULL');
    ensure_column($pdo, 'stocks', 'request_key', 'VARCHAR(64) NULL');
    $index = $pdo->query("SHOW INDEX FROM stocks WHERE Key_name = 'idx_stock_request'")->fetch();
    if (!$index) $pdo->exec('ALTER TABLE stocks ADD UNIQUE KEY idx_stock_request (request_key)');

    $count = (int)$pdo->query("SELECT COUNT(*) FROM portfolios")->fetchColumn();
    if ($count === 0) {
        $stmt = $pdo->prepare("INSERT INTO portfolios (name, cash, sort_order) VALUES (?, 0, 1)");
        $stmt->execute(['預設帳戶']);
    }
}

function ensure_column(PDO $pdo, string $table, string $column, string $definition): void {
    $stmt = $pdo->prepare("
        SELECT COUNT(*)
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = ?
          AND COLUMN_NAME = ?
    ");
    $stmt->execute([$table, $column]);

    if ((int)$stmt->fetchColumn() === 0) {
        $pdo->exec("ALTER TABLE `$table` ADD `$column` $definition");
    }
}

function drop_column_if_exists(PDO $pdo, string $table, string $column): void {
    $stmt = $pdo->prepare("
        SELECT COUNT(*)
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = ?
          AND COLUMN_NAME = ?
    ");
    $stmt->execute([$table, $column]);

    if ((int)$stmt->fetchColumn() > 0) {
        $pdo->exec("ALTER TABLE `$table` DROP COLUMN `$column`");
    }
}

function json_response(array $data, int $status = 200): void {
    if (!headers_sent()) {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
    }

    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    exit;
}

function get_payload(): array {
    $raw = file_get_contents('php://input');

    if ($raw === false || trim($raw) === '') {
        return $_POST ?: [];
    }

    $data = json_decode($raw, true);

    if (!is_array($data)) {
        json_response([
            'ok' => false,
            'message' => 'JSON 格式錯誤：請確認檔案內容是合法 JSON'
        ], 400);
    }

    return $data;
}
?>
