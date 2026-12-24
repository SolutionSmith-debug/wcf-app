<?php
/**
 * WCF Shop: products and the members' shop, for the WCF app. Built Dec 23 2026 (Seth: "a store that only our app users
 * can access", with "the regular website and this website shop controls" in the app).
 *   POST /wp-json/wcf/v1/app-shop/products   every product, for staff
 *   POST /wp-json/wcf/v1/app-shop/save       {"id":123|null,"version":"...","changes":{...}}  change one product, or add one
 *   POST /wp-json/wcf/v1/app-shop/picture    {"id":123,"version":"...","jpeg":"base64"}  put a new main picture on one
 *   POST /wp-json/wcf/v1/app-shop/catalog    what members can buy
 *   POST /wp-json/wcf/v1/app-shop/checkout   {"items":[{"id":123,"qty":1}]}  a one-time ticket to the checkout
 *
 * Where a product shows is its WordPress status plus one mark (_wcf_members_shop):
 *   website = published, no mark.  both = published + mark.  members = PRIVATE + mark.  hidden = draft.
 * WordPress itself keeps private products out of the shop, search, sitemaps, feeds and every public API, so if this
 * snippet is ever switched off, members-only products stay hidden and can't be bought. Nothing here opens them to anyone
 * except a shopper whose cart was started from the app, for 2 hours, and then only to buy, not to browse.
 *
 * Members pay on this website's own checkout. The app sends what they picked, never who they are.
 * Prices are the website's: there is no member discount (Seth, Dec 23 2026).
 * It can't delete a product, and it never sees or changes orders, customers, payments, shipping or settings.
 *
 * Its own key (header X-WCF-Shop-Key), separate from the orders link: only the key's SHA-256 is kept. An administrator
 * makes it on WooCommerce > WCF App Shop, and turns on two switches there: "staff may change products" and "members may
 * check out". Both start off. POST only: the host's network keeps copies of GET answers.
 * Source: website/app-shop.php in the wcf-app repository. Prefix wcf_msh_.
 * Undo: "Switch everything off" on that page, or deactivate this snippet.
 */
if ( ! defined( 'ABSPATH' ) ) { return; }

define( 'WCF_MSH_MARK', '_wcf_members_shop' );
define( 'WCF_MSH_MAX', 300 );
define( 'WCF_MSH_TICKET_S', 900 );
define( 'WCF_MSH_SHOP_S', 7200 );

/* ---------- the key and the two switches ---------- */
function wcf_msh_allowed( $r ) {
	$hash = get_option( 'wcf_msh_key_hash' );
	$key  = $r->get_header( 'X-WCF-Shop-Key' );
	if ( ! is_string( $hash ) || 64 !== strlen( $hash ) || ! is_string( $key ) || ! preg_match( '/^wcfs_[0-9a-f]{64}$/', $key ) ) { return false; }
	return hash_equals( $hash, hash( 'sha256', $key ) );
}
function wcf_msh_can_change() { return 'yes' === get_option( 'wcf_msh_changes' ); }
function wcf_msh_can_check_out() { return 'yes' === get_option( 'wcf_msh_checkout' ); }

/* ---------- one product, field by field ---------- */
function wcf_msh_answer( $data, $status = 200 ) {
	$res = new WP_REST_Response( $data, $status );
	$res->header( 'Cache-Control', 'no-store, private' );
	return $res;
}
function wcf_msh_no( $error, $status, $more = array() ) { return wcf_msh_answer( array( 'error' => $error ) + $more, $status ); }
function wcf_msh_text( $s, $max ) {
	$s = preg_replace( '/<br\s*\/?>\s*|<\/p>\s*/i', "\n", (string) $s );
	$s = html_entity_decode( wp_strip_all_tags( $s ), ENT_QUOTES, 'UTF-8' );
	return mb_substr( trim( preg_replace( "/\n{3,}/", "\n\n", $s ) ), 0, $max );
}
/** Dollars as WooCommerce keeps them ("12.5", or "" for none) to whole cents, and back. */
function wcf_msh_cents( $s ) { return is_numeric( $s ) ? (int) round( 100 * (float) $s ) : null; }
function wcf_msh_dollars( $cents ) { return null === $cents ? '' : number_format( $cents / 100, 2, '.', '' ); }

