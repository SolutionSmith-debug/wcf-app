<?php
// Checks website/app-orders.php without a website: stands in for the few WordPress and WooCommerce functions it calls.
// Every name and order here is made up. Run: php website/app-orders.test.php
define('ABSPATH','/x'); define('DAY_IN_SECONDS',86400);
$OPT=[]; $ROUTES=[]; $ACT=[]; $ORD=[]; $NOTES=[]; $CAN=true; $ASK=[];
function get_option($k,$d=false){global $OPT;return $OPT[$k]??$d;} function update_option($k,$v,$a=null){global $OPT;$OPT[$k]=$v;} function delete_option($k){global $OPT;unset($OPT[$k]);}
$FILT=[]; function add_filter($h,$f,$p=10){global $FILT;$FILT[$h]=$f;} function remove_filter($h,$f,$p=10){global $FILT;unset($FILT[$h]);}
function add_action($h,$f,$p=10,$n=1){global $ACT;$ACT[$h][]=$f;} function register_rest_route($ns,$p,$a){global $ROUTES;$ROUTES["$ns$p"]=$a;}
function add_submenu_page(...$a){} function current_user_can($c){global $CAN;return $CAN;} function check_admin_referer($x){return true;} function wp_nonce_field($x){}
function esc_html($s){return htmlspecialchars($s,ENT_QUOTES);} function esc_attr($s){return htmlspecialchars($s,ENT_QUOTES);} function wp_date($f,$t,$z){return (new DateTime("@$t"))->setTimezone($z)->format($f);}
function wp_strip_all_tags($s){return trim(strip_tags($s));} function has_term($t,$x,$p){return $p>=3684&&$p<=3693;}
class WP_REST_Response{public $h=[];function __construct(public $data,public $status){} function header($k,$v){$this->h[$k]=$v;}}
class Req{function __construct(public $key,public $body=null){} function get_header($h){return $this->key;} function get_json_params(){return $this->body;}}
class Item{function __construct(public $n,public $q,public $pid){} function get_name(){return $this->n;} function get_quantity(){return $this->q;} function get_total(){return '12.5';} function get_product_id(){return $this->pid;}}
class Order{public $meta=[];public $saves=0; public $notes=[];
 function __construct(public $id,public $status,public $items,public $a=[]){}
 function get_id(){return $this->id;} function get_order_number(){return $this->id;} function get_status(){return $this->status;} function get_type(){return 'shop_order';} function get_items(){return $this->items;}
 function get_meta($k){return $this->meta[$k]??'';} function update_meta_data($k,$v){$this->meta[$k]=$v;} function delete_meta_data($k){unset($this->meta[$k]);} function save(){$this->saves++;} function add_order_note($n,$c=0){$this->notes[]=($c?'TO CUSTOMER: ':'').$n;}
 public $moves=[]; function update_status($s,$n=''){global $FILT;$this->moves[]=[$this->status,$s,isset($FILT['woocommerce_email_enabled_customer_processing_order'])];$this->status=$s;$this->notes[]=$n;}
 function get_date_created(){return new D('2026-12-22 08:15:00 America/New_York');} function get_date_completed(){return $this->status==='completed'?new DateTime('2026-12-22 12:00:00 America/New_York'):null;}
 function __call($m,$x){$k=substr($m,4);return $this->a[$k]??'';}}
