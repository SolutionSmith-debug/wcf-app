<?php
/**
 * WCF Shop: Orders link for the WCF staff app. Built Dec 22 2026 (Seth's OK, Dec 22 2026).
 * Lets WCF's own staff app do four things and nothing else:
 *   POST /wp-json/wcf/v1/app-orders/list      open orders, and orders shipped in the last 30 days
 *   POST /wp-json/wcf/v1/app-orders/printed   {"order":123,"printed":true|false}  set or undo the "printed" mark
 *   POST /wp-json/wcf/v1/app-orders/status    {"order":123,"to":"packed"}  move an order along (the switch below; off at first)
 *   POST /wp-json/wcf/v1/app-orders/sales     {"after":"2026-01-01","page":1}  shop totals for the Development page
 * Printed is the SAME mark the print-ticket email sets (order meta _wcf_printed_at + an order note, snippet 3725).
 * Shipped is WooCommerce Completed, which ShipStation sets; tracking is read from ShipStation's note (snippet 3722).
 * status takes: packed, unpacked (a mark and a private note); hold, unhold (On hold and back to Processing, with no email to the
 * customer); shipped (Completed, with a carrier and tracking number if there is one: WooCommerce emails the customer); reopen
 * (Completed back to Processing, no email). It never touches an order waiting for payment, cancels, refunds or changes a price.
 * list, printed and status send: order number, status and times, the name and city/state it ships to, items, shipping method,
 * the customer's note, tracking. sales sends: order number, date, status, total, refunds, products, state and 5-digit
 * ZIP code, with no name (Seth's OK, Dec 22 2026: one key for both). Never an email address, phone number, street
 * address or payment detail.
 * The app proves itself with a key (header X-WCF-App-Key). Only the key's SHA-256 is kept here. An administrator makes
 * it on WooCommerce > WCF App Link, where it is shown once and can be switched off at any time. No key = always refused.
 * POST only, even for reading: the host's network keeps copies of GET answers.
 * Shoppers see no change. Source: website/app-orders.php in the wcf-app repository. Prefix wcf_appo_.
 * Undo: "Switch off" on that page, or deactivate this snippet.
 */
if ( ! defined( 'ABSPATH' ) ) { return; }

define( 'WCF_APPO_SHIPPED_DAYS', 30 );
define( 'WCF_APPO_MAX', 200 );

/* ---------- the key ---------- */
function wcf_appo_allowed( $r ) {
	$hash = get_option( 'wcf_appo_key_hash' );
	$key  = $r->get_header( 'X-WCF-App-Key' );
	if ( ! is_string( $hash ) || 64 !== strlen( $hash ) || ! is_string( $key ) || ! preg_match( '/^wcfo_[0-9a-f]{64}$/', $key ) ) { return false; }
	if ( ! hash_equals( $hash, hash( 'sha256', $key ) ) ) { return false; }
	if ( time() - (int) get_option( 'wcf_appo_last_used', 0 ) > 600 ) { update_option( 'wcf_appo_last_used', time(), false ); }
	return true;
}