function wcf_msh_place( $p ) {
	$mark = 'yes' === $p->get_meta( WCF_MSH_MARK );
	if ( 'publish' === $p->get_status() ) { return $mark ? 'both' : 'website'; }
	return 'private' === $p->get_status() && $mark ? 'members' : 'hidden';
}
/** How many can be bought: null when the shop doesn't count them. */
function wcf_msh_qty( $p ) { return $p->managing_stock() ? (int) $p->get_stock_quantity() : null; }
function wcf_msh_picture( $p ) {
	$id  = (int) $p->get_image_id();
	$url = $id ? wp_get_attachment_image_url( $id, 'medium_large' ) : false;
	return $url ? $url : null;
}
function wcf_msh_choice_name( $v ) { return wcf_msh_text( wc_get_formatted_variation( $v, true, false ), 120 ); }
/** A size or color with "Any" left open can't go in a cart by itself. */
function wcf_msh_choices( $p ) {
	$out = array();
	if ( ! $p->is_type( 'variable' ) ) { return $out; }
	foreach ( $p->get_children() as $id ) {
		$v = wc_get_product( $id );
		if ( $v && 'publish' === $v->get_status() && ! in_array( '', $v->get_variation_attributes(), true ) ) { $out[] = $v; }
	}
	return $out;
}
function wcf_msh_staff( $p ) {
	$choices = array();
	foreach ( wcf_msh_choices( $p ) as $v ) {
		$choices[] = array(
			'id' => $v->get_id(), 'name' => wcf_msh_choice_name( $v ), 'price' => wcf_msh_cents( $v->get_regular_price( 'edit' ) ),
			'sale' => wcf_msh_cents( $v->get_sale_price( 'edit' ) ), 'inStock' => $v->is_in_stock(), 'qty' => true === $v->get_manage_stock() ? (int) $v->get_stock_quantity() : null,
		);
	}
	$short  = $p->get_short_description( 'edit' );
	$oz     = is_numeric( $p->get_weight( 'edit' ) ) ? round( (float) wc_get_weight( $p->get_weight( 'edit' ), 'oz' ), 1 ) : null;
	$fields = array(
		'id' => $p->get_id(), 'kind' => $p->is_type( 'variable' ) ? 'choices' : 'one', 'place' => wcf_msh_place( $p ), 'name' => wcf_msh_text( $p->get_name( 'edit' ), 120 ),
		'text' => wcf_msh_text( $short, 1000 ), 'price' => wcf_msh_cents( $p->get_regular_price( 'edit' ) ), 'sale' => wcf_msh_cents( $p->get_sale_price( 'edit' ) ),
		'inStock' => $p->is_in_stock(), 'qty' => wcf_msh_qty( $p ), 'ounces' => $oz, 'shipClass' => (int) $p->get_shipping_class_id(), 'categories' => array_map( 'intval', $p->get_category_ids() ), 'picture' => wcf_msh_picture( $p ), 'choices' => $choices,
		// Words with links, lists or pictures in them would be flattened by a plain text box, so those stay in WooCommerce.
		'styled' => (bool) preg_match( '/<(?!\/?(p|br)\b)[a-z]|\[[a-z_-]+/i', $short ),
	);
	// Changes whenever anything above does, a sale of one included: a save from an older look at the product is refused.
	$fields['version'] = substr( hash( 'sha256', wp_json_encode( $fields ) ), 0, 24 );
	return $fields;
}
function wcf_msh_find( $id ) {
	$p = is_int( $id ) && $id > 0 ? wc_get_product( $id ) : false;
	return $p && ( $p->is_type( 'simple' ) || $p->is_type( 'variable' ) ) && 'trash' !== $p->get_status() ? $p : null;
}
function wcf_msh_terms( $taxonomy ) {
	$out = array();
	$all = get_terms( array( 'taxonomy' => $taxonomy, 'hide_empty' => false ) );
	foreach ( is_array( $all ) ? $all : array() as $t ) { $out[] = array( 'id' => (int) $t->term_id, 'name' => wcf_msh_text( $t->name, 80 ) ); }
	return $out;
}
function wcf_msh_products() {
	$got  = wc_get_products( array( 'type' => array( 'simple', 'variable' ), 'status' => array( 'publish', 'private', 'draft', 'pending' ), 'limit' => WCF_MSH_MAX, 'orderby' => 'title', 'order' => 'ASC' ) );
	return wcf_msh_answer( array(
		'version' => 1, 'asOf' => gmdate( 'Y-m-d\TH:i:s\Z' ), 'canChange' => wcf_msh_can_change(), 'membersOpen' => wcf_msh_can_check_out(),
		'truncated' => count( $got ) >= WCF_MSH_MAX, 'categories' => wcf_msh_terms( 'product_cat' ), 'shipClasses' => wcf_msh_terms( 'product_shipping_class' ), 'products' => array_map( 'wcf_msh_staff', $got ),
	) );
}

