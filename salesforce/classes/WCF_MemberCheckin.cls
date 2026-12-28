/**
 * WCF_MemberCheckin: Resiliency check-ins (the intake and every follow-up) taken in the WCF web app.
 *
 *   GET  /services/apexrest/wcfmembercheckin/v1/form?contact=<Contact Id>
 *        the check-in open for that person now (if any), its wording, and the answers they saved so far
 *   POST /services/apexrest/wcfmembercheckin/v1/draft   {contact, wave, step, answers, intake}   keep the answers so far
 *   POST /services/apexrest/wcfmembercheckin/v1/submit  {contact, wave, answers, intake}         hand it in
 *
 * Called only by the "WCF App Member Service" user, like WCF_MemberApi (same permission set, same reasons for
 * "without sharing"). The Contact is the signed-in member's own, from the app's session, and the app checks it again
 * on every answer. The member names no record: which check-in is open is worked out here from their own records, and
 * a wave that is not open for them is refused.
 *
 * Open: the intake (Baseline) for someone with no assessment and no check-in schedule yet, still before or at the
 * intake stage; otherwise the earliest follow-up whose schedule row is Invited or Reminded (what My class shows as
 * open). Never for anyone withdrawn, removed, declined, disqualified, marked Do Not Contact or deceased.
 *
 * Wording (questions, choices, section instructions, the consent statement) is read from WCF_Form_Text__c records:
 * the questionnaires are licensed and the app's code is public. If any wording is missing, no check-in is offered.
 *
 * Handing in marks the WCF_Checkin_Draft__c Submitted and publishes WCF_Checkin_Submitted__e. The trigger
 * WCF_CheckinSubmitted (WCF_CheckinProcessor) then writes the Assessment Result as the user the website forms'
 * connector uses, so the high-risk alert, results letter, wave schedule and reports run exactly as after a website form.
 * Members never see scores, flags or what happens next with their answers.
 */
