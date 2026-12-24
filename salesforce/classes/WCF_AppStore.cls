/**
 * WCF_AppStore: may the signed-in staff member follow the website shop's orders in the WCF web app? The orders are in
 * WooCommerce, not Salesforce, so the app asks here before it reads the shop or marks an order printed. Only staff
 * holding the WCF_Store_Orders custom permission (permission set of the same name) get { "allowed": true }; everyone
 * else gets 403. Reads and changes no record.
 *
 *   GET .../wcfapp/v1/store/access   Store orders
 *   GET .../wcfapp/v1/store/manage   change the shop's products (WCF_Shop_Manager, a role of its own: it sets prices)
 *
 * This longer URL mapping wins over WCF_AppApi's /wcfapp/v1/* (Salesforce picks the longest pattern that matches).
 * Contract mirrored in the app's worker/store.ts and worker/shop-control.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/store/*')
global with sharing class WCF_AppStore {
    public static final String PERMISSION = 'WCF_Store_Orders';
    public static final String MANAGE = 'WCF_Shop_Manager';

    @HttpGet
    global static void doGet() {
        String uri = RestContext.request.requestURI;
        Boolean forProducts = uri != null && uri.endsWith('/store/manage');
        if (!FeatureManagement.checkPermission(forProducts ? MANAGE : PERMISSION)) { send(403, new Map<String, Object>{ 'error' => 'not_allowed' }); return; }
        if (uri == null || !(forProducts || uri.endsWith('/store/access'))) { send(404, new Map<String, Object>{ 'error' => 'not_found' }); return; }
        send(200, new Map<String, Object>{ 'allowed' => true });
    }

    static void send(Integer status, Map<String, Object> body) {
        RestResponse res = RestContext.response;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