/* ---------- staff change one product ---------- */
function wcf_msh_int( $x, $min, $max ) { return is_int( $x ) && $x >= $min && $x <= $max; }
/** The price fields of a product or one of its choices. Gives back what is wrong, or null. */
function wcf_msh_set_price( $p, $c ) {
	if ( array_key_exists( 'price', $c ) ) {
		if ( ! wcf_msh_int( $c['price'], 50, 500000 ) ) { return 'bad_price'; }
		$p->set_regular_price( wcf_msh_dollars( $c['price'] ) );
	}
	if ( array_key_exists( 'sale', $c ) ) {
		if ( null !== $c['sale'] && ! wcf_msh_int( $c['sale'], 50, 500000 ) ) { return 'bad_sale'; }
		$p->set_sale_price( wcf_msh_dollars( $c['sale'] ) );
	}
	$price = wcf_msh_cents( $p->get_regular_price( 'edit' ) );
	$sale  = wcf_msh_cents( $p->get_sale_price( 'edit' ) );
	return null !== $sale && ( null === $price || $sale >= $price ) ? 'bad_sale' : null;
}
/** qty: a number to count from, or null to stop counting. inStock only matters while the shop isn't counting. */
function wcf_msh_set_stock( $p, $c ) {
	if ( array_key_exists( 'qty', $c ) ) {
		if ( null !== $c['qty'] && ! wcf_msh_int( $c['qty'], 0, 100000 ) ) { return 'bad_qty'; }
		$p->set_manage_stock( null !== $c['qty'] );
		if ( null !== $c['qty'] ) {
			$p->set_stock_quantity( $c['qty'] );
			$p->set_stock_status( $c['qty'] > 0 ? 'instock' : 'outofstock' );
		}
	}
	if ( array_key_exists( 'inStock', $c ) ) {
		if ( ! is_bool( $c['inStock'] ) ) { return 'bad_request'; }
		if ( true !== $p->get_manage_stock() ) { $p->set_stock_status( $c['inStock'] ? 'instock' : 'outofstock' ); }
	}
	return null;
}
function wcf_msh_priced( $p ) {
	if ( ! $p->is_type( 'variable' ) ) { return null !== wcf_msh_cents( $p->get_regular_price( 'edit' ) ); }
	foreach ( wcf_msh_choices( $p ) as $v ) { if ( null !== wcf_msh_cents( $v->get_regular_price( 'edit' ) ) ) { return true; } }
	return false;
}
function wcf_msh_save( $r ) {
	if ( ! wcf_msh_can_change() ) { return wcf_msh_no( 'changes_off', 409 ); }
	$b = $r->get_json_params();
	$c = is_array( $b ) && isset( $b['changes'] ) && is_array( $b['changes'] ) ? $b['changes'] : null;
	if ( ! $c || ! array_key_exists( 'id', $b ) || array_diff( array_keys( $c ), array( 'name', 'text', 'place', 'price', 'sale', 'inStock', 'qty', 'ounces', 'shipClass', 'category', 'choices' ) ) ) { return wcf_msh_no( 'bad_request', 400 ); }
	$new = null === $b['id'];
	if ( $new ) {
		foreach ( array( 'name', 'price', 'ounces', 'category' ) as $k ) { if ( ! isset( $c[ $k ] ) ) { return wcf_msh_no( 'bad_request', 400 ); } }
		// Without a package size the shop's back-up shipping rates would charge the wrong amount.
		if ( ! isset( $c['shipClass'] ) && wcf_msh_terms( 'product_shipping_class' ) ) { return wcf_msh_no( 'bad_ship_class', 400 ); }
		$p = new WC_Product_Simple();
		$p->set_status( 'draft' );
	} else {
		$p = wcf_msh_find( $b['id'] );
		if ( ! $p ) { return wcf_msh_no( 'not_found', 404 ); }
		$now = wcf_msh_staff( $p );
		if ( ! isset( $b['version'] ) || $b['version'] !== $now['version'] ) { return wcf_msh_no( 'changed', 409 ); }
	}
	if ( $p->is_type( 'variable' ) && array_intersect( array( 'price', 'sale', 'qty', 'inStock' ), array_keys( $c ) ) ) { return wcf_msh_no( 'bad_request', 400 ); }

	if ( array_key_exists( 'name', $c ) ) {
		$name = is_string( $c['name'] ) ? sanitize_text_field( $c['name'] ) : '';
		if ( '' === $name || mb_strlen( $name ) > 120 ) { return wcf_msh_no( 'bad_name', 400 ); }
		$p->set_name( $name );
	}
	if ( array_key_exists( 'text', $c ) ) {
		if ( ! is_string( $c['text'] ) || mb_strlen( $c['text'] ) > 1000 ) { return wcf_msh_no( 'bad_text', 400 ); }
		if ( ! $new && $now['styled'] ) { return wcf_msh_no( 'styled', 409 ); }
		// Shortcodes in typed words would run on the page, so their brackets are written as plain characters.
		$p->set_short_description( str_replace( array( '[', ']' ), array( '&#91;', '&#93;' ), esc_html( sanitize_textarea_field( $c['text'] ) ) ) );
	}
	if ( array_key_exists( 'ounces', $c ) ) {
		if ( ! is_int( $c['ounces'] ) && ! is_float( $c['ounces'] ) || $c['ounces'] <= 0 || $c['ounces'] > 1120 ) { return wcf_msh_no( 'bad_weight', 400 ); }
		$p->set_weight( (string) round( (float) wc_get_weight( $c['ounces'], get_option( 'woocommerce_weight_unit' ), 'oz' ), 4 ) );
	}
	if ( array_key_exists( 'category', $c ) ) {
		if ( ! is_int( $c['category'] ) || ! term_exists( $c['category'], 'product_cat' ) ) { return wcf_msh_no( 'bad_category', 400 ); }
		$p->set_category_ids( array( $c['category'] ) );
	}
	if ( array_key_exists( 'shipClass', $c ) ) {
		if ( ! is_int( $c['shipClass'] ) || ! term_exists( $c['shipClass'], 'product_shipping_class' ) ) { return wcf_msh_no( 'bad_ship_class', 400 ); }
		$p->set_shipping_class_id( $c['shipClass'] );
	}
	$bad = wcf_msh_set_price( $p, $c );
	$bad = $bad ? $bad : wcf_msh_set_stock( $p, $c );
	if ( $bad ) { return wcf_msh_no( $bad, 400 ); }

	// Every choice is checked before any is saved.
	$changed = array();
	if ( array_key_exists( 'choices', $c ) ) {
		if ( ! is_array( $c['choices'] ) || ! $p->is_type( 'variable' ) ) { return wcf_msh_no( 'bad_request', 400 ); }
		$mine = array();
		foreach ( wcf_msh_choices( $p ) as $v ) { $mine[ $v->get_id() ] = $v; }
		foreach ( $c['choices'] as $x ) {
			if ( ! is_array( $x ) || ! isset( $x['id'] ) || ! is_int( $x['id'] ) || ! isset( $mine[ $x['id'] ] ) || array_diff( array_keys( $x ), array( 'id', 'price', 'sale', 'inStock', 'qty' ) ) ) { return wcf_msh_no( 'bad_request', 400 ); }
			$v   = $mine[ $x['id'] ];
			$bad = wcf_msh_set_price( $v, $x );
			$bad = $bad ? $bad : wcf_msh_set_stock( $v, $x );
			if ( $bad ) { return wcf_msh_no( $bad, 400 ); }
			$changed[] = $v;
		}
	}
	$place = $new ? 'hidden' : $now['place'];
	if ( array_key_exists( 'place', $c ) ) {
		if ( ! in_array( $c['place'], array( 'website', 'both', 'members', 'hidden' ), true ) ) { return wcf_msh_no( 'bad_request', 400 ); }
		$place = $c['place'];
		$p->set_status( 'members' === $place ? 'private' : ( 'hidden' === $place ? 'draft' : 'publish' ) );
		if ( 'both' === $place || 'members' === $place ) { $p->update_meta_data( WCF_MSH_MARK, 'yes' ); } else { $p->delete_meta_data( WCF_MSH_MARK ); }
	}
	$priced = wcf_msh_priced( $p );
	foreach ( $changed as $v ) { if ( null !== wcf_msh_cents( $v->get_regular_price( 'edit' ) ) ) { $priced = true; } }
	if ( 'hidden' !== $place && ! $priced ) { return wcf_msh_no( 'needs_price', 400 ); }

	foreach ( $changed as $v ) { $v->save(); }
	$id = $p->save();
	if ( $changed ) { WC_Product_Variable::sync( $id ); }
	$saved = wcf_msh_find( $id );
	return $saved ? wcf_msh_answer( array( 'product' => wcf_msh_staff( $saved ) ) ) : wcf_msh_no( 'not_saved', 500 );
}
function wcf_msh_save_picture( $r ) {
	if ( ! wcf_msh_can_change() ) { return wcf_msh_no( 'changes_off', 409 ); }
	$b = $r->get_json_params();
	if ( ! is_array( $b ) || ! isset( $b['id'], $b['version'], $b['jpeg'] ) || ! is_string( $b['jpeg'] ) || strlen( $b['jpeg'] ) > 1400000 ) { return wcf_msh_no( 'bad_request', 400 ); }
	$p = wcf_msh_find( $b['id'] );
	if ( ! $p ) { return wcf_msh_no( 'not_found', 404 ); }
	$now = wcf_msh_staff( $p );
	if ( $b['version'] !== $now['version'] ) { return wcf_msh_no( 'changed', 409 ); }
	$bytes = base64_decode( $b['jpeg'], true );
	$size  = $bytes ? @getimagesizefromstring( $bytes ) : false;
	if ( ! $size || IMAGETYPE_JPEG !== $size[2] || $size[0] > 2048 || $size[1] > 2048 ) { return wcf_msh_no( 'bad_file', 400 ); }
	$up = wp_upload_bits( 'shop-product-' . $p->get_id() . '-' . time() . '.jpg', null, $bytes );
	if ( ! empty( $up['error'] ) ) { return wcf_msh_no( 'not_saved', 500 ); }
	$pic = wp_insert_attachment( array( 'post_mime_type' => 'image/jpeg', 'post_title' => $p->get_name(), 'post_status' => 'inherit' ), $up['file'], $p->get_id() );
	if ( ! $pic || is_wp_error( $pic ) ) { return wcf_msh_no( 'not_saved', 500 ); }
	require_once ABSPATH . 'wp-admin/includes/image.php';
	wp_update_attachment_metadata( $pic, wp_generate_attachment_metadata( $pic, $up['file'] ) );
	update_post_meta( $pic, '_wp_attachment_image_alt', $p->get_name() );
	$p->set_image_id( $pic );
	$p->save();
	return wcf_msh_answer( array( 'product' => wcf_msh_staff( wcf_msh_find( $p->get_id() ) ) ) );
}

