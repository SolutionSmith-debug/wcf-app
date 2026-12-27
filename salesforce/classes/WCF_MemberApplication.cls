/**
 * WCF_MemberApplication: a member's own service dog application in the WCF web app.
 *
 *   GET  /services/apexrest/wcfmemberapply/v1/form                       the questions (static resource, no personal data)
 *   GET  .../state?contact=<Contact Id>                                  that person's draft, files and status
 *   GET  .../paying                                                      drafts waiting on a card payment (Ids only)
 *   POST .../save | discard | remove | waiver | pay | unpay | submit     JSON body, always with "contact"
 *   POST .../file?contact=&slot=&type=                                   one file, as the request body
 *   POST .../prune                                                       deletes drafts nobody touched for 90 days
 *
 * Called by the same Salesforce user as WCF_MemberApi ("WCF App Member Service"), which has no object access of its
 * own, so this class runs without sharing. The app sends the Contact Id of the signed-in member's session and checks it
 * again on every answer. Every write here touches one thing: that Contact's draft, or what submitting it creates.
 *
 * An unfinished application lives only in WCF_App_Draft__c. WCF_Program__c, its triggers, staff lists and reports see
 * nothing until it is submitted. Then the same triggers as the web form's applications do the rest: outreach, the
 * applicant's confirmation email, concern flags, the Resiliency bridge and spending a waiver code.
 * Contract mirrored in the app's worker/application-data.ts.
 */