@RestResource(urlMapping='/wcfmembercheckin/v1/*')
global without sharing class WCF_MemberCheckin {
    public class MissingWordingException extends Exception {}

    public static final String BASELINE = 'Baseline';
    /** Interest stages at or before the intake. Later stages mean the intake was done another way. */
    @TestVisible static final Set<String> BEFORE_INTAKE = new Set<String>{ 'Interested', 'Intake Invited', 'Verified', 'Verification Pending', 'Unresponsive' };
    @TestVisible static final Set<String> GONE = new Set<String>{ 'Disqualified', 'Removed', 'Declined' };
    @TestVisible static final Set<String> STOPPED = new Set<String>{ 'Withdrawn', 'Do Not Contact', 'Deceased' };
    static final Set<String> OPEN_ROW = new Set<String>{ 'Invited', 'Reminded' };
    static final Set<String> INTAKE_KEYS = new Set<String>{ 'agree', 'research', 'veteran', 'branches', 'phone' };
    static final Set<String> YES_NO = new Set<String>{ 'yes', 'no' };
    static final Integer MAX_STEP = 20;

    // =========================== routes ===========================
    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (route(req) != 'form') { send(404, err('not_found')); return; }
            Id cid = contactId(req.params.get('contact'));
            if (cid == null || req.params.size() != 1) { send(400, err('bad_id')); return; }
            Map<String, Object> f = form(cid);
            if (f == null) { send(404, err('not_found')); return; }
            send(200, f);
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberCheckin ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (r != 'draft' && r != 'submit') { send(404, err('not_found')); return; }
            Map<String, Object> b = body(req);
            if (b == null || !req.params.isEmpty()) { send(400, err('bad_request')); return; }
            Id cid = contactId(b.get('contact') instanceof String ? (String) b.get('contact') : null);
            if (cid == null) { send(400, err('bad_id')); return; }
            Current n = current(cid);
            if (n == null) { send(404, err('not_found')); return; }
            if (n.state != 'open' || !(b.get('wave') instanceof String) || !((String) b.get('wave')).equals(n.wave)) { send(409, err('not_open')); return; }
            try {
                save(n, b, r == 'submit');
            } catch (WCF_CheckinScoring.BadInputException e) {
                send(400, err('bad_answers'));
                return;
            }
            send(200, new Map<String, Object>{ 'contactId' => cid, 'ok' => true, 'state' => r == 'submit' ? 'received' : 'open' });
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberCheckin ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== what is open ===========================
    public class Current {
        public Contact c;
        public String state = 'none'; // none, open (they can fill it in), received (handed in; being saved or saved)
        public String wave;
        public Date due;
        public WCF_Checkin_Draft__c draft;
    }

    @TestVisible static Current current(Id cid) {
        List<Contact> cs = [SELECT Id, Interest_Status__c, Participation_Status__c, npsp__Deceased__c, Phone, HomePhone, MobilePhone
                            FROM Contact WHERE Id = :cid];
        if (cs.isEmpty()) return null;
        Current n = new Current();
        n.c = cs[0];
        if (n.c.npsp__Deceased__c == true || STOPPED.contains(n.c.Participation_Status__c) || GONE.contains(n.c.Interest_Status__c)) return n;

        Boolean anyResult = [SELECT COUNT() FROM Assessment_Result__c WHERE Contact__c = :cid] > 0;
        List<Wave_Schedule__c> rows = [SELECT Wave__c, Status__c, Due_Date__c FROM Wave_Schedule__c WHERE Participant__c = :cid
                                       ORDER BY Due_Date__c ASC NULLS LAST, CreatedDate ASC LIMIT 50];
        if (!anyResult && rows.isEmpty() && (n.c.Interest_Status__c == null || BEFORE_INTAKE.contains(n.c.Interest_Status__c))) {
            n.wave = BASELINE;
        } else {
            Set<String> followUps = followUpWaves();
            for (Wave_Schedule__c w : rows) {
                if (OPEN_ROW.contains(w.Status__c) && followUps.contains(w.Wave__c)) { n.wave = w.Wave__c; n.due = w.Due_Date__c; break; }
            }
        }
        if (n.wave == null) return n;
        List<WCF_Checkin_Draft__c> ds = [SELECT Id, Name, Status__c, Step__c, Data__c, Wave__c FROM WCF_Checkin_Draft__c WHERE Key__c = :key(cid, n.wave)];
        n.draft = ds.isEmpty() ? null : ds[0];
        n.state = n.draft != null && n.draft.Status__c != 'Draft' ? 'received' : 'open';
        return n;
    }

    /** Whether the intake is what this person can fill in now, for the To do list (WCF_MemberApi). */
    public static Boolean intakeOpen(Id cid) {
        Current n = current(cid);
        return n != null && n.state == 'open' && n.wave == BASELINE;
    }

    /** Every follow-up wave Salesforce knows (Assessment Wave picklist), so a new wave needs no change here. */
    @TestVisible static Set<String> followUpWaves() {
        Set<String> out = new Set<String>();
        for (Schema.PicklistEntry p : Assessment_Result__c.Assessment_Wave__c.getDescribe().getPicklistValues())
            if (p.isActive() && p.getValue() != BASELINE && p.getValue() != 'Unspecified') out.add(p.getValue());
        return out;
    }

    static String key(Id cid, String wave) { return String.valueOf(cid) + ':' + wave; }
    static Boolean needPhone(Contact c) { return String.isBlank(c.Phone) && String.isBlank(c.HomePhone) && String.isBlank(c.MobilePhone); }

    // =========================== the form ===========================
    static Map<String, Object> form(Id cid) {
        Current n = current(cid);
        if (n == null) return null;
        Map<String, Object> out = new Map<String, Object>{ 'contactId' => cid, 'state' => n.state };
        if (n.state == 'none') return out;
        out.put('wave', n.wave);
        out.put('due', n.due == null ? null : String.valueOf(n.due));
        out.put('intake', n.wave == BASELINE);
        if (n.state == 'received') return out;

        Map<String, String> t = texts();
        try {
            out.put('sections', sections(t));
            if (n.wave == BASELINE) out.put('consent', consent(t, n.c));
        } catch (MissingWordingException e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberCheckin wording missing: ' + e.getMessage());
            return new Map<String, Object>{ 'contactId' => cid, 'state' => 'unavailable' };
        }
        if (n.draft != null && String.isNotBlank(n.draft.Data__c)) {
            try {
                Map<String, Object> d = (Map<String, Object>) JSON.deserializeUntyped(n.draft.Data__c);
                out.put('draft', new Map<String, Object>{
                    'step' => n.draft.Step__c == null ? 0 : n.draft.Step__c.intValue(),
                    'answers' => WCF_CheckinScoring.answers(d.get('answers')),
                    'intake' => n.wave == BASELINE ? cleanIntake(d.get('intake'), false, false) : null
                });
            } catch (Exception e) {
                System.debug(LoggingLevel.WARN, 'WCF_MemberCheckin unreadable draft ' + n.draft.Name);
            }
        }
        return out;
    }

    @TestVisible static Map<String, String> texts() {
        Map<String, String> t = new Map<String, String>();
        for (WCF_Form_Text__c f : [SELECT Key__c, Text__c FROM WCF_Form_Text__c WHERE Key__c LIKE 'checkin.%' LIMIT 1000])
            if (String.isNotBlank(f.Text__c)) t.put(f.Key__c, f.Text__c.trim());
        return t;
    }
    static String need(Map<String, String> t, String k) {
        String v = t.get(k);
        if (v == null) throw new MissingWordingException(k);
        return v;
    }
    /** checkin.x.p1, p2, ... until one is missing. At least one. */
    static List<String> paragraphs(Map<String, String> t, String prefix) {
        List<String> out = new List<String>();
        for (Integer i = 1; i <= 30 && t.containsKey(prefix + '.p' + i); i++) out.add(t.get(prefix + '.p' + i));
        if (out.isEmpty()) throw new MissingWordingException(prefix + '.p1');
        return out;
    }

    static List<Object> sections(Map<String, String> t) {
        List<Object> out = new List<Object>();
        for (WCF_CheckinScoring.Scale s : WCF_CheckinScoring.SCALES) {
            String p = 'checkin.' + s.key;
            List<Object> choices = new List<Object>(), items = new List<Object>();
            for (Integer v = s.low; v <= s.high; v++) choices.add(new Map<String, Object>{ 'value' => v, 'label' => need(t, p + '.c' + v) });
            for (Integer i = 1; i <= s.items; i++) items.add(need(t, p + '.q' + i));
            out.add(new Map<String, Object>{
                'key' => s.key, 'title' => need(t, p + '.title'), 'about' => t.get(p + '.about'), 'ask' => need(t, p + '.ask'),
                'choices' => choices, 'items' => items
            });
        }
        return out;
    }

    static Map<String, Object> consent(Map<String, String> t, Contact c) {
        return new Map<String, Object>{
            'title' => need(t, 'checkin.consent.title'), 'paragraphs' => paragraphs(t, 'checkin.consent'), 'agree' => need(t, 'checkin.consent.agree'),
            'researchTitle' => need(t, 'checkin.research.title'), 'research' => paragraphs(t, 'checkin.research'),
            'researchYes' => need(t, 'checkin.research.yes'), 'researchNo' => need(t, 'checkin.research.no'),
            'veteran' => need(t, 'checkin.intake.veteran'), 'branch' => need(t, 'checkin.intake.branch'), 'phone' => need(t, 'checkin.intake.phone'),
            'privacy' => t.get('checkin.privacy'), 'branches' => branches(), 'needPhone' => needPhone(c)
        };
    }

    @TestVisible static List<String> branches() {
        List<String> out = new List<String>();
        for (Schema.PicklistEntry p : Contact.Branch_or_Service__c.getDescribe().getPicklistValues()) if (p.isActive()) out.add(p.getValue());
        return out;
    }

    // =========================== saving ===========================
    static void save(Current n, Map<String, Object> b, Boolean submit) {
        for (String k : b.keySet()) if (!new Set<String>{ 'contact', 'wave', 'step', 'answers', 'intake' }.contains(k)) throw new WCF_CheckinScoring.BadInputException('field');
        Map<String, List<Integer>> answers = WCF_CheckinScoring.answers(b.get('answers'));
        Map<String, Object> intake = null;
        if (n.wave == BASELINE) intake = cleanIntake(b.get('intake'), submit, needPhone(n.c));
        else if (b.get('intake') != null) throw new WCF_CheckinScoring.BadInputException('intake');
        Object st = b.get('step');
        if (st != null && (!(st instanceof Integer) || (Integer) st < 0 || (Integer) st > MAX_STEP)) throw new WCF_CheckinScoring.BadInputException('step');

        WCF_Checkin_Draft__c d = new WCF_Checkin_Draft__c(
            Key__c = key(n.c.Id, n.wave), Contact__c = n.c.Id, Wave__c = n.wave,
            Data__c = JSON.serialize(new Map<String, Object>{ 'answers' => answers, 'intake' => intake }),
            Status__c = submit ? 'Submitted' : 'Draft', Step__c = st == null ? 0 : (Integer) st
        );
        if (submit) d.Submitted_On__c = System.now();
        upsert d Key__c;
        if (submit) {
            Database.SaveResult sr = EventBus.publish(new WCF_Checkin_Submitted__e(Draft_Id__c = d.Id));
            if (!sr.isSuccess()) throw new DmlException('The check-in could not be handed in.');
        }
    }

    /**
     * The intake's own questions: agree to the disclosure (required to hand in), research consent yes/no,
     * Veteran or First Responder yes/no, which branch or service (only with yes; values from the Contact picklist),
     * and a phone number only when Salesforce has none.
     */
    @TestVisible static Map<String, Object> cleanIntake(Object raw, Boolean complete, Boolean phoneNeeded) {
        Map<String, Object> m;
        if (raw == null) m = new Map<String, Object>();
        else if (raw instanceof Map<String, Object>) m = (Map<String, Object>) raw;
        else throw new WCF_CheckinScoring.BadInputException('intake');
        for (String k : m.keySet()) if (!INTAKE_KEYS.contains(k)) throw new WCF_CheckinScoring.BadInputException('intake');

        Object agree = m.get('agree');
        if (agree != null && !(agree instanceof Boolean)) throw new WCF_CheckinScoring.BadInputException('agree');
        String research = oneOf(m.get('research'), YES_NO), veteran = oneOf(m.get('veteran'), YES_NO);
        List<String> picked = new List<String>();
        Object br = m.get('branches');
        if (br != null) {
            if (!(br instanceof List<Object>) || ((List<Object>) br).size() > 10) throw new WCF_CheckinScoring.BadInputException('branches');
            Set<String> allowed = new Set<String>(branches());
            for (Object o : (List<Object>) br) {
                if (!(o instanceof String) || !allowed.contains((String) o)) throw new WCF_CheckinScoring.BadInputException('branches');
                if (!picked.contains((String) o)) picked.add((String) o);
            }
        }
        if (veteran == 'no') picked.clear();
        String phone = phone(m.get('phone'));

        if (complete) {
            if (agree != true || research == null || veteran == null) throw new WCF_CheckinScoring.BadInputException('intake_incomplete');
            if (phoneNeeded && phone == null) throw new WCF_CheckinScoring.BadInputException('phone');
        }
        return new Map<String, Object>{ 'agree' => agree == true, 'research' => research, 'veteran' => veteran, 'branches' => picked, 'phone' => phone };
    }

    static String oneOf(Object o, Set<String> allowed) {
        if (o == null) return null;
        if (!(o instanceof String) || !allowed.contains((String) o)) throw new WCF_CheckinScoring.BadInputException('choice');
        return (String) o;
    }

    /** 10 to 15 digits, optionally starting with +. Spaces, dots, dashes and brackets are dropped. */
    @TestVisible static String phone(Object o) {
        if (o == null || (o instanceof String && String.isBlank((String) o))) return null;
        if (!(o instanceof String) || ((String) o).length() > 30) throw new WCF_CheckinScoring.BadInputException('phone');
        String s = ((String) o).replaceAll('[\\s().-]', '');
        if (!Pattern.matches('\\+?[0-9]{10,15}', s)) throw new WCF_CheckinScoring.BadInputException('phone');
        return s;
    }

    // =========================== helpers ===========================
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfmembercheckin/v1/').removeEnd('/').toLowerCase();
    }
    static Map<String, Object> body(RestRequest req) {
        try {
            Object o = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            return o instanceof Map<String, Object> ? (Map<String, Object>) o : null;
        } catch (Exception e) {
            return null;
        }
    }
    static Id contactId(String s) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == Contact.SObjectType ? i : null;
        } catch (Exception e) { return null; }
    }
    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    static void send(Integer status, Object body) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