/* ---------- one order, only the fields the app shows ---------- */
function wcf_appo_time( $d ) { return $d ? gmdate( 'Y-m-d\TH:i:s\Z', $d->getTimestamp() ) : null; }
function wcf_appo_text( $s, $max ) {
	$s = html_entity_decode( wp_strip_all_tags( (string) $s ), ENT_QUOTES, 'UTF-8' );
	return mb_substr( trim( $s ), 0, $max );
}
/** The same test the print ticket uses, so both always agree on what needs printing. */
function wcf_appo_to_print( $item ) {
	if ( function_exists( 'wcf_pt_is_ornament' ) ) { return (bool) wcf_pt_is_ornament( $item ); }
	$pid = $item->get_product_id();
	return $pid && has_term( 93, 'product_cat', $pid );
}
function wcf_appo_print_count( $o ) {
	$n = 0;
	foreach ( $o->get_items() as $it ) { if ( wcf_appo_to_print( $it ) ) { $n += (int) $it->get_quantity(); } }
	return $n;
}
/** When a mark was set, or null. */
function wcf_appo_mark( $o, $key ) {
	$at = $o->get_meta( $key );
	$at = is_string( $at ) && '' !== $at ? strtotime( $at ) : 0;
	return $at ? gmdate( 'Y-m-d\TH:i:s\Z', $at ) : null;
}
/** Tracking numbers, without the ones from before the order was opened again. */
function wcf_appo_tracking( $o ) {
	if ( ! function_exists( 'wcf_shop_tracking' ) ) { return array(); }
	$old = $o->get_meta( '_wcf_old_tracking' );
	$old = is_array( $old ) ? $old : array();
	return array_slice( array_values( array_filter( wcf_shop_tracking( $o ), function ( $t ) use ( $old ) { return ! in_array( $t['number'], $old, true ); } ) ), 0, 5 );
}
function wcf_appo_shape( $o ) {
	$items = array();
	foreach ( $o->get_items() as $it ) {
		$items[] = array(
			'name'    => wcf_appo_text( $it->get_name(), 120 ),
			'options' => wcf_appo_text( function_exists( 'wcf_pt_options' ) ? wcf_pt_options( $it ) : '', 200 ),
			'qty'     => (int) $it->get_quantity(),
			'print'   => wcf_appo_to_print( $it ),
		);
	}
	$name = trim( $o->get_shipping_first_name() . ' ' . $o->get_shipping_last_name() );
	if ( '' === $name ) { $name = trim( $o->get_billing_first_name() . ' ' . $o->get_billing_last_name() ); }
	$ships    = '' !== trim( $o->get_shipping_city() . $o->get_shipping_state() );
	$tracking = array();
	if ( 'completed' === $o->get_status() && function_exists( 'wcf_shop_tracking' ) ) {
		foreach ( wcf_appo_tracking( $o ) as $t ) {
			$tracking[] = array( 'carrier' => wcf_appo_text( $t['carrier'], 40 ), 'number' => wcf_appo_text( $t['number'], 60 ) );
		}
	}
	return array(
		'id'            => $o->get_id(),
		'number'        => (string) $o->get_order_number(),
		'status'        => $o->get_status(),
		'placedAt'      => wcf_appo_time( $o->get_date_created() ),
		'shippedAt'     => 'completed' === $o->get_status() ? wcf_appo_time( $o->get_date_completed() ) : null,
		'printedAt'     => wcf_appo_mark( $o, '_wcf_printed_at' ),
		'packedAt'      => wcf_appo_mark( $o, '_wcf_packed_at' ),
		'heldAt'        => 'on-hold' === $o->get_status() ? wcf_appo_mark( $o, '_wcf_held_at' ) : null,
		'name'          => wcf_appo_text( $name, 80 ),
		'city'          => wcf_appo_text( $ships ? $o->get_shipping_city() : $o->get_billing_city(), 60 ),
		'state'         => wcf_appo_text( $ships ? $o->get_shipping_state() : $o->get_billing_state(), 30 ),
		'shipping'      => wcf_appo_text( $o->get_shipping_method(), 80 ),
		'note'          => wcf_appo_text( $o->get_customer_note(), 500 ),
		'items'         => $items,
		'inShipStation' => 'yes' === $o->get_meta( '_shipstation_exported' ),
		'tracking'      => $tracking,
	);
}

