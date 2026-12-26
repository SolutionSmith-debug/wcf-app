<?php
/**
 * One shipping email instead of three (Seth, Dec 25 2026). WPCode > PHP snippet, run everywhere, WITHOUT this first line.
 *
 * A shipped order used to send the customer ShipStation's email, WooCommerce's "a note has been added" and WooCommerce's
 * "on its way". Only the last one stays, and it had no tracking number, so this puts it there. ShipStation's own email is
 * switched off in ShipStation, only after this is on.
 *
 * The note email is held back only for a tracking note, and only when the number really was in the "on its way" email.
 * If it wasn't (part of an order shipped, or that email is off), the note goes out as before. Notes staff write are untouched.
 */
if ( ! defined( 'ABSPATH' ) ) { exit; }

add_filter( 'woocommerce_email_enabled_customer_note', 'wcf_one_email_hold', 99, 3 );
add_action( 'woocommerce_email_before_order_table', 'wcf_one_email_tracking', 5, 4 );
add_action( 'shutdown', 'wcf_one_email_release', 1 );

/** held: tracking notes waiting to see whether they are needed, by order. shown: numbers the "on its way" email carried. */
function &wcf_one_email_state() {
	static $s = array( 'held' => array(), 'shown' => array(), 'releasing' => false );
	return $s;
}

/** The number in a tracking note, from ShipStation or the staff app. Null for any other note. */
function wcf_one_email_number( $note ) {
	return preg_match( '/ shipped via .+ with tracking number ([A-Za-z0-9-]{4,60})(?: \(Shipstation\))?\.?\s*$/s', trim( wp_strip_all_tags( (string) $note ) ), $m ) ? $m[1] : null;
}

function wcf_one_email_hold( $on, $order = null, $email = null ) {
	$s = &wcf_one_email_state();
	if ( ! $on || $s['releasing'] || ! is_object( $order ) || ! is_object( $email ) || empty( $email->customer_note ) ) { return $on; }
	$number = wcf_one_email_number( $email->customer_note );
	if ( null === $number ) { return $on; }
	$s['held'][] = array( 'order' => $order->get_id(), 'number' => $number, 'note' => $email->customer_note );
	return false;
}

function wcf_one_email_link( $carrier, $number ) {
	$at = array(
		'USPS'  => 'https://tools.usps.com/go/TrackConfirmAction?tLabels=',
		'UPS'   => 'https://www.ups.com/track?tracknum=',
		'FEDEX' => 'https://www.fedex.com/fedextrack/?trknbr=',
	);
	$c = strtoupper( trim( $carrier ) );
	return isset( $at[ $c ] ) ? $at[ $c ] . rawurlencode( $number ) : '';
}

function wcf_one_email_tracking( $order, $to_admin = false, $plain = false, $email = null ) {
	if ( $to_admin || ! is_object( $order ) || ! is_object( $email ) || ! isset( $email->id ) || 'customer_completed_order' !== $email->id ) { return; }
	// The staff app's list leaves out numbers from before an order was opened again.
	$list = function_exists( 'wcf_appo_tracking' ) ? wcf_appo_tracking( $order ) : ( function_exists( 'wcf_shop_tracking' ) ? wcf_shop_tracking( $order ) : array() );
	$s = &wcf_one_email_state();
	foreach ( (array) $list as $t ) {
		$carrier = isset( $t['carrier'] ) ? (string) $t['carrier'] : '';
		$number  = isset( $t['number'] ) ? (string) $t['number'] : '';
		if ( '' === $number ) { continue; }
		$link = wcf_one_email_link( $carrier, $number );
		if ( $plain ) {
			echo "\n" . wp_strip_all_tags( trim( $carrier . ' tracking number: ' ) . ' ' . $number ) . ( $link ? "\n" . $link : '' ) . "\n\n";
		} else {
			echo '<p style="margin:0 0 12px;"><strong>' . esc_html( trim( $carrier . ' tracking number' ) ) . ':</strong> ' . esc_html( $number ) . '</p>';
			if ( $link ) {
				echo '<p style="margin:0 0 24px;"><a href="' . esc_url( $link ) . '" style="display:inline-block;background-color:#DB0000;color:#ffffff;font-weight:bold;text-decoration:none;padding:12px 22px;">Track your package</a></p>';
			}
		}
		$s['shown'][] = $order->get_id() . ':' . $number;
	}
}

/** Sends any held note whose number the customer didn't get. */
function wcf_one_email_release() {
	$s = &wcf_one_email_state();
	if ( ! $s['held'] || ! function_exists( 'WC' ) ) { return; }
	$held = $s['held'];
	$s['held'] = array();
	$s['releasing'] = true;
	foreach ( $held as $h ) {
		if ( in_array( $h['order'] . ':' . $h['number'], $s['shown'], true ) ) { continue; }
		$all = WC()->mailer()->get_emails();
		if ( isset( $all['WC_Email_Customer_Note'] ) ) { $all['WC_Email_Customer_Note']->trigger( array( 'order_id' => $h['order'], 'customer_note' => $h['note'] ) ); }
	}
	$s['releasing'] = false;
}