function wc_get_order($id){global $ORD;return $ORD[$id]??false;}
function wc_get_orders($q){global $ORD,$ASK;$ASK[]=$q;$s=array_map(fn($x)=>substr($x,3),$q['status']);$r=array_values(array_filter($ORD,fn($o)=>in_array($o->status,$s)));return empty($q['paginate'])?$r:(object)['orders'=>$r,'max_num_pages'=>1];}
class D extends DateTime{function date($f){return $this->format($f);}}
function get_the_title($id){return $id===991?'Hat (all sizes)':'';}
$TRACK=[['carrier'=>'USPS','number'=>'9400ZZ']]; function wcf_shop_tracking($o){global $TRACK;return $TRACK;}
require __DIR__ . '/app-orders.php';
foreach($ACT['rest_api_init'] as $f)$f();
$n=0;$bad=0;function ok($c,$m){global $n,$bad;$n++;if(!$c){$bad++;echo "FAIL $m\n";}}
$pii=['shipping_first_name'=>'Zed','shipping_last_name'=>"O&#39;Test",'shipping_city'=>'Tampa','shipping_state'=>'FL','billing_email'=>'secret@example.com','billing_phone'=>'8135550100','shipping_address_1'=>'1 Secret St','shipping_postcode'=>'33601','total'=>'45.00','shipping_method'=>'USPS Ground','customer_note'=>"<b>Hi</b> there"];
$ORD=[10=>new Order(10,'processing',[new Item('Paw &amp; Star',2,3685),new Item('Hat',1,991)],$pii),11=>new Order(11,'on-hold',[new Item('Hat',1,991)],['billing_first_name'=>'Bill','billing_last_name'=>'Only','billing_city'=>'Ocala','billing_state'=>'FL']),12=>new Order(12,'completed',[new Item('Logo',1,3684)],$pii),13=>new Order(13,'failed',[new Item('Logo',1,3684)],$pii)];
$perm=$ROUTES['wcf/v1/app-orders/list']['permission_callback'];
ok(count($ROUTES)===4,'four routes'); foreach($ROUTES as $r)ok($r['methods']==='POST'&&$r['permission_callback']==='wcf_appo_allowed','post+key');
ok(!$perm(new Req('wcfo_'.str_repeat('a',64))),'no key saved'); ok(!$perm(new Req(null)),'no header');
$_POST=['wcf_appo_do'=>'make']; ob_start(); wcf_appo_page(); $html=ob_get_clean(); preg_match('/value="(wcfo_[0-9a-f]{64})"/',$html,$m); $key=$m[1]??''; ok($key!=='','key shown once');
ok(!str_contains(json_encode($OPT),substr($key,5)),'key itself not stored'); $_POST=[]; ob_start(); wcf_appo_page(); $h2=ob_get_clean(); ok(!str_contains($h2,$key)&&str_contains($h2,'Last used: not yet'),'not shown again');
ok($perm(new Req($key)),'right key'); ok(!$perm(new Req($key.'0')),'longer key'); ok(!$perm(new Req('wcfo_'.str_repeat('0',64))),'wrong key'); ok(!empty($OPT['wcf_appo_last_used']),'last used');
$CAN=false; $_POST=['wcf_appo_do'=>'make']; $before=$OPT['wcf_appo_key_hash']; ob_start(); wcf_appo_page(); ok(ob_get_clean()===''&&$OPT['wcf_appo_key_hash']===$before,'not admin'); $CAN=true; $_POST=[];
$l=wcf_appo_list(); $j=json_encode($l->data); ok(count($l->data['orders'])===3,'3 orders, no failed one'); ok($l->h['Cache-Control']==='no-store, private','no-store');
foreach(['secret@','8135550100','Secret St','33601','45.00'] as $x)ok(!str_contains($j,$x),"leak $x");
$o=$l->data['orders'][0]; ok($o['name']==="Zed O'Test"&&$o['city']==='Tampa'&&$o['note']==='Hi there','shape'); ok($o['items'][0]==['name'=>'Paw & Star','options'=>'','qty'=>2,'print'=>true]&&$o['items'][1]['print']===false,'items'); ok($o['placedAt']==='2026-12-22T13:15:00Z'&&$o['shippedAt']===null&&$o['printedAt']===null,'times');
ok($l->data['orders'][1]['name']==='Bill Only'&&$l->data['orders'][1]['city']==='Ocala','billing fallback'); ok($l->data['orders'][2]['tracking'][0]['number']==='9400ZZ'&&$l->data['orders'][2]['shippedAt']==='2026-12-22T17:00:00Z','shipped');
$p=fn($b)=>wcf_appo_printed(new Req($key,$b));
$r=$p(['order'=>10,'printed'=>true]); ok($r->status===200&&$r->data['order']['printedAt']!==null&&count($ORD[10]->notes)===1,'printed'); $at=$ORD[10]->meta['_wcf_printed_at'];
$r=$p(['order'=>10,'printed'=>true]); ok($r->status===200&&$ORD[10]->meta['_wcf_printed_at']===$at&&count($ORD[10]->notes)===1,'twice is once');
$r=$p(['order'=>10,'printed'=>false]); ok($r->data['order']['printedAt']===null&&count($ORD[10]->notes)===2,'undo');
ok($p(['order'=>11,'printed'=>true])->data['error']==='nothing_to_print','nothing to print'); ok($p(['order'=>12,'printed'=>true])->data['error']==='not_open','shipped'); ok($p(['order'=>99,'printed'=>true])->status===404,'missing');
foreach([null,[],['order'=>'10','printed'=>true],['order'=>10,'printed'=>1],['order'=>-1,'printed'=>true]] as $b)ok($p($b)->status===400,'bad body');
$q=fn($b)=>wcf_appo_sales(new Req($key,$b));
$r=$q(['after'=>'2026-01-01','page'=>1]); $j=json_encode($r->data); ok($r->status===200&&count($r->data['orders'])===3&&$r->data['pages']===1,'sales');
foreach(['Zed','secret@','8135550100','Secret St','Tampa','Hi there'] as $x)ok(!str_contains($j,$x),"sales leak $x");
$o=$r->data['orders'][0]; ok($o['state']==='FL'&&$o['zip']==='33601'&&$o['total']===45.0&&$o['date']==='2026-12-22'&&$o['items'][1]['name']==='Hat (all sizes)','sales row '.$j);
$ORD[10]->a['shipping_country']='CA'; $o=$q(['after'=>'2026-01-01','page'=>1])->data['orders'][0]; ok($o['state']===null&&$o['zip']===null,'abroad');
foreach([null,['after'=>'2026-1-1','page'=>1],['after'=>'2026-01-01'],['after'=>'2026-01-01','page'=>'1'],['after'=>'2026-01-01','page'=>0]] as $b)ok($q($b)->status===400,'sales bad body');
$m=fn($id,$to,$x=[])=>wcf_appo_status(new Req($key,['order'=>$id,'to'=>$to]+$x)); $ORD[10]->notes=[];
ok(wcf_appo_list()->data['changes']===false&&$m(10,'packed')->data['error']==='changes_off'&&!$ORD[10]->notes,'changes start off');
$CAN=false; $_POST=['wcf_appo_do'=>'changes','wcf_appo_changes'=>'1']; wcf_appo_page(); ok(!wcf_appo_changes(),'only an administrator switches it'); $CAN=true;
ob_start(); wcf_appo_page(); ok(str_contains(ob_get_clean(),' checked')&&wcf_appo_list()->data['changes']===true,'switched on');
$r=$m(10,'packed'); ok($r->data['order']['packedAt']!==null&&count($ORD[10]->notes)===1&&!$ORD[10]->moves,'packed is only a mark'); $m(10,'packed'); ok(count($ORD[10]->notes)===1,'packed twice is once');
ok($m(10,'unpacked')->data['order']['packedAt']===null,'unpacked'); $m(10,'packed'); $p(['order'=>10,'printed'=>true]); ok($p(['order'=>10,'printed'=>false])->data['order']['packedAt']===null,'not printed is not packed');
$r=$m(10,'hold'); ok($r->data['order']['status']==='on-hold'&&$r->data['order']['heldAt']!==null,'held'); ok($m(10,'shipped')->data['error']==='moved'&&$m(10,'hold')->data['error']==='moved','a held order stays put');
$r=$m(10,'unhold'); ok($r->data['order']['status']==='processing'&&$r->data['order']['heldAt']===null&&end($ORD[10]->moves)[2]===true&&!$FILT,'off hold without a second email');
ok($m(11,'unhold')->data['error']==='moved'&&$ORD[11]->status==='on-hold','an unpaid order is never moved'); foreach(['packed','hold','shipped','reopen'] as $t)ok($m(11,$t)->status===409,"unpaid $t"); ok($m(13,'reopen')->status===409&&$m(99,'packed')->status===404,'failed, missing');
$r=$m(10,'shipped',['carrier'=>'USPS','number'=>'9400ZZ']); ok($r->data['order']['status']==='completed'&&$r->data['order']['tracking'][0]['number']==='9400ZZ','shipped'); $said=$ORD[10]->notes[count($ORD[10]->notes)-2];
ok(preg_match('/shipped via (.+?) on .+? with tracking number ([A-Za-z0-9\-]+)/i',$said,$x)&&$x[1]==='USPS'&&$x[2]==='9400ZZ'&&str_starts_with($said,'TO CUSTOMER'),'note the shop emails can read');
ok($m(10,'reopen')->data['order']['status']==='processing','opened again'); $n0=count($ORD[10]->notes); $r=$m(10,'shipped'); ok($r->data['order']['tracking']===[]&&count($ORD[10]->notes)===$n0+1&&!str_starts_with(end($ORD[10]->notes),'TO'),'handed over: old number gone, no tracking note');
$TRACK[]=['carrier'=>'UPS','number'=>'1ZNEW']; ok(array_column(wcf_appo_shape($ORD[10])['tracking'],'number')===['1ZNEW'],'only the new number');
foreach([['order'=>10],['order'=>10,'to'=>'refunded'],['order'=>'10','to'=>'packed'],['order'=>10,'to'=>'shipped','carrier'=>'USPS'],['order'=>10,'to'=>'shipped','number'=>'9400'],['order'=>10,'to'=>'shipped','carrier'=>'Pony','number'=>'9400'],['order'=>10,'to'=>'shipped','carrier'=>'USPS','number'=>'<b>9400'],['order'=>10,'to'=>'packed','carrier'=>'USPS','number'=>'9400']] as $b)ok(wcf_appo_status(new Req($key,$b))->status===400,'status bad body '.json_encode($b));
$_POST=['wcf_appo_do'=>'changes']; ob_start(); wcf_appo_page(); ob_get_clean(); ok(!wcf_appo_changes(),'switched back off');
$_POST=['wcf_appo_do'=>'off']; ob_start(); wcf_appo_page(); ob_get_clean(); ok(!$perm(new Req($key)),'off');
echo "$n checks, $bad failed\n";
exit($bad ? 1 : 0);