/* ---------- the routes ---------- */
function wcf_appo_answer( $data, $status = 200 ) {
	$res = new WP_REST_Response( $data, $status );
	$res->header( 'Cache-Control', 'no-store, private' );
	return $res;
}
function wcf_appo_list() {
	$base    = array( 'type' => 'shop_order', 'limit' => WCF_APPO_MAX, 'orderby' => 'date' );
	$open    = wc_get_orders( $base + array( 'status' => array( 'wc-processing', 'wc-on-hold' ), 'order' => 'ASC' ) );
	$shipped = wc_get_orders( $base + array( 'status' => array( 'wc-completed' ), 'date_completed' => '>' . ( time() - WCF_APPO_SHIPPED_DAYS * DAY_IN_SECONDS ), 'order' => 'DESC' ) );
	return wcf_appo_answer( array(
		'version'     => 2,
		'changes'     => wcf_appo_changes(),
		'asOf'        => gmdate( 'Y-m-d\TH:i:s\Z' ),
		'shippedDays' => WCF_APPO_SHIPPED_DAYS,
		'truncated'   => count( $open ) >= WCF_APPO_MAX || count( $shipped ) >= WCF_APPO_MAX,
		'orders'      => array_map( 'wcf_appo_shape', array_merge( $open, $shipped ) ),
	) );
}
function wcf_appo_printed( $r ) {
	$b = $r->get_json_params();
	if ( ! is_array( $b ) || ! isset( $b['order'], $b['printed'] ) || ! is_int( $b['order'] ) || $b['order'] < 1 || ! is_bool( $b['printed'] ) ) {
		return wcf_appo_answer( array( 'error' => 'bad_request' ), 400 );
	}
	$o = wc_get_order( $b['order'] );
	if ( ! $o || 'shop_order' !== $o->get_type() ) { return wcf_appo_answer( array( 'error' => 'not_found' ), 404 ); }
	if ( ! in_array( $o->get_status(), array( 'processing', 'on-hold' ), true ) ) { return wcf_appo_answer( array( 'error' => 'not_open' ), 409 ); }
	if ( ! wcf_appo_print_count( $o ) ) { return wcf_appo_answer( array( 'error' => 'nothing_to_print' ), 409 ); }
	$has = (bool) $o->get_meta( '_wcf_printed_at' );
	if ( $b['printed'] && ! $has ) {
		$o->update_meta_data( '_wcf_printed_at', gmdate( 'c' ) );
		$o->save();
		$o->add_order_note( 'Ornaments marked PRINTED (WCF staff app).' );
	} elseif ( ! $b['printed'] && $has ) {
		$o->delete_meta_data( '_wcf_printed_at' );
		$o->delete_meta_data( '_wcf_packed_at' );
		$o->save();
		$o->add_order_note( 'Ornaments printed mark UNDONE (WCF staff app).' );
	}
	return wcf_appo_answer( array( 'order' => wcf_appo_shape( wc_get_order( $o->get_id() ) ) ) );
}
/** An administrator lets staff change orders from the app on WooCommerce > WCF App Link. Off until then. */
function wcf_appo_changes() { return '1' === get_option( 'wcf_appo_changes' ); }
/** Off hold, WooCommerce would send "we're processing your order" a second time. */
function wcf_appo_no_email() { return false; }
function wcf_appo_status( $r ) {
	$b   = $r->get_json_params();
	$to  = is_array( $b ) && isset( $b['to'] ) && is_string( $b['to'] ) ? $b['to'] : '';
	$via = is_array( $b ) && isset( $b['carrier'] ) ? $b['carrier'] : null;
	$num = is_array( $b ) && isset( $b['number'] ) ? $b['number'] : null;
	// What each step needs the order to be now.
	$from = array( 'packed' => 'processing', 'unpacked' => 'processing', 'hold' => 'processing', 'unhold' => 'on-hold', 'shipped' => 'processing', 'reopen' => 'completed' );
	if ( ! isset( $from[ $to ], $b['order'] ) || ! is_int( $b['order'] ) || $b['order'] < 1 || ( null === $via ) !== ( null === $num ) || ( null !== $via && 'shipped' !== $to )
		|| ( null !== $via && ( ! in_array( $via, array( 'USPS', 'UPS', 'FedEx', 'DHL' ), true ) || ! is_string( $num ) || ! preg_match( '/^[A-Za-z0-9-]{4,60}$/', $num ) ) ) ) {
		return wcf_appo_answer( array( 'error' => 'bad_request' ), 400 );
	}
	if ( ! wcf_appo_changes() ) { return wcf_appo_answer( array( 'error' => 'changes_off' ), 409 ); }
	$o = wc_get_order( $b['order'] );
	if ( ! $o || 'shop_order' !== $o->get_type() ) { return wcf_appo_answer( array( 'error' => 'not_found' ), 404 ); }
	// "On hold" without our mark means it isn't paid: that is settled in WooCommerce, never here.
	if ( $from[ $to ] !== $o->get_status() || ( 'unhold' === $to && ! $o->get_meta( '_wcf_held_at' ) ) ) { return wcf_appo_answer( array( 'error' => 'moved' ), 409 ); }
	$by = ' (WCF staff app).';
	if ( 'packed' === $to || 'unpacked' === $to ) {
		$has = (bool) $o->get_meta( '_wcf_packed_at' );
		if ( 'packed' === $to && ! $has ) {
			$o->update_meta_data( '_wcf_packed_at', gmdate( 'c' ) );
			$o->save();
			$o->add_order_note( 'Marked PACKED' . $by );
		} elseif ( 'unpacked' === $to && $has ) {
			$o->delete_meta_data( '_wcf_packed_at' );
			$o->save();
			$o->add_order_note( 'Packed mark UNDONE' . $by );
		}
	} elseif ( 'hold' === $to ) {
		$o->update_meta_data( '_wcf_held_at', gmdate( 'c' ) );
		$o->update_status( 'on-hold', 'Put on hold by staff' . $by );
	} elseif ( 'unhold' === $to ) {
		$o->delete_meta_data( '_wcf_held_at' );
		add_filter( 'woocommerce_email_enabled_customer_processing_order', 'wcf_appo_no_email', 99 );
		$o->update_status( 'processing', 'Taken off hold by staff' . $by );
		remove_filter( 'woocommerce_email_enabled_customer_processing_order', 'wcf_appo_no_email', 99 );
	} elseif ( 'shipped' === $to ) {
		// The same words as ShipStation's own note, so the shop's emails and this list read the number the same way.
		if ( null !== $via ) { $o->add_order_note( 'Items shipped via ' . $via . ' on ' . wp_date( 'F j, Y', time(), new DateTimeZone( 'America/New_York' ) ) . ' with tracking number ' . $num . '.', 1 ); }
		$o->update_status( 'completed', ( null === $via ? 'Marked shipped or handed over, no tracking number' : 'Marked shipped' ) . $by );
	} else {
		if ( function_exists( 'wcf_shop_tracking' ) ) { $o->update_meta_data( '_wcf_old_tracking', array_column( wcf_shop_tracking( $o ), 'number' ) ); }
		$o->update_status( 'processing', 'Opened again, not shipped' . $by );
	}
	return wcf_appo_answer( array( 'order' => wcf_appo_shape( wc_get_order( $o->get_id() ) ) ) );
}
/** Where an order went: a U.S. state and 5-digit ZIP code from the shipping address, else the billing address. */
function wcf_appo_place( $o ) {
	foreach ( array( 'shipping', 'billing' ) as $a ) {
		$state = strtoupper( trim( (string) $o->{ "get_{$a}_state" }() ) );
		if ( '' === $state ) { continue; }
		$country = strtoupper( trim( (string) $o->{ "get_{$a}_country" }() ) );
		if ( '' !== $country && 'US' !== $country ) { break; }
		$zip = preg_match( '/^(\d{5})(-?\d{4})?$/', trim( (string) $o->{ "get_{$a}_postcode" }() ), $m ) ? $m[1] : null;
		return array( preg_match( '/^[A-Z]{2}$/', $state ) ? $state : null, $zip );
	}
	return array( null, null );
}
function wcf_appo_sales( $r ) {
	$b = $r->get_json_params();
	if ( ! is_array( $b ) || ! isset( $b['after'], $b['page'] ) || ! is_string( $b['after'] ) || ! preg_match( '/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/', $b['after'] )
		|| ! is_int( $b['page'] ) || $b['page'] < 1 || $b['page'] > 50 ) {
		return wcf_appo_answer( array( 'error' => 'bad_request' ), 400 );
	}
	$got = wc_get_orders( array(
		'type' => 'shop_order', 'status' => array( 'wc-processing', 'wc-completed', 'wc-on-hold', 'wc-refunded' ), 'date_created' => '>=' . $b['after'],
		'limit' => 100, 'paged' => $b['page'], 'paginate' => true, 'orderby' => 'date', 'order' => 'DESC',
	) );
	$rows = array();
	foreach ( $got->orders as $o ) {
		$lines = array();
		foreach ( $o->get_items() as $it ) {
			$title   = $it->get_product_id() ? get_the_title( $it->get_product_id() ) : ''; // one name for every size and color
			$lines[] = array( 'name' => wcf_appo_text( $title ? $title : $it->get_name(), 80 ), 'qty' => (int) $it->get_quantity(), 'total' => round( (float) $it->get_total(), 2 ) );
		}
		list( $state, $zip ) = wcf_appo_place( $o );
		$d      = $o->get_date_created();
		$rows[] = array(
			'number' => (string) $o->get_order_number(), 'date' => $d ? $d->date( 'Y-m-d' ) : null, 'status' => $o->get_status(),
			'total'  => round( (float) $o->get_total(), 2 ), 'refunded' => round( (float) $o->get_total_refunded(), 2 ),
			'state'  => $state, 'zip' => $zip, 'items' => $lines,
		);
	}
	return wcf_appo_answer( array( 'version' => 1, 'pages' => (int) $got->max_num_pages, 'orders' => $rows ) );
}
add_action( 'rest_api_init', function () {
	foreach ( array( 'list' => 'wcf_appo_list', 'printed' => 'wcf_appo_printed', 'status' => 'wcf_appo_status', 'sales' => 'wcf_appo_sales' ) as $path => $fn ) {
		register_rest_route( 'wcf/v1', '/app-orders/' . $path, array( 'methods' => 'POST', 'permission_callback' => 'wcf_appo_allowed', 'callback' => $fn ) );
	}
} );

