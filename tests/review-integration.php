<?php
if (PHP_SAPI !== 'cli') {http_response_code(404);exit;}
function json_response(array $data,int $status=200):void { $GLOBALS['response']=$data; if($status>=400) throw new RuntimeException($data['message']??'Rejected'); }
function check($ok,$message) {if(!$ok) throw new RuntimeException($message);}
$database=file_get_contents(dirname(__DIR__).'/database.php');eval(substr($database,strpos($database,'function ensure_tables('),strpos($database,'function json_response(')-strpos($database,'function ensure_tables(')));
$source=file_get_contents(dirname(__DIR__).'/api.php');eval(preg_replace('/\?>\s*$/','',substr($source,strpos($source,'function load_data('))));
$db=new PDO('mysql:host=127.0.0.1;port=3306;charset=utf8mb4','root','',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
$name='stock_review_'.bin2hex(random_bytes(6));check((bool)preg_match('/^stock_review_[a-f0-9]{12}$/',$name),'Bad DB name');$db->exec("CREATE DATABASE `$name` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
try {
$db->exec("USE `$name`");ensure_tables($db);$a=(int)$db->query('SELECT id FROM portfolios LIMIT 1')->fetchColumn();$db->exec("INSERT INTO portfolios(name) VALUES ('Test B')");$b=(int)$db->lastInsertId();
$payload=['portfolio_id'=>$a,'code'=>'TEST','name'=>'Test','shares'=>null,'cost'=>null,'average_price'=>100,'request_key'=>'review-request-00000001'];save_stock($db,$payload);save_stock($db,$payload);
check((int)$db->query('SELECT COUNT(*) FROM stocks')->fetchColumn()===1,'Duplicate insert');load_data($db);$accounts=array_values(array_filter($GLOBALS['response']['portfolios'],fn($p)=>(int)$p['id']===$a));$stock=$accounts[0]['stocks'][0];$id=$stock['id'];check($stock['shares']===null&&$stock['cost']===null,'Unknown lost');
update_close_price_by_code($db,['code'=>'TEST','close_price'=>110]);$db->exec("UPDATE stocks SET estimated_eps=5 WHERE code='TEST'");
save_stock($db,['portfolio_id'=>$b,'code'=>'TEST','name'=>'Test B','shares'=>1,'cost'=>1,'average_price'=>101,'request_key'=>'review-request-00000002']);$quote=$db->query("SELECT close_price,estimated_eps FROM stocks WHERE portfolio_id=$b")->fetch();check((float)$quote['close_price']===110.0&&(float)$quote['estimated_eps']===5.0,'Quote not inherited');
save_stock($db,['id'=>$id,'portfolio_id'=>$a,'code'=>'TEST','name'=>'Edited','shares'=>null,'cost'=>null,'average_price'=>102,'close_price'=>999,'estimated_eps'=>999]);check((float)$db->query("SELECT close_price FROM stocks WHERE id=$id")->fetchColumn()===110.0,'Quote overwritten');
try{normalize_import_data(['portfolios'=>['Bad'=>['stoks'=>[]]]]);throw new RuntimeException('Bad import accepted');}catch(InvalidArgumentException $expected){}
$valid=['portfolios'=>['A'=>['cash'=>0,'stocks'=>[['code'=>'TEST','name'=>'Test','shares'=>null,'cost'=>null,'average_price'=>100,'close_price'=>110,'estimated_eps'=>5]]]]];$normal=normalize_import_data($valid);
try{import_backup($db,['import_data'=>$valid,'confirmation_hash'=>'bad']);throw new RuntimeException('Bad hash accepted');}catch(InvalidArgumentException $expected){}
check((int)$db->query('SELECT COUNT(*) FROM stocks')->fetchColumn()===2,'Rejected import changed rows');
import_backup($db,['import_data'=>$valid,'confirmation_hash'=>import_hash($normal)]);load_data($db);$round=$GLOBALS['response']['portfolios'][0]['stocks'][0];check($round['shares']===null&&$round['cost']===null,'Import lost unknown fields');
$legacy=normalize_import_data(['portfolios'=>['Legacy'=>['stocks'=>[['code'=>'ONE','name'=>'One','shares'=>1,'cost'=>1,'average_price'=>1]]]]]);check($legacy['portfolios']['Legacy']['stocks'][0]['shares_known']===true&&$legacy['portfolios']['Legacy']['stocks'][0]['cost_known']===true,'Legitimate 1 reclassified');
echo 'PASS: schema, idempotency, unknown values, shared quotes, safe editing, invalid import/hash protection, import roundtrip, legitimate 1.'.PHP_EOL;
} finally {if($db->inTransaction())$db->rollBack();$db->exec("DROP DATABASE `$name`");echo 'Temporary database removed.'.PHP_EOL;}