@RestResource(urlMapping='/wcfmemberapply/v1/*')
global without sharing class WCF_MemberApplication {
    public static final String DRAFT = 'Draft', PAYING = 'Paying', SENT = 'Submitted';
    static final Integer KEEP_DAYS = 90, MAX_ANSWERS = 120000, MAX_FILE = 4600000;
    static final String FORM = 'WCF_DogApplicationForm', MARK = 'wcf-app:';

    /** Upload slots and the file title staff see. The application PDF matches files by these titles. */
    public static final Map<String, String> SLOTS = new Map<String, String>{
        'dd214' => 'DD-214 or Proof of Service', 'vaLetter' => 'VA Benefits and Service Summary Letter', 'photo' => 'High-Resolution Photo',
        'providerForm' => 'Provider\'s Letter', 'essay' => 'Essay', 'ref1Letter' => 'Reference 1 letter', 'ref2Letter' => 'Reference 2 letter',
        'ref3Letter' => 'Reference 3 letter', 'certificationsFile' => 'Working dog certifications'
    };
    static final Set<String> TYPES = new Set<String>{ 'pdf', 'jpg', 'png', 'doc', 'docx' };

    // Which answer goes to which field. An answer that isn't listed here is not saved anywhere.
    public static final Map<String, String> CONTACT_FIELDS = new Map<String, String>{
        'firstName' => 'FirstName', 'lastName' => 'LastName', 'phone' => 'MobilePhone', 'street' => 'MailingStreet', 'city' => 'MailingCity',
        'state' => 'MailingState', 'zip' => 'MailingPostalCode', 'dob' => 'Birthdate', 'sex' => 'Gender__c',
        'emergencyName' => 'Emergency_Contact_Name__c', 'emergencyRelationship' => 'Emergency_Contact_Relationship__c',
        'emergencyPhone' => 'Emergency_Contact_Phone__c', 'serviceFrom' => 'Service_Start_Date__c', 'serviceTo' => 'Service_End_Date__c',
        'mos' => 'MOS_Role__c', 'combat' => 'Combat_Deployment__c', 'vaRating' => 'VA_Disability_Rating__c', 'department' => 'Responder_Department__c',
        'role' => 'Responder_Role__c', 'yearsService' => 'Years_of_Service__c', 'lineOfDuty' => 'Line_of_Duty_Exposure__c',
        'height' => 'Height__c', 'weight' => 'Weight_lbs__c', 'fitnessTracker' => 'Fitness_Tracker__c',
        'separationDate' => 'Separation_or_ETS_Date__c'
    };
    public static final Map<String, String> PROGRAM_FIELDS = new Map<String, String>{
        'referral' => 'Referral_Source__c', 'dogType' => 'Service_Dog_Type_Sought__c', 'conditions' => 'Conditions__c',
        'conditionsOther' => 'Conditions_Other__c', 'tasks' => 'Tasks_Hoped_For__c', 'tasksOther' => 'Tasks_Other__c',
        'providerCare' => 'Under_Provider_Care__c', 'ownedDogs' => 'Prior_Dog_Owner__c', 'ownedDogsDetail' => 'Prior_Dog_Detail__c',
        'hadServiceDog' => 'Prior_Service_Animal__c', 'hadServiceDogDetail' => 'Prior_Service_Animal_Detail__c',
        'workingDogs' => 'Working_Dog_Experience__c', 'workingDogsDetail' => 'Working_Dog_Detail__c', 'certifications' => 'Handler_Certifications__c',
        'rehomed' => 'Has_Rehomed_Pet__c', 'rehomedReason' => 'Rehoming_Reason__c', 'housing' => 'Housing_Type__c', 'ownRent' => 'Own_or_Rent__c',
        'household' => 'Household_Members__c', 'allergies' => 'Household_Allergies__c', 'fencedYard' => 'Fenced_Yard__c',
        'hoursAlone' => 'Hours_Alone_Per_Day__c', 'activity' => 'Household_Activity_Level__c', 'pets' => 'Pets_At_Home__c',
        'ownDog' => 'Own_Dog_Track_Candidate__c', 'relocateDog' => 'Willing_to_Relocate_Dog__c', 'otherPets' => 'Other_Pets_Detail__c',
        'dailyCare' => 'Daily_Care_Plan__c', 'careResponsibility' => 'Care_Responsibility_Plan__c', 'emergencyCare' => 'Emergency_Care_Plan__c',
        'vetName' => 'Veterinarian_Name__c', 'vetPhone' => 'Veterinarian_Phone__c', 'vetEmail' => 'Veterinarian_Email__c',
        'careCosts' => 'Can_Cover_Care_Costs__c', 'boarding' => 'Uses_Boarding_Or_Sitter__c', 'travelsAbroad' => 'Travels_Outside_CONUS__c',
        'travelCare' => 'Travel_Care_Plan__c', 'transition' => 'Transition_Commitment__c', 'transitionDetail' => 'Transition_Commitment_Detail__c',
        'continuation' => 'Continuation_Commitment__c', 'continuationDetail' => 'Continuation_Commitment_Detail__c',
        'transcribed' => 'Essay_Transcribed__c', 'transcriberName' => 'Transcriber_Name__c', 'transcriberRelationship' => 'Transcriber_Relationship__c',
        'transcriberPhone' => 'Transcriber_Phone__c', 'transcriberEmail' => 'Transcriber_Email__c', 'waiverCode' => 'Fee_Waiver_Code_Entered__c',
        'certify' => 'Certified_True__c', 'ackResiliency' => 'Ack_Resiliency_Required__c', 'authVerify' => 'Auth_Contact_and_Verify__c',
        'mediaRelease' => 'Media_Release_Agreed__c', 'liabilityRelease' => 'Liability_Release_Agreed__c', 'backgroundCheck' => 'Background_Check_Ack__c',
        'feeAck' => 'Fee_Acknowledged__c', 'signedName' => 'Signed_Name__c', 'socialMedia' => 'Social_Media_Accounts__c', 'alliedForce' => 'Allied_Force__c',
        'unit' => 'Service_Unit__c', 'serviceStatus' => 'Service_Status__c', 'combatBadges' => 'Combat_Badges__c', 'deployments' => 'Deployment_Count__c',
        'responderDeployments' => 'Deployment_Count__c', 'deploymentDetail' => 'Deployment_Detail__c', 'agencyType' => 'Agency_Type__c',
        'travelsAbroadHow' => 'OCONUS_Travel_Frequency__c', 'vetAddress' => 'Veterinarian_Address__c', 'relativeName' => 'Closest_Relative_Name__c',
        'relativeRelationship' => 'Closest_Relative_Relationship__c', 'relativePhone' => 'Closest_Relative_Phone__c',
        'relativeEmail' => 'Closest_Relative_Email__c', 'relativeAddress' => 'Closest_Relative_Address__c'
    };
    /** Health answers go to their own object, which only the service dog team can open. Nothing here may be copied to WCF_Program__c. */
    public static final Map<String, String> HEALTH_FIELDS = new Map<String, String>{
        'disabilityDetail' => 'Disability_Detail__c', 'disabilitySince' => 'Disability_Since__c', 'disabilityProgress' => 'Disability_Progress__c',
        'medicalReason' => 'Medical_Separation_Reason__c', 'otherDiagnoses' => 'Other_Diagnoses__c', 'otherDiagnosesDetail' => 'Other_Diagnoses_Detail__c',
        'diagnosisProvider' => 'Diagnosis_Provider__c', 'ownAllergies' => 'Own_Allergies__c', 'assistiveTech' => 'Assistive_Technology__c',
        'assistiveDevices' => 'Assistive_Devices__c', 'assistiveOther' => 'Assistive_Other__c', 'assistiveMain' => 'Assistive_Main__c',
        'transport' => 'Transportation__c', 'transportOther' => 'Transportation_Other__c', 'strengths' => 'Physical_Strengths__c', 'falls' => 'Falls__c',
        'fallsHow' => 'Fall_Frequency__c', 'lastFall' => 'Last_Fall__c', 'fallBrace' => 'Can_Brace__c', 'speechRating' => 'Speech_Rating__c',
        'limitations' => 'Limitations__c', 'attendants' => 'Attendant_Help__c', 'attendantsOther' => 'Attendant_Other__c',
        'attendantsHow' => 'Attendant_Detail__c', 'programsDone' => 'Programs_Completed__c', 'schedule' => 'Work_School_Schedule__c',
        'lastDental' => 'Last_Dental_Exam__c', 'householdDisability' => 'Household_Disability__c',
        'householdDisabilityDetail' => 'Household_Disability_Detail__c'
    };
    /** Without these there is no signed application, whatever the caller says. */
    @TestVisible static final List<String> MUST_AGREE = new List<String>{
        'certify', 'ackResiliency', 'authVerify', 'mediaRelease', 'liabilityRelease', 'backgroundCheck', 'feeAck'
    };

    /** An answer for the caller that isn't a success, such as 409 "already". */
    class StopException extends Exception { Integer status; }
    static StopException stop(Integer status, String code) { StopException s = new StopException(code); s.status = status; return s; }

    @HttpGet global static void doGet() { run(false); }
    @HttpPost global static void doPost() { run(true); }

    static void run(Boolean isPost) {
        Savepoint sp = Database.setSavepoint();
        try {
            RestRequest req = RestContext.request;
            String r = req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfmemberapply/v1/').removeEnd('/').toLowerCase();
            if (!isPost) {
                if (r == 'form') { sendRaw(200, formBody()); return; }
                if (r == 'paying') { send(200, new Map<String, Object>{ 'items' => paying() }); return; }
                if (r == 'state') { send(200, state(who(req.params.get('contact')))); return; }
                throw stop(404, 'not_found');
            }
            if (r == 'file') {
                Contact c = who(req.params.get('contact'));
                addFile(c, req.params.get('slot'), req.params.get('type'), req.requestBody);
                send(200, state(c));
                return;
            }
            Map<String, Object> b = body(req);
            if (r == 'prune') { send(200, new Map<String, Object>{ 'deleted' => prune() }); return; }
            Contact c = who(b.get('contact') instanceof String ? (String) b.get('contact') : null);
            if (r == 'save') save(c, b.get('answers'));
            else if (r == 'remove') removeSlot(c, (String) b.get('slot'));
            else if (r == 'discard') discard(c);
            else if (r == 'waiver') {
                String s = WCF_WaiverCheckEndpoint.evaluate((String) b.get('code'), clientKey(c.Id));
                send(200, new Map<String, Object>{ 'contactId' => c.Id, 'waiver' => s });
                return;
            }
            else if (r == 'pay') pay(c, b);
            else if (r == 'unpay') unpay(c, (String) b.get('ref'));
            else if (r == 'submit') submit(c, b);
            else throw stop(404, 'not_found');
            send(200, state(c));
        } catch (StopException s) {
            Database.rollback(sp);
            send(s.status, new Map<String, Object>{ 'error' => s.getMessage() });
        } catch (Exception e) {
            Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_MemberApplication ' + e.getTypeName() + ': ' + e.getMessage() + ' ' + e.getStackTraceString());
            send(500, new Map<String, Object>{ 'error' => 'server_error' });
        }
    }

    // =========================== reading ===========================
    @TestVisible static Blob testForm;
    public static Blob formBody() {
        if (testForm != null) return testForm;
        List<StaticResource> rs = [SELECT Body FROM StaticResource WHERE Name = :FORM AND NamespacePrefix = null LIMIT 1];
        if (rs.isEmpty()) throw stop(404, 'no_form');
        return rs[0].Body;
    }

    /** A record Id of the given type, or null. */
    static Id toId(String s, Schema.SObjectType t) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == t ? i : null;
        } catch (Exception e) { return null; }
    }

    static Contact who(String raw) {
        Id cid = toId(raw, Contact.SObjectType);
        if (cid == null) throw stop(400, 'bad_id');
        List<Contact> cs = [SELECT Id, FirstName, LastName, Email, MobilePhone, Phone, HomePhone, Branch_or_Service__c, Population__c, Participant_Type__c
            FROM Contact WHERE Id = :cid];
        if (cs.isEmpty()) throw stop(404, 'not_found');
        return cs[0];
    }

    /** none | draft | paying | submitted. Never a stage, a decision or anything staff wrote. */
    static Map<String, Object> state(Contact c) {
        WCF_App_Draft__c d = find(c.Id, false);
        WCF_Program__c p = openApplication(c.Id);
        String status = d != null && d.Status__c == PAYING ? 'paying' : p != null ? 'submitted' : d != null && d.Status__c == DRAFT ? 'draft' : 'none';
        Boolean mine = status == 'paying' || status == 'draft';
        DateTime sentOn = p == null ? null : p.Signature_Date__c != null ? p.Signature_Date__c : p.Application_Submitted_Date__c;
        Object answers = mine && d.Answers__c != null ? JSON.deserializeUntyped(d.Answers__c) : new Map<String, Object>();
        return new Map<String, Object>{
            'contactId' => c.Id, 'status' => status, 'answers' => answers, 'files' => mine ? files(d.Id) : new List<Object>(),
            'draftId' => mine ? d.Id : null, 'paymentRef' => status == 'paying' ? d.Payment_Ref__c : null,
            'savedOn' => mine ? WCF_AppApi.iso(d.LastModifiedDate) : null,
            'sentOn' => status == 'submitted' ? WCF_AppApi.iso(sentOn) : null,
            'me' => new Map<String, Object>{ 'firstName' => c.FirstName, 'lastName' => c.LastName, 'email' => c.Email,
                'phone' => String.isNotBlank(c.MobilePhone) ? c.MobilePhone : String.isNotBlank(c.Phone) ? c.Phone : c.HomePhone }
        };
    }

    /** The application WCF already has from this person, if any. A withdrawn one doesn't count, and neither does a form they only started. */
    static WCF_Program__c openApplication(Id cid) {
        for (WCF_Program__c p : [SELECT Id, Service_Dog_Stage__c, Signature_Date__c, Application_Submitted_Date__c FROM WCF_Program__c
                WHERE Contact__c = :cid AND Is_Service_Dog_Program__c = true ORDER BY CreatedDate DESC LIMIT 20]) {
            if (p.Service_Dog_Stage__c == 'Withdrawn') continue;
            if (!notSubmitted(p)) return p;
        }
        return null;
    }
    static Boolean notSubmitted(WCF_Program__c p) {
        return (p.Service_Dog_Stage__c == null || p.Service_Dog_Stage__c == 'Registration Started') && p.Signature_Date__c == null && p.Application_Submitted_Date__c == null;
    }

    static WCF_App_Draft__c find(Id cid, Boolean lock) {
        String key = 'service-dog:' + cid;
        List<WCF_App_Draft__c> ds = lock
            ? [SELECT Id, Contact__c, Status__c, Answers__c, Payment_Ref__c, Program__c, LastModifiedDate FROM WCF_App_Draft__c WHERE Key__c = :key FOR UPDATE]
            : [SELECT Id, Contact__c, Status__c, Answers__c, Payment_Ref__c, Program__c, LastModifiedDate FROM WCF_App_Draft__c WHERE Key__c = :key];
        return ds.isEmpty() ? null : ds[0];
    }

    static List<ContentDocumentLink> links(Set<Id> draftIds) {
        return [SELECT LinkedEntityId, ContentDocumentId, ContentDocument.LatestPublishedVersion.Description, ContentDocument.LatestPublishedVersion.ContentSize,
                ContentDocument.LatestPublishedVersion.FileExtension FROM ContentDocumentLink WHERE LinkedEntityId IN :draftIds];
    }
    static String slotOf(ContentDocumentLink l) {
        String s = l.ContentDocument.LatestPublishedVersion.Description;
        return s != null && s.startsWith(MARK) ? s.substringAfter(MARK) : null;
    }
    static List<Object> files(Id draftId) {
        List<Object> out = new List<Object>();
        for (ContentDocumentLink l : links(new Set<Id>{ draftId })) if (slotOf(l) != null)
            out.add(new Map<String, Object>{ 'slot' => slotOf(l), 'size' => l.ContentDocument.LatestPublishedVersion.ContentSize, 'type' => l.ContentDocument.LatestPublishedVersion.FileExtension });
        return out;
    }

    // =========================== the draft ===========================
    /** This person's draft, locked and open for changes. Starts one when there is none. */
    static WCF_App_Draft__c editable(Contact c) {
        WCF_App_Draft__c d = find(c.Id, true);
        if (d != null && d.Status__c == PAYING) throw stop(409, 'paying');
        if (openApplication(c.Id) != null) throw stop(409, 'already');
        if (d == null) {
            d = new WCF_App_Draft__c(Contact__c = c.Id, Key__c = 'service-dog:' + c.Id, Status__c = DRAFT);
            insert d;
        } else if (d.Status__c != DRAFT) { // their earlier application was withdrawn: a fresh start
            d.Status__c = DRAFT; d.Answers__c = null; d.Payment_Ref__c = null; d.Program__c = null;
            unlinkFiles(d.Id);
            update d;
        }
        return d;
    }

    static void save(Contact c, Object answers) {
        WCF_App_Draft__c d = editable(c);
        d.Answers__c = asJson(answers);
        update d;
    }
    static String asJson(Object answers) {
        if (!(answers instanceof Map<String, Object>)) throw stop(400, 'bad_request');
        String s = JSON.serialize(answers);
        if (s.length() > MAX_ANSWERS) throw stop(400, 'too_long');
        return s;
    }

    static void addFile(Contact c, String slot, String type, Blob data) {
        if (!SLOTS.containsKey(slot) || !TYPES.contains(type) || data == null || data.size() == 0) throw stop(400, 'bad_request');
        if (data.size() > MAX_FILE) throw stop(400, 'file_too_big');
        WCF_App_Draft__c d = editable(c);
        deleteFiles(d.Id, new Set<String>{ slot });
        String title = SLOTS.get(slot);
        insert new ContentVersion(Title = title, PathOnClient = title.replaceAll('[^A-Za-z0-9 -]', '') + '.' + type, VersionData = data,
            FirstPublishLocationId = d.Id, Description = MARK + slot);
        update d; // the draft was touched today
    }
    static void removeSlot(Contact c, String slot) {
        if (!SLOTS.containsKey(slot)) throw stop(400, 'bad_request');
        WCF_App_Draft__c d = editable(c);
        deleteFiles(d.Id, new Set<String>{ slot });
        update d;
    }
    /** Really gone, not left in the recycle bin: a replaced DD-214 may show a Social Security number. */
    static void deleteFiles(Id draftId, Set<String> slots) {
        Set<Id> docs = new Set<Id>();
        for (ContentDocumentLink l : links(new Set<Id>{ draftId })) if (slotOf(l) != null && slots.contains(slotOf(l))) docs.add(l.ContentDocumentId);
        if (docs.isEmpty()) return;
        List<ContentDocument> gone = [SELECT Id FROM ContentDocument WHERE Id IN :docs];
        delete gone;
        try { Database.emptyRecycleBin(gone); } catch (Exception e) { System.debug(LoggingLevel.WARN, 'WCF_MemberApplication recycle bin: ' + e.getMessage()); }
    }
    /** Files of an application already sent stay with that application. */
    static void unlinkFiles(Id draftId) {
        List<ContentDocumentLink> ls = links(new Set<Id>{ draftId });
        if (!ls.isEmpty()) delete ls;
    }
    static void discard(Contact c) {
        WCF_App_Draft__c d = find(c.Id, true);
        if (d == null) return;
        if (d.Status__c == PAYING) throw stop(409, 'paying');
        if (d.Status__c != DRAFT) return;
        deleteFiles(d.Id, SLOTS.keySet());
        delete d;
        Database.emptyRecycleBin(new List<SObject>{ d });
    }
    static Integer prune() {
        DateTime cutoff = System.now().addDays(-KEEP_DAYS);
        List<WCF_App_Draft__c> old = [SELECT Id FROM WCF_App_Draft__c WHERE Status__c = :DRAFT AND LastModifiedDate < :cutoff ORDER BY LastModifiedDate LIMIT 20];
        for (WCF_App_Draft__c d : old) deleteFiles(d.Id, SLOTS.keySet());
        if (!old.isEmpty()) { delete old; Database.emptyRecycleBin(old); }
        return old.size();
    }

    // =========================== paying ===========================
    /** The card page is open: keep exactly what was signed, and take no more changes until it is paid or given up. */
    static void pay(Contact c, Map<String, Object> b) {
        String ref = (String) b.get('ref'), was = (String) b.get('was');
        if (String.isBlank(ref) || ref.length() > 255) throw stop(400, 'bad_request');
        WCF_App_Draft__c d = find(c.Id, true);
        if (d == null || d.Status__c == SENT) throw stop(409, 'already');
        if (d.Payment_Ref__c != was) throw stop(409, 'changed'); // another tab got here first
        if (openApplication(c.Id) != null) throw stop(409, 'already');
        d.Answers__c = asJson(signed(b));
        d.Status__c = PAYING;
        d.Payment_Ref__c = ref;
        update d;
    }
    static void unpay(Contact c, String ref) {
        WCF_App_Draft__c d = find(c.Id, true);
        if (d == null || d.Status__c != PAYING || d.Payment_Ref__c != ref) return;
        d.Status__c = DRAFT;
        d.Payment_Ref__c = null;
        update d;
    }
    static List<Object> paying() {
        DateTime ready = System.now().addMinutes(-10);
        List<Object> out = new List<Object>();
        for (WCF_App_Draft__c d : [SELECT Contact__c, Payment_Ref__c FROM WCF_App_Draft__c WHERE Status__c = :PAYING AND LastModifiedDate < :ready
                AND Payment_Ref__c != null ORDER BY LastModifiedDate LIMIT 25])
            out.add(new Map<String, Object>{ 'contactId' => d.Contact__c, 'ref' => d.Payment_Ref__c });
        return out;
    }

    /** The answers with who signed, when, from where, and which uploads belong to them. */
    static Map<String, Object> signed(Map<String, Object> b) {
        if (!(b.get('answers') instanceof Map<String, Object>)) throw stop(400, 'bad_request');
        Map<String, Object> a = (Map<String, Object>) b.get('answers');
        for (String k : MUST_AGREE) if (a.get(k) != true) throw stop(400, 'incomplete');
        if (!(a.get('signedName') instanceof String) || String.isBlank((String) a.get('signedName'))) throw stop(400, 'incomplete');
        a.put('_sign', new Map<String, Object>{ 'on' => WCF_AppApi.iso(System.now()), 'ip' => b.get('ip'), 'files' => b.get('files') });
        return a;
    }

    // =========================== submitting ===========================
    /**
     * Either free with a waiver code (answers in the request) or paid (answers kept by pay(); payment = what Stripe says).
     * Safe to call twice: the second time finds it already submitted.
     */
    static void submit(Contact c, Map<String, Object> b) {
        WCF_App_Draft__c d = find(c.Id, true);
        if (d == null) throw stop(409, 'no_draft');
        if (d.Status__c == SENT) return;
        Map<String, Object> payment = b.get('payment') instanceof Map<String, Object> ? (Map<String, Object>) b.get('payment') : null;
        Map<String, Object> a;
        if (payment != null) {
            if (d.Status__c != PAYING || d.Payment_Ref__c == null || d.Payment_Ref__c != payment.get('ref')) throw stop(409, 'payment_mismatch');
            a = (Map<String, Object>) JSON.deserializeUntyped(d.Answers__c);
            a.remove('waiverCode'); // paid, so a code typed as well stays unspent
        } else {
            if (d.Status__c != DRAFT) throw stop(409, 'paying');
            if (openApplication(c.Id) != null) throw stop(409, 'already');
            a = signed(b);
            if (!(a.get('waiverCode') instanceof String)) throw stop(409, 'fee_due');
        }
        WCF_Program__c p = create(c, a, payment);
        if (payment == null && ![SELECT Fee_Waived__c FROM WCF_Program__c WHERE Id = :p.Id].Fee_Waived__c) throw stop(409, 'waiver_refused');

        Map<String, Object> sign = (Map<String, Object>) a.get('_sign');
        Set<Object> keep = new Set<Object>(sign.get('files') instanceof List<Object> ? (List<Object>) sign.get('files') : new List<Object>());
        Set<String> extra = new Set<String>();
        List<ContentDocumentLink> toProgram = new List<ContentDocumentLink>();
        for (ContentDocumentLink l : links(new Set<Id>{ d.Id })) {
            if (slotOf(l) == null) continue;
            if (keep.contains(slotOf(l))) toProgram.add(new ContentDocumentLink(ContentDocumentId = l.ContentDocumentId, LinkedEntityId = p.Id, ShareType = 'V', Visibility = 'AllUsers'));
            else extra.add(slotOf(l));
        }
        insert toProgram;
        if (!extra.isEmpty()) deleteFiles(d.Id, extra);

        d.Status__c = SENT;
        d.Answers__c = null; // now on the application itself, so not kept twice
        d.Program__c = p.Id;
        update d;
        if (!Test.isRunningTest() || noticeInTests) System.enqueueJob(new Notice(p.Id));
    }

    static WCF_Program__c create(Contact c, Map<String, Object> a, Map<String, Object> payment) {
        Map<String, Object> sign = (Map<String, Object>) a.get('_sign');
        DateTime signedOn = (DateTime) JSON.deserialize(JSON.serialize(sign.get('on')), DateTime.class);
        Boolean veteran = a.get('applicantType') == 'Veteran';
        String kind = veteran ? 'Veteran' : 'First Responder';

        Contact k = new Contact(Id = c.Id, Veteran_or_First_Responder__c = true);
        fill(k, CONTACT_FIELDS, a);
        if (a.get('preferredContact') instanceof String) k.Preferred_Method_of_Contact__c = a.get('preferredContact') == 'Text' ? 'Mobile Phone' : (String) a.get('preferredContact');
        Set<String> branches = new Set<String>(c.Branch_or_Service__c == null ? new List<String>() : c.Branch_or_Service__c.split(';'));
        String branch = veteran ? (String) a.get('branch') : 'First Responder';
        if (branch != null && branch != 'Other allies') branches.add(branch);
        k.Branch_or_Service__c = String.join(new List<String>(branches), ';');
        k.Population__c = c.Population__c == null || c.Population__c == kind ? kind : 'Both';
        if (c.Participant_Type__c == null) k.Participant_Type__c = kind;
        update k;

        // The web form's first Save can leave a "Registration Started" record: finish that one instead of making a second.
        WCF_Program__c p = new WCF_Program__c(Contact__c = c.Id);
        for (WCF_Program__c x : [SELECT Id, Service_Dog_Stage__c, Signature_Date__c, Application_Submitted_Date__c FROM WCF_Program__c
                WHERE Contact__c = :c.Id AND Is_Service_Dog_Program__c = true ORDER BY CreatedDate DESC LIMIT 1]) if (notSubmitted(x)) p = new WCF_Program__c(Id = x.Id);
        if (a.get('relativeSame') == 'Yes') for (String x : new List<String>{ 'Name', 'Relationship', 'Phone' }) a.put('relative' + x, a.get('emergency' + x));
        fill(p, PROGRAM_FIELDS, a);
        p.Program_Type__c = WCF_ServiceDogPipeline.DOG_TYPE;
        p.Service_Dog_Stage__c = WCF_ServiceDogPipeline.SUBMITTED;
        p.Application_Submitted_Date__c = System.now();
        p.Signature_Date__c = signedOn;
        p.ESignature_Completed_Date__c = signedOn;
        p.Start_Date__c = WCF_TrackChecklist.et(signedOn);
        p.Signature_IP__c = sign.get('ip') == null ? null : String.valueOf(sign.get('ip')).left(45);
        p.Provider_Letter_Provided__c = sign.get('files') instanceof List<Object> && ((List<Object>) sign.get('files')).contains('providerForm');
        if (payment != null) {
            p.Application_Fee_Paid__c = Decimal.valueOf(String.valueOf(payment.get('cents'))) / 100;
            p.Application_Fee_Paid_Date__c = System.now();
            p.Stripe_Charge_Id__c = payment.get('charge') == null ? null : String.valueOf(payment.get('charge')).left(64);
            if (payment.get('email') instanceof String) p.Billing_Email__c = (String) payment.get('email');
        }
        upsert p;

        List<SObject> kids = new List<SObject>();
        WCF_Application_Health__c health = new WCF_Application_Health__c(WCF_Program__c = p.Id);
        if (fill(health, HEALTH_FIELDS, a)) kids.add(health);
        for (Integer n = 1; n <= 3; n++) {
            String pre = 'ref' + n;
            if (!(a.get(pre + 'Name') instanceof String)) continue;
            WCF_Reference__c r = new WCF_Reference__c(WCF_Program__c = p.Id);
            fill(r, new Map<String, String>{ pre + 'Name' => 'Name', pre + 'Relationship' => 'Relationship__c', pre + 'Phone' => 'Phone__c',
                pre + 'Email' => 'Email__c', pre + 'Years' => 'Years_Known__c', pre + 'Last' => 'Last_Contact__c' }, a);
            kids.add(r);
        }
        if (a.get('dogs') instanceof List<Object>) for (Object o : (List<Object>) a.get('dogs')) {
            Map<String, Object> row = (Map<String, Object>) o;
            WCF_Applicant_Dog__c g = new WCF_Applicant_Dog__c(WCF_Program__c = p.Id, Name = 'Dog (no name given)');
            fill(g, new Map<String, String>{ 'name' => 'Name', 'breed' => 'Breed__c', 'age' => 'Age__c', 'weight' => 'Weight_lbs__c', 'temperament' => 'Temperament__c' }, row);
            kids.add(g);
        }
        insert kids;
        return p;
    }

    /** Puts each answer in its field, in that field's own type and length. A question left blank changes nothing. True = something was filled in. */
    static Boolean fill(SObject o, Map<String, String> fields, Map<String, Object> a) {
        Map<String, Schema.SObjectField> all = o.getSObjectType().getDescribe().fields.getMap();
        Boolean filled = false;
        for (String key : fields.keySet()) {
            Object v = a.get(key);
            if (v == null || v == '') continue;
            filled = true;
            String f = fields.get(key);
            Schema.DescribeFieldResult d = all.get(f).getDescribe();
            Schema.DisplayType t = d.getType();
            if (t == Schema.DisplayType.BOOLEAN) o.put(f, v == true || v == 'Yes');
            else if (t == Schema.DisplayType.DATE) o.put(f, Date.valueOf((String) v));
            else if (t == Schema.DisplayType.DOUBLE) o.put(f, Decimal.valueOf((String) v));
            else if (t == Schema.DisplayType.MULTIPICKLIST) {
                List<String> vs = new List<String>();
                for (Object x : (List<Object>) v) vs.add((String) x);
                o.put(f, String.join(vs, ';'));
            } else o.put(f, ((String) v).left(d.getLength()));
        }
        return filled;
    }

    // =========================== telling staff ===========================
    @TestVisible static Boolean noticeInTests = false;
    /** The email the web form sends staff for each application: that one arrived, and a button to it. No name, no answers. */
    public class Notice implements Queueable {
        Id programId;
        public Notice(Id programId) { this.programId = programId; }
        public void execute(QueueableContext qc) {
            List<Messaging.SingleEmailMessage> msgs = new List<Messaging.SingleEmailMessage>();
            for (String to : System.Label.WCF_ServiceDog_Report_Emails.split('[,;\\s]+')) if (to.contains('@')) msgs.add(noticeFor(programId, to));
            WCF_Outreach.send(msgs, 'WCF service dog application notice did not send');
        }
    }
    @TestVisible static Messaging.SingleEmailMessage noticeFor(Id programId, String to) {
        return WCF_Outreach.staffMessage(to, 'New service dog application', WCF_Outreach.staffShell('New service dog application',
            '<p>A service dog application just came in through the WCF app. The full application, with its files, follows in a separate email.</p><p>'
            + WCF_Outreach.staffButton(WCF_Outreach.recordUrl(programId), 'Open the application') + '</p>'));
    }

    // =========================== helpers ===========================
    static String clientKey(Id cid) {
        return EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(UserInfo.getOrganizationId() + '|member|' + cid))).left(40);
    }
    static Map<String, Object> body(RestRequest req) {
        Object o;
        try { o = JSON.deserializeUntyped(req.requestBody.toString()); } catch (Exception e) { throw stop(400, 'bad_request'); }
        if (!(o instanceof Map<String, Object>)) throw stop(400, 'bad_request');
        return (Map<String, Object>) o;
    }
    static void send(Integer status, Object o) { sendRaw(status, Blob.valueOf(JSON.serialize(o))); }
    static void sendRaw(Integer status, Blob b) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = b;
    }
}