/* ---------- WooCommerce > WCF App Link: make the key, or switch it off (administrators only) ---------- */
add_action( 'admin_menu', function () {
	add_submenu_page( 'woocommerce', 'WCF App Link', 'WCF App Link', 'manage_options', 'wcf-app-link', 'wcf_appo_page' );
} );
function wcf_appo_page() {
	if ( ! current_user_can( 'manage_options' ) ) { return; }
	$new = '';
	$msg = '';
	if ( isset( $_POST['wcf_appo_do'] ) && check_admin_referer( 'wcf_appo' ) ) {
		if ( 'make' === $_POST['wcf_appo_do'] ) {
			$new = 'wcfo_' . bin2hex( random_bytes( 32 ) );
			update_option( 'wcf_appo_key_hash', hash( 'sha256', $new ), false );
			delete_option( 'wcf_appo_last_used' );
		} elseif ( 'off' === $_POST['wcf_appo_do'] ) {
			delete_option( 'wcf_appo_key_hash' );
			delete_option( 'wcf_appo_last_used' );
			delete_option( 'wcf_appo_changes' );
			$msg = 'Switched off. The staff app can no longer read shop orders.';
		} elseif ( 'changes' === $_POST['wcf_appo_do'] ) {
			$let = isset( $_POST['wcf_appo_changes'] );
			update_option( 'wcf_appo_changes', $let ? '1' : '0', false );
			$msg = $let ? 'Staff can now move orders along from the app.' : 'Staff can no longer move orders along from the app.';
		}
	}
	$on   = (bool) get_option( 'wcf_appo_key_hash' );
	$used = (int) get_option( 'wcf_appo_last_used', 0 );
	echo '<div class="wrap"><h1>WCF App Link</h1>';
	if ( $msg ) { echo '<div class="notice notice-info"><p>' . esc_html( $msg ) . '</p></div>'; }
	echo '<p>Lets WCF&rsquo;s staff app follow shop orders, mark ornaments printed and read shop totals. With the box below ticked it can also mark orders packed, on hold, shipped and not shipped. It can&rsquo;t change anything else, and never sees emails, phone numbers, street addresses or payment details.</p>';
	if ( $new ) {
		echo '<div class="notice notice-warning"><p><strong>Copy this key now. It is shown only once.</strong></p><p><input type="text" readonly onfocus="this.select()" style="width:100%;max-width:620px;font-family:monospace" value="' . esc_attr( $new ) . '"></p><p>In Cloudflare, open the wcf-app Worker, then Settings, then Variables and Secrets. Add a Secret named <code>SHOP_ORDERS_KEY</code>, paste the key and press Deploy.</p></div>';
	}
	echo '<p>Status: <strong>' . ( $on ? 'on' : 'off, no key' ) . '</strong>' . ( $on ? '. Last used: ' . ( $used ? esc_html( wp_date( 'M j, g:i A T', $used, new DateTimeZone( 'America/New_York' ) ) ) : 'not yet' ) : '' ) . '</p>';
	echo '<form method="post">';
	wp_nonce_field( 'wcf_appo' );
	echo '<p><button class="button button-primary" name="wcf_appo_do" value="make">' . ( $on ? 'Make a new key (the old one stops working)' : 'Make the key' ) . '</button> ';
	if ( $on ) { echo '<button class="button" name="wcf_appo_do" value="off">Switch off</button>'; }
	echo '</p>';
	if ( $on ) {
		echo '<h2>Moving orders along</h2><p><label><input type="checkbox" name="wcf_appo_changes" value="1"' . ( wcf_appo_changes() ? ' checked' : '' ) . '> Staff may mark orders packed, on hold, shipped and not shipped from the app</label></p>';
		echo '<p>Marking an order shipped makes it Completed, and WooCommerce emails the customer. The other marks send no email.</p>';
		echo '<p><button class="button" name="wcf_appo_do" value="changes">Save</button></p>';
	}
	echo '</form></div>';
}