/* ---------- what members can buy ---------- */
function wcf_msh_for_members( $p ) { return $p && in_array( wcf_msh_place( $p ), array( 'both', 'members' ), true ); }
/** The most of one thing a member can take at once: 10, or what is left. */
function wcf_msh_most( $p ) {
	if ( ! $p->is_in_stock() || null === wcf_msh_cents( $p->get_price() ) ) { return 0; }
	$most = $p->is_sold_individually() ? 1 : 10;
	return $p->managing_stock() && ! $p->backorders_allowed() ? max( 0, min( $most, (int) $p->get_stock_quantity() ) ) : $most;
}
function wcf_msh_offer( $p, $name ) {
	$price = wcf_msh_cents( $p->get_price() );
	$was   = $p->is_on_sale() ? wcf_msh_cents( $p->get_regular_price() ) : null;
	return array( 'id' => $p->get_id(), 'name' => $name, 'price' => $price, 'was' => $was, 'most' => wcf_msh_most( $p ) );
}
function wcf_msh_catalog() {
	if ( ! wcf_msh_can_check_out() ) { return wcf_msh_no( 'closed', 409 ); }
	$got  = wc_get_products( array( 'type' => array( 'simple', 'variable' ), 'status' => array( 'publish', 'private' ), 'limit' => WCF_MSH_MAX, 'orderby' => 'title', 'order' => 'ASC', 'meta_key' => WCF_MSH_MARK, 'meta_value' => 'yes' ) );
	$list = array();
	foreach ( $got as $p ) {
		if ( ! wcf_msh_for_members( $p ) ) { continue; }
		$offers = array();
		if ( $p->is_type( 'variable' ) ) {
			foreach ( wcf_msh_choices( $p ) as $v ) { if ( null !== wcf_msh_cents( $v->get_price() ) ) { $offers[] = wcf_msh_offer( $v, wcf_msh_choice_name( $v ) ); } }
		} elseif ( null !== wcf_msh_cents( $p->get_price() ) ) {
			$offers[] = wcf_msh_offer( $p, '' );
		}
		if ( ! $offers ) { continue; }
		$text   = wcf_msh_text( strip_shortcodes( $p->get_short_description() ), 1000 );
		$list[] = array(
			'id' => $p->get_id(), 'name' => wcf_msh_text( $p->get_name(), 120 ), 'text' => '' !== $text ? $text : wcf_msh_text( strip_shortcodes( $p->get_description() ), 600 ),
			'picture' => wcf_msh_picture( $p ), 'only' => 'members' === wcf_msh_place( $p ), 'offers' => $offers,
		);
	}
	return wcf_msh_answer( array( 'version' => 1, 'products' => $list ) );
}

