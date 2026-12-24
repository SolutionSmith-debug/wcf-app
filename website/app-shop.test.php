<?php
// Checks website/app-shop.php without a website: stands in for the few WordPress and WooCommerce functions it calls.
// Every product here is made up. Run: php website/app-shop.test.php
define('ABSPATH','/x'); define('IMAGE_LIB',1);
$OPT=['woocommerce_weight_unit'=>'lbs']; $ROUTES=[]; $ACT=[]; $FIL=[]; $P=[]; $T=[]; $CAN=true; $WENT=null; $NOTICES=[]; $TERMS=['product_cat'=>[1=>'Hats',2=>'Shirts'],'product_shipping_class'=>[5=>'Light']];
function get_option($k,$d=false){global $OPT;return $OPT[$k]??$d;} function update_option($k,$v,$a=null){global $OPT;$OPT[$k]=$v;} function delete_option($k){global $OPT;unset($OPT[$k]);}
function add_action($h,$f,$p=10,$n=1){global $ACT;$ACT[$h][]=[$f,$p];} function add_filter($h,$f,$p=10,$n=1){global $FIL;$FIL[$h][]=$f;} function register_rest_route($ns,$p,$a){global $ROUTES;$ROUTES["$ns$p"]=$a;}
function add_submenu_page(...$a){} function current_user_can($c){global $CAN;return $CAN;} function check_admin_referer($x){return true;} function wp_nonce_field($x){} function nocache_headers(){}
function esc_html($s){return htmlspecialchars($s,ENT_QUOTES);} function esc_attr($s){return htmlspecialchars($s,ENT_QUOTES);} function wp_json_encode($x){return json_encode($x);}
function wp_strip_all_tags($s){return trim(strip_tags($s));} function sanitize_text_field($s){return trim(preg_replace('/\s+/',' ',strip_tags($s)));} function sanitize_textarea_field($s){return trim(strip_tags($s));} function strip_shortcodes($s){return preg_replace('/\[[^\]]*\]/','',$s);}
function get_terms($q){global $TERMS;$o=[];foreach($TERMS[$q['taxonomy']] as $i=>$n)$o[]=(object)['term_id'=>$i,'name'=>$n];return $o;} function term_exists($i,$t){global $TERMS;return isset($TERMS[$t][$i])?['term_id'=>$i]:null;}
function wc_get_weight($w,$to,$from=''){$g=['oz'=>28.349523125,'lbs'=>453.59237];$from=$from?:get_option('woocommerce_weight_unit');return $w*$g[$from]/$g[$to];}
function wp_get_attachment_image_url($i,$s){return "https://shop.example.org/wp-content/uploads/$i.jpg";} function wc_get_formatted_variation($v,$a,$b){return implode(', ',array_map(fn($k,$x)=>ucfirst(substr($k,13)).': '.$x,array_keys($v->a),$v->a));}
function set_transient($k,$v,$t){global $T;$T[$k]=[$v,$t];return true;} function get_transient($k){global $T;return $T[$k][0]??false;} function delete_transient($k){global $T;unset($T[$k]);}
function wc_add_notice($m,$t){global $NOTICES;$NOTICES[]=$m;} function wc_get_cart_url(){return 'cart';} function wc_get_checkout_url(){return 'checkout';} function wcf_msh_go($u){global $WENT;$WENT=$u;}
function wp_upload_bits($n,$x,$b){global $UP;$UP=[$n,$b];return ['file'=>"/tmp/$n",'error'=>false];} function wp_insert_attachment($a,$f,$p){return 900;} function is_wp_error($x){return false;} function wp_update_attachment_metadata(...$a){} function wp_generate_attachment_metadata(...$a){return [];} function update_post_meta(...$a){}
class WP_REST_Response{public $h=[];function __construct(public $data,public $status){} function header($k,$v){$this->h[$k]=$v;}}
class Req{function __construct(public $key,public $body=null){} function get_header($h){return $h==='X-WCF-Shop-Key'?$this->key:null;} function get_json_params(){return $this->body;}}
class WC_Product_Variable{static function sync($id){}}
class WC_Product_Simple{public $d=['type'=>'simple','status'=>'publish','name'=>'','regular_price'=>'','sale_price'=>'','stock_status'=>'instock','manage_stock'=>false,'stock_quantity'=>null,'weight'=>'','category_ids'=>[],'shipping_class_id'=>0,'image_id'=>0,'short_description'=>'','description'=>'','parent'=>0]; public $meta=[]; public $a=[]; public $kids=[]; public $id=0;
 function __construct($d=[]){$this->d=$d+$this->d;} function get_id(){return $this->id;} function is_type($t){return $this->d['type']===$t;} function get_meta($k){return $this->meta[$k]??'';} function update_meta_data($k,$v){$this->meta[$k]=$v;} function delete_meta_data($k){unset($this->meta[$k]);}
 function managing_stock(){return (bool)$this->d['manage_stock'];} function backorders_allowed(){return false;} function is_sold_individually(){return false;} function is_in_stock(){return $this->d['stock_status']==='instock';} function get_price(){return $this->d['sale_price']!==''?$this->d['sale_price']:$this->d['regular_price'];} function is_on_sale(){return $this->d['sale_price']!=='';}
 function get_children(){return $this->kids;} function get_variation_attributes(){return $this->a;} function get_parent_id(){return $this->d['parent'];}
 function __call($m,$x){$k=substr($m,4);if(str_starts_with($m,'get_'))return $this->d[$k];$this->d[$k]=$x[0];} function save(){global $P;if(!$this->id)$this->id=max(array_keys($P))+1;$P[$this->id]=clone $this;return $this->id;}}
