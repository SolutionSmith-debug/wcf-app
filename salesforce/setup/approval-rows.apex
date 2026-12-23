// Turns on the kinds of staff request that any admin approves (Seth, Dec 23 2026). Run once as anonymous Apex by someone who
// holds WCF_Approvals_Admin, after WCF_Admins, WCF_Approvals and Any_Admin__c are in the org. Safe to run again: it adds what is
// missing and ticks the box, and never changes a limit, a named person or how long an approval lasts on a row that is there.
//
// A personal-data export is added with nobody named: only a person named for it may approve one. Leadership has picked who
// (Dec 23 2026), so enter that person as Approver__c on the row right after running this; requests wait until then. No names here.
// K9 operating cost has no limit for now (Seth, Dec 23 2026): one admin can approve a cost of any size. To set one later, fill in
// Max_Amount__c on the row; anything over it can then be approved only by the board.
Map<String, List<Object>> kinds = new Map<String, List<Object>>{
    'Group message' => new List<Object>{ 14, true, 'Exact wording, who gets it and how many people.' },
    'Program or marketing claim' => new List<Object>{ 30, true, 'The claim exactly as it will appear, and the evidence for it.' },
    'K9 operating cost' => new List<Object>{ 14, true, 'Amount and what it pays for. Payments themselves stay with Finance.' },
    'Record merge' => new List<Object>{ 7, true, 'How you know they are the same person, and how to undo it.' },
    'System change' => new List<Object>{ 14, true, 'What changes, how it was tested and how to undo it.' },
    'Personal-data export' => new List<Object>{ 7, false, 'Purpose, the least data needed, who receives it and how it is sent securely.' }
};
Map<String, WCF_Decision_Authority__c> have = new Map<String, WCF_Decision_Authority__c>();
for (WCF_Decision_Authority__c a : [SELECT Id, Request_Type__c, Any_Admin__c FROM WCF_Decision_Authority__c WHERE Active__c = true]) have.put(a.Request_Type__c, a);
List<WCF_Decision_Authority__c> rows = new List<WCF_Decision_Authority__c>();
for (String kind : kinds.keySet()) {
    List<Object> k = kinds.get(kind);
    if (have.containsKey(kind)) {
        if (k[1] == true && have.get(kind).Any_Admin__c != true) rows.add(new WCF_Decision_Authority__c(Id = have.get(kind).Id, Any_Admin__c = true));
        continue;
    }
    rows.add(new WCF_Decision_Authority__c(Request_Type__c = kind, Active__c = true, Any_Admin__c = (Boolean) k[1], Expires_After_Days__c = (Integer) k[0],
        Second_Review__c = kind == 'Personal-data export' ? 'If clinical data' : 'Never', Status__c = 'Recommended',
        Basis__c = 'Leadership, Dec 23 2026', Requirements__c = (String) k[2]));
}
upsert rows;
System.debug('Rows added or changed: ' + rows.size());
for (WCF_Decision_Authority__c a : [SELECT Id FROM WCF_Decision_Authority__c WHERE Active__c = true AND Request_Type__c = 'Personal-data export' AND Approver__c = null])
    System.debug(LoggingLevel.WARN, 'Personal-data export has nobody named yet. Enter the person leadership picked as Approver__c on the row.');