/* ---------- from the app to the checkout ---------- */
function wcf_msh_ticket_name( $ticket ) { return 'wcf_msh_' . substr( hash( 'sha256', $ticket ), 0, 40 ); }
function wcf_msh_checkout( $r ) {
	if ( ! wcf_msh_can_check_out() ) { return wcf_msh_no( 'closed', 409 ); }
	$b = $r->get_json_params();
	if ( ! is_array( $b ) || ! isset( $b['items'] ) || ! is_array( $b['items'] ) || ! $b['items'] || count( $b['items'] ) > 30 ) { return wcf_msh_no( 'bad_request', 400 ); }
	$items = array();
	$gone  = array();
	foreach ( $b['items'] as $i ) {
		if ( ! is_array( $i ) || ! isset( $i['id'], $i['qty'] ) || ! wcf_msh_int( $i['id'], 1, PHP_INT_MAX ) || ! wcf_msh_int( $i['qty'], 1, 10 ) || isset( $items[ $i['id'] ] ) ) { return wcf_msh_no( 'bad_request', 400 ); }
		$p      = wc_get_product( $i['id'] );
		$parent = $p && $p->is_type( 'variation' ) ? wc_get_product( $p->get_parent_id() ) : $p;
		$ok     = $p && ( $p->is_type( 'simple' ) || ( $p->is_type( 'variation' ) && 'publish' === $p->get_status() && ! in_array( '', $p->get_variation_attributes(), true ) ) );
		if ( ! $ok || ! wcf_msh_for_members( $parent ) || wcf_msh_most( $p ) < $i['qty'] ) { $gone[] = $i['id']; }
		$items[ $i['id'] ] = $i['qty'];
	}
	if ( $gone ) { return wcf_msh_no( 'not_available', 409, array( 'items' => $gone ) ); }
	$ticket = bin2hex( random_bytes( 32 ) );
	if ( ! set_transient( wcf_msh_ticket_name( $ticket ), array( 'items' => $items ), WCF_MSH_TICKET_S ) ) { return wcf_msh_no( 'not_saved', 500 ); }
	return wcf_msh_answer( array( 'ticket' => $ticket ) );
}
/** This shopper came from the app within the last 2 hours. */
function wcf_msh_shopper() {
	if ( ! function_exists( 'WC' ) || ! WC() || empty( WC()->session ) ) { return false; }
	return (int) WC()->session->get( 'wcf_msh_until' ) > time() && wcf_msh_can_check_out();
}
/**
 * The app sends the shopper to /?wcf-members-cart=<ticket>. A plain link, not a form: browsers leave the shop's own cookies
 * out of a form sent from another site. The ticket says only what was picked,
 * works once, and is gone from the address bar straight away. It replaces whatever this browser's cart already held, so people
 * pay for exactly what the app showed them (Seth, Dec 24 2026). A ticket that doesn't work leaves the cart alone.
 */
