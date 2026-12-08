<?php
// Read-only fixture router for: php -S 127.0.0.1:8088 -t . tests/ui-preview.php
if (PHP_SAPI !== 'cli-server') { http_response_code(404); exit; }
if (parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) === '/api.php') {
    header('Content-Type: application/json; charset=utf-8');
    if ($_SERVER['REQUEST_METHOD'] !== 'GET' || ($_GET['action'] ?? '') !== 'load') {
        http_response_code(405); echo json_encode(['ok'=>false,'message'=>'唯讀測試預覽，不會儲存資料']); return true;
    }
    echo json_encode(['ok'=>true,'portfolios'=>[['id'=>1,'name'=>'試算測試','cash'=>119923,'stocks'=>[
        ['id'=>1,'code'=>'6274','name'=>'台燿','shares'=>55,'cost'=>57833,'average_price'=>1050,'close_price'=>746,'estimated_eps'=>null,'shares_known'=>true,'cost_known'=>true],
        ['id'=>2,'code'=>'8046','name'=>'南電','shares'=>51,'cost'=>39888,'average_price'=>781,'close_price'=>675,'estimated_eps'=>null,'shares_known'=>true,'cost_known'=>true]
    ]]]], JSON_UNESCAPED_UNICODE); return true;
}
return false;