function add($id,$d,$mark=false,$a=[]){global $P;$p=new WC_Product_Simple($d);$p->id=$id;$p->a=$a;if($mark)$p->meta['_wcf_members_shop']='yes';$P[$id]=$p;return $p;}
function wc_get_product($id){global $P;return isset($P[$id])?clone $P[$id]:false;}
function wc_get_products($q){global $P;return array_values(array_filter($P,fn($p)=>in_array($p->d['type'],$q['type'])&&in_array($p->d['status'],$q['status'])&&(empty($q['meta_key'])||$p->get_meta($q['meta_key'])===$q['meta_value'])));}
class Session{public $d=[];function get($k){return $this->d[$k]??null;}function set($k,$v){$this->d[$k]=$v;}function set_customer_session_cookie($x){}}
class Cart{public $l=[];function get_cart(){return $this->l;}function remove_cart_item($k){unset($this->l[$k]);}function add_to_cart($p,$q,$v=0,$a=[],$x=[]){if(!wcf_msh_may_buy(wc_get_product($p)->d['status']==='publish',wc_get_product($v?:$p)))return false;$this->l[]=['product_id'=>$p,'variation_id'=>$v,'quantity'=>$q]+$x;return 'k';}}
class WCx{public $session;public $cart;} $WC=new WCx; function WC(){global $WC;return $WC;}
require __DIR__ . '/app-shop.php';
foreach($ACT['rest_api_init'] as $f)$f[0]();
$n=0;$bad=0;function ok($c,$m){global $n,$bad;$n++;if(!$c){$bad++;echo "FAIL $m\n";}}
add(10,['name'=>'Cap &amp; Star','regular_price'=>'25','weight'=>'0.5','category_ids'=>[1],'shipping_class_id'=>5]);
add(11,['name'=>'Coin','regular_price'=>'18.50','sale_price'=>'15','manage_stock'=>true,'stock_quantity'=>3,'status'=>'private'],true);
$s=add(12,['name'=>'Shirt','type'=>'variable'],true); $s->kids=[121,122,123]; foreach([121=>'S',122=>'M',123=>''] as $i=>$z)add($i,['type'=>'variation','regular_price'=>'24','parent'=>12],false,['attribute_size'=>$z]);
add(13,['name'=>'Draft','status'=>'draft']); add(14,['name'=>'Odd','status'=>'private','regular_price'=>'5']); add(15,['name'=>'Bundle','type'=>'grouped']); add(16,['name'=>'Styled','regular_price'=>'9','short_description'=>'<p>See <a href="/x">this</a></p>']);
ok(count($ROUTES)===5,'five routes'); foreach($ROUTES as $r)ok($r['methods']==='POST'&&$r['permission_callback']==='wcf_msh_allowed','post+key');
$perm=$ROUTES['wcf/v1/app-shop/save']['permission_callback'];
ok(!$perm(new Req('wcfs_'.str_repeat('a',64))),'no key saved'); ok(!$perm(new Req(null)),'no header');
$page=function($do,$more=[]){$_POST=['wcf_msh_do'=>$do]+$more;ob_start();wcf_msh_page();$_POST=[];return ob_get_clean();};
$CAN=false; ok($page('make')===''&&!isset($OPT['wcf_msh_key_hash']),'not admin'); $CAN=true;
preg_match('/value="(wcfs_[0-9a-f]{64})"/',$page('make'),$m); $key=$m[1]??''; ok($key!=='','key shown'); ok(!str_contains(json_encode($OPT),substr($key,5)),'only its hash kept'); ok(!str_contains($page(''),$key),'shown once');
ok($perm(new Req($key))&&!$perm(new Req($key.'0'))&&!$perm(new Req('wcfs_'.str_repeat('0',64))),'the right key only');
$call=fn($f,$b=null)=>$f(new Req($key,$b)); $save=fn($b)=>$call('wcf_msh_save',$b); $see=fn($id)=>wcf_msh_staff(wc_get_product($id));
// both switches start off
ok($save(['id'=>10,'version'=>$see(10)['version'],'changes'=>['price'=>2600]])->data['error']==='changes_off','changes off'); ok($call('wcf_msh_save_picture',[])->data['error']==='changes_off','picture off');
ok($call('wcf_msh_catalog')->data['error']==='closed'&&$call('wcf_msh_checkout',['items'=>[['id'=>11,'qty'=>1]]])->data['error']==='closed','shop closed');
// staff list
$l=wcf_msh_products(); $by=array_column($l->data['products'],null,'id'); ok($l->h['Cache-Control']==='no-store, private','no-store'); ok(array_keys($by)===[10,11,12,13,14,16],'simple and variable only'); ok(!$l->data['canChange']&&!$l->data['membersOpen'],'says both are off');
ok($by[10]['name']==='Cap & Star'&&$by[10]['price']===2500&&$by[10]['qty']===null&&$by[10]['ounces']===8.0&&$by[10]['place']==='website','cap'); ok($by[11]['place']==='members'&&$by[11]['sale']===1500&&$by[11]['qty']===3,'coin'); ok($by[12]['place']==='both'&&array_column($by[12]['choices'],'id')===[121,122],'open-ended choice left out'); ok($by[13]['place']==='hidden'&&$by[14]['place']==='hidden','hidden'); ok($by[16]['styled']&&!$by[10]['styled'],'styled');
$page('switches',['changes'=>'on','checkout'=>'on']); ok(wcf_msh_products()->data['canChange'],'switched on');
// saving
$ch=fn($id,$c)=>$save(['id'=>$id,'version'=>$see($id)['version'],'changes'=>$c]);
$old=$see(10)['version']; $r=$ch(10,['price'=>2699,'sale'=>1999,'qty'=>4]); ok($r->status===200&&$r->data['product']['price']===2699&&$P[10]->d['regular_price']==='26.99'&&$P[10]->d['sale_price']==='19.99'&&$P[10]->d['stock_quantity']===4,'saved');
ok($save(['id'=>10,'version'=>$old,'changes'=>['price'=>1000]])->data['error']==='changed'&&$P[10]->d['regular_price']==='26.99','an old look is refused'); $v=$see(10)['version']; $P[10]->d['stock_quantity']=3; ok($save(['id'=>10,'version'=>$v,'changes'=>['qty'=>4]])->data['error']==='changed','a sale since is noticed');
foreach([['price'=>49,'bad_price'],['price'=>500001,'bad_price'],['price'=>'2500','bad_price'],['price'=>null,'bad_price'],['sale'=>2699,'bad_sale'],['price'=>1999,'bad_sale'],['qty'=>-1,'bad_qty'],['name'=>' <b></b> ','bad_name'],['text'=>str_repeat('x',1001),'bad_text'],['ounces'=>0,'bad_weight'],['category'=>99,'bad_category'],['shipClass'=>99,'bad_ship_class'],['place'=>'trash','bad_request'],['status'=>'publish','bad_request'],['choices'=>[['id'=>121,'price'=>100]],'bad_request']] as $x){$w=array_pop($x);$b=json_encode($P[10]->d);$r=$ch(10,$x);ok($r->status===400&&$r->data['error']===$w&&json_encode($P[10]->d)===$b,'refused '.json_encode($x));}
ok($ch(16,['text'=>'Plain'])->data['error']==='styled'&&$ch(16,['price'=>1000])->status===200,'styled words stay'); $r=$ch(10,['text'=>"Hi <b>x</b>\n[gallery]"]); ok(!str_contains($P[10]->d['short_description'],'[')&&$r->data['product']['text']==="Hi x\n[gallery]"&&!$r->data['product']['styled'],'no shortcode, reads back the same');
ok($ch(13,['place'=>'website'])->data['error']==='needs_price'&&$P[13]->d['status']==='draft','needs a price'); foreach(['members'=>['private','yes'],'both'=>['publish','yes'],'website'=>['publish',''],'hidden'=>['draft','']] as $pl=>$w){$r=$ch(10,['place'=>$pl]);ok($r->data['product']['place']===$pl&&$P[10]->d['status']===$w[0]&&$P[10]->get_meta('_wcf_members_shop')===$w[1],"place $pl");}
ok($ch(12,['price'=>100])->status===400,'no price on the whole'); ok($ch(12,['choices'=>[['id'=>121,'price'=>2600],['id'=>122,'price'=>1]]])->data['error']==='bad_price'&&$P[121]->d['regular_price']==='24','all or nothing'); ok($ch(12,['choices'=>[['id'=>10,'price'=>2600]]])->status===400,"another product's id"); ok($ch(12,['choices'=>[['id'=>121,'price'=>2600,'qty'=>2]]])->status===200&&$P[121]->d['regular_price']==='26.00','one choice');
ok($save(['id'=>99,'version'=>'x','changes'=>['price'=>100]])->status===404&&$save(['id'=>15,'version'=>'x','changes'=>['price'=>100]])->status===404,'missing, or another kind'); foreach([null,[],['id'=>10],['changes'=>['price'=>100]],['id'=>10,'changes'=>[]]] as $b)ok($save($b)->status===400,'bad body');
$new=['name'=>'New','price'=>1000,'ounces'=>3,'category'=>1]; ok($save(['id'=>null,'changes'=>$new])->data['error']==='bad_ship_class','needs a package size'); $r=$save(['id'=>null,'changes'=>$new+['shipClass'=>5]]); ok($r->status===200&&$r->data['product']['place']==='hidden'&&$P[$r->data['product']['id']]->d['status']==='draft','a new one starts hidden');
// picture
$pic=fn($j)=>$call('wcf_msh_save_picture',['id'=>10,'version'=>$see(10)['version'],'jpeg'=>$j]); ok($pic(base64_encode('<?php echo 1;'))->data['error']==='bad_file'&&$pic('***')->data['error']==='bad_file','not a picture');
// members
$ch(10,['place'=>'website']); $c=$call('wcf_msh_catalog')->data['products']; ok(array_column($c,'id')===[11,12],'only the members\' shop'); ok($c[0]['only']&&$c[0]['offers'][0]===['id'=>11,'name'=>'','price'=>1500,'was'=>1850,'most'=>3]&&!$c[1]['only']&&count($c[1]['offers'])===2,'offers'); ok(!str_contains(json_encode($c),'qty'),'no stock counts');
$out=fn($i)=>$call('wcf_msh_checkout',['items'=>$i]);
ok($out([['id'=>11,'qty'=>4]])->data===['error'=>'not_available','items'=>[11]],'more than are left'); foreach([10,12,13,14,123,99] as $id)ok($out([['id'=>$id,'qty'=>1]])->data['error']==='not_available',"not in the members' shop: $id");
foreach([[],[['id'=>11,'qty'=>0]],[['id'=>11,'qty'=>11]],[['id'=>'11','qty'=>1]],[['id'=>11,'qty'=>1],['id'=>11,'qty'=>1]],'x'] as $i)ok($out($i)->status===400,'bad items');
$r=$out([['id'=>11,'qty'=>2],['id'=>121,'qty'=>1]]); $t=$r->data['ticket']; ok(preg_match('/^[0-9a-f]{64}$/',$t)===1&&!str_contains(json_encode($T),$t),'only the ticket\'s hash is kept');
// at the website
$fresh=function(){global $WC,$WENT,$NOTICES;$WC->session=new Session;$WC->cart=new Cart;$WC->cart->l['own']=['product_id'=>16,'quantity'=>1];$WENT=null;$NOTICES=[];}; $arrive=function($t){$_GET=['wcf-members-cart'=>$t];wcf_msh_arrive();$_GET=[];};
$fresh(); wcf_msh_arrive(); ok($WENT===null,'ordinary pages are left alone'); ok(wcf_msh_may_buy(false,wc_get_product(11))===false,'a stranger can\'t buy it');
$arrive($t); ok($WENT==='checkout'&&count($WC->cart->l)===2&&!isset($WC->cart->l['own']),'the cart is exactly what the app sent'); ok(wcf_msh_may_buy(false,wc_get_product(11))===true,'may buy now'); ok(wcf_msh_may_buy(false,wc_get_product(13))===false&&wcf_msh_may_buy(false,wc_get_product(14))===false,'but not a draft or a plain private one');
$WC->session->d['wcf_msh_until']=time()-1; ok(wcf_msh_may_buy(false,wc_get_product(11))===false,'for 2 hours'); $fresh(); $arrive($t); ok($WENT==='cart'&&count($WC->cart->l)===1&&count($NOTICES)===1,'a ticket works once'); foreach(['x',['a'],str_repeat('0',64)] as $b){$fresh();$arrive($b);ok($WENT==='cart'&&wcf_msh_may_buy(false,wc_get_product(11))===false,'made-up ticket');}
$t=$out([['id'=>11,'qty'=>1]])->data['ticket']; $fresh(); $arrive($t); $t=$out([['id'=>11,'qty'=>2]])->data['ticket']; $arrive($t); ok(count($WC->cart->l)===1,'coming back replaces what the app put in'); $page('switches',['changes'=>'on']); ok(wcf_msh_may_buy(false,wc_get_product(11))===false,'closing the shop closes it for everyone');
$page('off'); ok(!$perm(new Req($key))&&!wcf_msh_can_change()&&!wcf_msh_can_check_out(),'off');
echo "$n checks, $bad failed\n";
exit($bad ? 1 : 0);