function wcf_msh_arrive() {
	if ( ! isset( $_GET['wcf-members-cart'] ) ) { return; }
	nocache_headers();
	$ticket = is_string( $_GET['wcf-members-cart'] ) && preg_match( '/^[0-9a-f]{64}$/', $_GET['wcf-members-cart'] ) ? $_GET['wcf-members-cart'] : '';
	$got    = '' !== $ticket ? get_transient( wcf_msh_ticket_name( $ticket ) ) : false;
	if ( '' !== $ticket ) { delete_transient( wcf_msh_ticket_name( $ticket ) ); }
	WC()->session->set_customer_session_cookie( true );
	if ( ! is_array( $got ) || ! wcf_msh_can_check_out() ) {
		wc_add_notice( 'That checkout link was already used or has run out. Go back to the WCF app and press Check out again.', 'error' );
		wcf_msh_go( wc_get_cart_url() );
		return;
	}
	foreach ( array_keys( WC()->cart->get_cart() ) as $key ) { WC()->cart->remove_cart_item( $key ); }
	WC()->session->set( 'wcf_msh_until', time() + WCF_MSH_SHOP_S );
	$added = 0;
	foreach ( $got['items'] as $id => $qty ) {
		$p = wc_get_product( $id );
		if ( ! $p ) { continue; }
		$variation = $p->is_type( 'variation' );
		if ( WC()->cart->add_to_cart( $variation ? $p->get_parent_id() : $id, $qty, $variation ? $id : 0, $variation ? $p->get_variation_attributes() : array(), array( 'wcf_msh' => 1 ) ) ) { $added++; }
	}
	wcf_msh_go( $added === count( $got['items'] ) ? wc_get_checkout_url() : wc_get_cart_url() );
}
if ( ! function_exists( 'wcf_msh_go' ) ) {
	function wcf_msh_go( $url ) { wp_safe_redirect( $url, 303 ); exit; }
}
/** Private products can be bought by a shopper who came from the app, and by nobody else. */
function wcf_msh_may_buy( $yes, $p ) {
	if ( $yes ) { return $yes; }
	$parent = $p->is_type( 'variation' ) ? wc_get_product( $p->get_parent_id() ) : $p;
	if ( ! $parent || 'members' !== wcf_msh_place( $parent ) || ! wcf_msh_shopper() ) { return $yes; }
	return '' !== $p->get_price() && ( ! $p->is_type( 'variation' ) || 'publish' === $p->get_status() );
}

