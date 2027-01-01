/**
 * Redeems single-use codes that waive the $350 service dog application fee. Called by WCF_ProgramTrigger (not in this repo)
 * whenever an application is saved, from the WCF app or from a web form.
 *
 * A web form can't check a code while someone fills it in, so a wrong code can get a person past its payment step. This
 * class makes that loud: Fee_Waived__c stays false, what they typed stays in Fee_Waiver_Code_Entered__c, and
 * Fee_Waiver_Status__c says what was wrong. The internal report then opens with it. The app checks the code before sending,
 * and WCF_MemberApplication takes the whole application back when it wasn't waived here.
 *
 * Runs in system mode and without sharing (Dec 31 2026). The code is spent by whoever's application it is, and the app's own
 * Salesforce user (permission set WCF_Member_Service) can open no record at all. This class was saved at API version 67,
 * where Apex reads and writes as the signed-in user unless told otherwise, so every application sent from the app with a
 * code was refused. Keep the modes written out below, whatever version it is saved at.
 */
public without sharing class WCF_FeeWaiverService {

    /** Stops the after-trigger's own update from re-entering. */
    @TestVisible
    private static Boolean running = false;

    public static void redeem(List<WCF_Program__c> apps) {
        if (running || apps == null || apps.isEmpty()) return;

        // Only records that claimed a waiver and have not been assessed yet.
        Map<Id, String> claimedBy = new Map<Id, String>();
        for (WCF_Program__c a : apps) {
            if (String.isBlank(a.Fee_Waiver_Code_Entered__c)) continue;
            if (String.isNotBlank(a.Fee_Waiver_Status__c)) continue;
            claimedBy.put(a.Id, a.Fee_Waiver_Code_Entered__c.trim());
        }
        if (claimedBy.isEmpty()) return;

        // Contact is needed to record who redeemed it, and is not always on the trigger's version of the record.
        // A local variable, not :claimedBy.keySet(): that bind fails when it runs ("Variable does not exist: tmpVar1").
        Set<Id> claimedIds = claimedBy.keySet();
        Map<Id, WCF_Program__c> full = new Map<Id, WCF_Program__c>([
            SELECT Id, Contact__c, Fee_Waiver_Code_Entered__c, Fee_Waiver_Status__c
            FROM WCF_Program__c WHERE Id IN :claimedIds
            WITH SYSTEM_MODE
        ]);

        Set<String> codes = new Set<String>();
        for (String c : claimedBy.values()) { codes.add(c); }

        // Code__c is unique and case-insensitive, so this matches however the applicant typed it.
        Map<String, Fee_Waiver_Code__c> byCode = new Map<String, Fee_Waiver_Code__c>();
        for (Fee_Waiver_Code__c w : [
                SELECT Id, Code__c, Status__c, Expires_On__c, Used_On__c
                FROM Fee_Waiver_Code__c WHERE Code__c IN :codes
                WITH SYSTEM_MODE]) {
            byCode.put(w.Code__c.toLowerCase(), w);
        }

        List<WCF_Program__c> appUpdates = new List<WCF_Program__c>();
        List<Fee_Waiver_Code__c> codeUpdates = new List<Fee_Waiver_Code__c>();
        // Two applications in the same transaction can't both spend one single-use code. The second must lose.
        Set<String> spentThisRun = new Set<String>();

        for (Id appId : claimedBy.keySet()) {
            String typed = claimedBy.get(appId);
            Fee_Waiver_Code__c w = byCode.get(typed.toLowerCase());

            String outcome;
            if (w == null) {
                outcome = 'Invalid code';
            } else if (spentThisRun.contains(typed.toLowerCase()) || w.Status__c == 'Used') {
                outcome = 'Code already used';
            } else if (w.Status__c == 'Void') {
                outcome = 'Code void';
            } else if (w.Expires_On__c != null && w.Expires_On__c < Date.today()) {
                outcome = 'Code expired';
            } else {
                outcome = 'Waived';
            }

            WCF_Program__c upd = new WCF_Program__c(Id = appId, Fee_Waiver_Status__c = outcome);
            if (outcome == 'Waived') {
                upd.Fee_Waived__c = true;
                upd.Fee_Waived_On__c = Datetime.now();
                spentThisRun.add(typed.toLowerCase());
                codeUpdates.add(new Fee_Waiver_Code__c(
                    Id = w.Id,
                    Status__c = 'Used',
                    Used_On__c = Datetime.now(),
                    Used_By__c = full.containsKey(appId) ? full.get(appId).Contact__c : null,
                    Application__c = appId
                ));
            } else {
                upd.Fee_Waived__c = false;
            }
            appUpdates.add(upd);
        }

        running = true;
        try {
            if (!codeUpdates.isEmpty()) update as system codeUpdates;
            if (!appUpdates.isEmpty()) update as system appUpdates;
        } finally {
            running = false;
        }
    }

    /** Plain-English line for the report and the internal email. */
    public static String describe(WCF_Program__c app) {
        if (app == null) return 'not recorded';
        if (app.Fee_Waived__c == true) {
            String code = String.isNotBlank(app.Fee_Waiver_Code_Entered__c)
                ? app.Fee_Waiver_Code_Entered__c : 'code not recorded';
            String whenPart = app.Fee_Waived_On__c == null
                ? '' : ', ' + app.Fee_Waived_On__c.format('d MMM yyyy');
            return 'WAIVED (' + code + whenPart + ')';
        }
        if (String.isNotBlank(app.Fee_Waiver_Status__c)) {
            // A claimed waiver that did not work. This is the case staff must see.
            return 'FEE NOT PAID. Waiver claimed with "'
                 + (String.isNotBlank(app.Fee_Waiver_Code_Entered__c)
                        ? app.Fee_Waiver_Code_Entered__c : '(blank)')
                 + '" and rejected: ' + app.Fee_Waiver_Status__c.toLowerCase();
        }
        return null;
    }
}
