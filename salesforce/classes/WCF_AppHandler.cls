/**
 * WCF_AppHandler: staff in the WCF web app see what dog handlers sent.
 *
 *   GET  /services/apexrest/wcfapphandler/v1/uploads?show=new|all   newest 200 uploads (new = not yet seen) and this year's
 *                                                                  receipt totals per dog
 *   GET  /services/apexrest/wcfapphandler/v1/media?id=<upload Id>   where one photo or video is in the app's storage, so the
 *                                                                  app can play it for this user
 *   POST /services/apexrest/wcfapphandler/v1/seen   {id}            mark one seen (the handler can no longer take it back)
 *
 * Runs as the signed-in staff user: "with sharing" and every query in user mode, so their profile, permission sets
 * (WCF Handler Uploads) and sharing decide what they see. Contract mirrored in the app's worker/handler-staff.ts.
 */
@RestResource(urlMapping='/wcfapphandler/v1/*')
global with sharing class WCF_AppHandler {
    public class StopException extends Exception { public Integer status; public String code; }
    static StopException fail(Integer status, String code) { StopException s = new StopException(code); s.status = status; s.code = code; return s; }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (r == 'uploads') {
                String show = req.params.get('show');
                if (show != 'new' && show != 'all') throw fail(400, 'bad_request');
                send(200, uploads(show == 'new'));
                return;
            }
            if (r == 'media') { send(200, media(req.params.get('id'))); return; }
            throw fail(404, 'not_found');
        } catch (StopException s) {
            send(s.status, err(s.code));
        } catch (QueryException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppHandler ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (r != 'seen') throw fail(404, 'not_found');
            Object o;
            try { o = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString()); } catch (Exception e) { throw fail(400, 'bad_request'); }
            Map<String, Object> b = o instanceof Map<String, Object> ? (Map<String, Object>) o : new Map<String, Object>();
            WCF_Handler_Upload__c u = one(b.get('id') instanceof String ? (String) b.get('id') : null);
            if (!u.Seen_By_Staff__c) {
                u.Seen_By_Staff__c = true;
                u.Seen_On__c = System.now();
                u.Seen_By__c = UserInfo.getUserId();
                Database.update(u, AccessLevel.USER_MODE);
            }
            send(200, new Map<String, Object>{ 'ok' => true });
        } catch (StopException s) {
            send(s.status, err(s.code));
        } catch (QueryException e) {
            send(403, err('forbidden'));
        } catch (DmlException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppHandler ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    static Map<String, Object> uploads(Boolean onlyNew) {
        List<Object> items = new List<Object>();
        List<WCF_Handler_Upload__c> us = onlyNew
            ? [SELECT Id, Kind__c, Handler__c, Handler__r.Name, Dog__r.Name, Category__c, Taken_On__c, Amount__c, Vendor__c, Handler_Note__c,
                      File_Name__c, File_Type__c, File_Size__c, Stored_In__c, Seen_By_Staff__c, Autofilled__c, Changed_After_Autofill__c, CreatedDate
               FROM WCF_Handler_Upload__c WHERE Seen_By_Staff__c = false WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 200]
            : [SELECT Id, Kind__c, Handler__c, Handler__r.Name, Dog__r.Name, Category__c, Taken_On__c, Amount__c, Vendor__c, Handler_Note__c,
                      File_Name__c, File_Type__c, File_Size__c, Stored_In__c, Seen_By_Staff__c, Autofilled__c, Changed_After_Autofill__c, CreatedDate
               FROM WCF_Handler_Upload__c WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 200];
        Map<Id, Id> docOf = new Map<Id, Id>();
        Set<Id> fileRecs = new Set<Id>();
        for (WCF_Handler_Upload__c u : us) if (u.Stored_In__c == 'Salesforce Files') fileRecs.add(u.Id);
        if (!fileRecs.isEmpty())
            for (ContentDocumentLink l : [SELECT LinkedEntityId, ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId IN :fileRecs])
                docOf.put(l.LinkedEntityId, l.ContentDocumentId);
        for (WCF_Handler_Upload__c u : us) {
            items.add(new Map<String, Object>{
                'id' => u.Id, 'kind' => u.Kind__c, 'handlerId' => u.Handler__c, 'handlerName' => u.Handler__r?.Name, 'dogName' => u.Dog__r?.Name,
                'category' => u.Category__c, 'takenOn' => u.Taken_On__c == null ? null : String.valueOf(u.Taken_On__c), 'amount' => u.Amount__c,
                'vendor' => u.Vendor__c, 'note' => u.Handler_Note__c, 'fileName' => u.File_Name__c, 'fileType' => u.File_Type__c,
                'fileSize' => u.File_Size__c, 'seen' => u.Seen_By_Staff__c, 'autofilled' => u.Autofilled__c, 'changed' => u.Changed_After_Autofill__c,
                'documentId' => docOf.get(u.Id),
                'createdDate' => u.CreatedDate.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\'')
            });
        }
        Integer year = Date.today().year();
        List<Object> totals = new List<Object>();
        for (AggregateResult a : [SELECT Dog__r.Name dn, Handler__r.Name hn, SUM(Amount__c) amt, COUNT(Id) n FROM WCF_Handler_Upload__c
                                  WHERE Kind__c = 'Receipt' AND CALENDAR_YEAR(Taken_On__c) = :year AND Amount__c != null
                                  WITH USER_MODE GROUP BY Dog__r.Name, Handler__r.Name ORDER BY SUM(Amount__c) DESC LIMIT 200])
            totals.add(new Map<String, Object>{ 'dogName' => a.get('dn'), 'handlerName' => a.get('hn'), 'total' => a.get('amt'), 'count' => a.get('n') });
        return new Map<String, Object>{ 'items' => items, 'totals' => totals, 'year' => year };
    }

    static Map<String, Object> media(String raw) {
        WCF_Handler_Upload__c u = one(raw);
        if (u.Stored_In__c != 'App storage' || String.isBlank(u.Storage_Key__c)) throw fail(404, 'not_found');
        return new Map<String, Object>{ 'id' => u.Id, 'storageKey' => u.Storage_Key__c, 'fileType' => u.File_Type__c };
    }

    static WCF_Handler_Upload__c one(String raw) {
        if (String.isBlank(raw) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', raw)) throw fail(400, 'bad_request');
        Id uid;
        try { uid = Id.valueOf(raw); } catch (Exception e) { throw fail(400, 'bad_request'); }
        if (uid.getSobjectType() != WCF_Handler_Upload__c.SObjectType) throw fail(400, 'bad_request');
        List<WCF_Handler_Upload__c> us = [SELECT Id, Stored_In__c, Storage_Key__c, File_Type__c, Seen_By_Staff__c FROM WCF_Handler_Upload__c WHERE Id = :uid WITH USER_MODE];
        if (us.isEmpty()) throw fail(404, 'not_found');
        return us[0];
    }

    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapphandler/v1/').removeEnd('/').toLowerCase();
    }
    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    static void send(Integer status, Object o) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(o));
    }
}