add_action( 'rest_api_init', function () {
	foreach ( array( 'products' => 'wcf_msh_products', 'save' => 'wcf_msh_save', 'picture' => 'wcf_msh_save_picture', 'catalog' => 'wcf_msh_catalog', 'checkout' => 'wcf_msh_checkout' ) as $path => $fn ) {
		register_rest_route( 'wcf/v1', '/app-shop/' . $path, array( 'methods' => 'POST', 'permission_callback' => 'wcf_msh_allowed', 'callback' => $fn ) );
	}
} );
// After WooCommerce has opened the shopper's cart (it does that on wp_loaded too).
add_action( 'wp_loaded', 'wcf_msh_arrive', 30 );
add_filter( 'woocommerce_is_purchasable', 'wcf_msh_may_buy', 20, 2 );
add_filter( 'woocommerce_variation_is_purchasable', 'wcf_msh_may_buy', 20, 2 );

/* ---------- WooCommerce > WCF App Shop (administrators only) ---------- */
add_action( 'admin_menu', function () {
	add_submenu_page( 'woocommerce', 'WCF App Shop', 'WCF App Shop', 'manage_options', 'wcf-app-shop', 'wcf_msh_page' );
} );
function wcf_msh_page() {
	if ( ! current_user_can( 'manage_options' ) ) { return; }
	$new = '';
	$do  = isset( $_POST['wcf_msh_do'] ) && check_admin_referer( 'wcf_msh' ) ? $_POST['wcf_msh_do'] : '';
	if ( 'make' === $do ) {
		$new = 'wcfs_' . bin2hex( random_bytes( 32 ) );
		update_option( 'wcf_msh_key_hash', hash( 'sha256', $new ), false );
	} elseif ( 'off' === $do ) {
		foreach ( array( 'wcf_msh_key_hash', 'wcf_msh_changes', 'wcf_msh_checkout' ) as $o ) { delete_option( $o ); }
	} elseif ( 'switches' === $do ) {
		update_option( 'wcf_msh_changes', isset( $_POST['changes'] ) ? 'yes' : 'no', false );
		update_option( 'wcf_msh_checkout', isset( $_POST['checkout'] ) ? 'yes' : 'no' );
	}
	$on = (bool) get_option( 'wcf_msh_key_hash' );
	echo '<div class="wrap"><h1>WCF App Shop</h1><p>Lets the WCF app show this shop&rsquo;s products to staff, change them, and run a shop that only signed-in app members can open. Members pay on this website&rsquo;s checkout. It never sees orders, customers or payments, and it can&rsquo;t delete a product.</p>';
	if ( $new ) {
		echo '<div class="notice notice-warning"><p><strong>Copy this key now. It is shown only once.</strong></p><p><input type="text" readonly onfocus="this.select()" style="width:100%;max-width:620px;font-family:monospace" value="' . esc_attr( $new ) . '"></p><p>In Cloudflare, open the wcf-app Worker, then Settings, then Variables and Secrets. Add a Secret named <code>SHOP_PRODUCTS_KEY</code>, paste the key and press Deploy.</p></div>';
	}
	echo '<p>Key: <strong>' . ( $on ? 'made' : 'none, so everything is off' ) . '</strong></p><form method="post">';
	wp_nonce_field( 'wcf_msh' );
	echo '<p><button class="button' . ( $on ? '' : ' button-primary' ) . '" name="wcf_msh_do" value="make">' . ( $on ? 'Make a new key (the old one stops working)' : 'Make the key' ) . '</button></p>';
	if ( $on ) {
		echo '<p><label><input type="checkbox" name="changes"' . ( wcf_msh_can_change() ? ' checked' : '' ) . '> Staff may change products from the app</label><br>';
		echo '<label><input type="checkbox" name="checkout"' . ( wcf_msh_can_check_out() ? ' checked' : '' ) . '> Members may shop and check out from the app</label></p>';
		echo '<p><button class="button button-primary" name="wcf_msh_do" value="switches">Save</button> <button class="button" name="wcf_msh_do" value="off">Switch everything off</button></p>';
	}
	echo '</form></div>';
}
