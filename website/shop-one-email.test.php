<?php
// Checks website/shop-one-email.php without a website. Everything here is made up. Run: php website/shop-one-email.test.php
define('ABSPATH','/x');
$F=[];$A=[];function add_filter($h,$f,$p=10,$n=1){global $F;$F[$h]=$f;}function add_action($h,$f,$p=10,$n=1){global $A;$A[$h]=$f;}
function wp_strip_all_tags($s){return trim(strip_tags($s));}function esc_html($s){return htmlspecialchars($s,ENT_QUOTES);}function esc_url($s){return str_replace('&','&#038;',$s);}
class O{function __construct(public $id){}function get_id(){return $this->id;}}
$SENT=[];$TRACK=[];function wcf_appo_tracking($o){global $TRACK;return $TRACK[$o->get_id()]??[];}
class Note{public $id='customer_note';public $customer_note='';function trigger($a){global $F,$SENT;$this->customer_note=$a['customer_note'];if($F['woocommerce_email_enabled_customer_note'](true,new O($a['order_id']),$this))$SENT[]=[$a['order_id'],$a['customer_note']];}}
class M{public $n;function __construct(){$this->n=new Note;}function mailer(){return $this;}function get_emails(){return ['WC_Email_Customer_Note'=>$this->n];}}
$WC=new M;function WC(){global $WC;return $WC;}
require __DIR__.'/shop-one-email.php';
$n=0;$bad=0;function ok($c,$m){global $n,$bad;$n++;if(!$c){$bad++;echo "FAIL $m\n";}}
$note=fn($id,$t)=>$WC->n->trigger(['order_id'=>$id,'customer_note'=>$t]);
$done=function($id,$email='customer_completed_order',$plain=false,$admin=false){global $A;ob_start();$A['woocommerce_email_before_order_table'](new O($id),$admin,$plain,(object)['id'=>$email]);return ob_get_clean();};
$end=fn()=>$A['shutdown']();
$ship='Pin &ndash; 1&quot; x 1 shipped via USPS on December 25, 2026 with tracking number 9300ZZTEST01.';
$TRACK=[1=>[['carrier'=>'USPS','number'=>'9300ZZTEST01']],5=>[['carrier'=>'Carrier <b>','number'=>'AB<12']]];
$note(1,$ship);ok(!$SENT,'a tracking note is held');$h=$done(1);ok(str_contains($h,'9300ZZTEST01')&&str_contains($h,'tools.usps.com')&&str_contains($h,'Track your package'),'the kept email has the number');$end();ok(!$SENT,'no second email');
$note(2,$ship);$end();ok(count($SENT)===1&&$SENT[0][0]===2,'part of an order: the note goes out');$end();ok(count($SENT)===1,'once');$SENT=[];
$note(3,$ship);$done(3);$end();ok(count($SENT)===1,'no number in the kept email: the note goes out');$SENT=[];
foreach(['Your cap is back in stock.','It shipped via USPS yesterday','Hi, your tracking number is 9300ZZTEST01, call us.'] as $t){$note(1,$t);ok(array_pop($SENT)===[1,$t],'a staff note goes out: '.$t);}
$note(4,'Items shipped via UPS on December 25, 2026 with tracking number 1ZTEST (Shipstation).');ok(!$SENT,'the other wording is held');$end();ok(count($SENT)===1,'and let go');
foreach([$done(1,'customer_processing_order'),$done(1,'customer_completed_order',false,true),$done(9)] as $x)ok($x==='','nothing elsewhere');
$p=$done(1,'customer_completed_order',true);ok(str_contains($p,'USPS tracking number: 9300ZZTEST01')&&!str_contains($p,'<'),'plain text');
$x=$done(5);ok(!str_contains($x,'<b>')&&!str_contains($x,'AB<12')&&!str_contains($x,'href'),'escaped, no link for a carrier we do not know');
ok($F['woocommerce_email_enabled_customer_note'](false,new O(1),$WC->n)===false,'off stays off');
echo $bad?"$bad of $n failed\n":"all $n ok\n";exit($bad?1:0);
