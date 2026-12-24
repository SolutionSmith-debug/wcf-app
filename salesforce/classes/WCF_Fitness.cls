/**
 * WCF_Fitness: what the member side (WCF_MemberFitness) and the staff side (WCF_AppFitness) of the Fitness page share
 * (Seth and A.J., Dec 23 2026: a workout log, WCF workouts, challenges and recipes, built in;
 * lifting programs with exercise pages and logged sets, Seth the same day). Not a REST class.
 *
 * Runs without sharing: nobody has access to these objects, so the two REST classes decide who gets an answer.
 */
public without sharing class WCF_Fitness {
    public static final String WORKOUT = 'Workout', CHALLENGE = 'Challenge', RECIPE = 'Recipe', PROGRAM = 'Program', EXERCISE = 'Exercise';
    /** What the Fitness page shows besides lifting. Programs and exercises are long, so a member's page asks for them on their own. */
    public static final Set<String> CARDS = new Set<String>{ WORKOUT, CHALLENGE, RECIPE }, LIFTING = new Set<String>{ PROGRAM, EXERCISE };
    /** Logged sets: "8x95,8x97.5,12x" is reps x pounds, nothing after the x when no weight was added. Ten at most. */
    public static final String SETS = '[1-9]\\d{0,2}x(\\d{1,4}(\\.5)?)?(,[1-9]\\d{0,2}x(\\d{1,4}(\\.5)?)?){0,9}';
    /** A challenge that is over stays on members' pages this long, so they can see how they did. */
    public static final Integer OVER_DAYS = 14;

    /** A refusal with the answer to give: nothing is saved. */
    public class StopException extends Exception { public Integer status; public String code; }
    public static StopException stop(Integer status, String code) {
        StopException e = new StopException(code);
        e.status = status;
        e.code = code;
        return e;
    }

    public static Date today() { return Date.valueOf(System.now().format('yyyy-MM-dd', 'America/New_York') + ' 00:00:00'); }

    /** What a workout can be logged as: the active values, in their order, so WCF can change them in Salesforce. */
    public static List<String> activities() {
        List<String> out = new List<String>();
        for (Schema.PicklistEntry e : WCF_Workout_Log__c.Activity__c.getDescribe().getPicklistValues()) if (e.isActive()) out.add(e.getValue());
        return out;
    }

    /** Everything of these kinds, or only what members can see. */
    public static List<WCF_Fitness_Item__c> items(Boolean shownOnly, Set<String> kinds) {
        List<WCF_Fitness_Item__c> out = new List<WCF_Fitness_Item__c>();
        Date gone = today().addDays(-OVER_DAYS);
        for (WCF_Fitness_Item__c i : [SELECT Id, Kind__c, Title__c, About__c, Activity__c, Minutes__c, Level__c, Needs__c, Steps__c, Serves__c, Goal_Type__c, Goal__c,
                Starts_On__c, Ends_On__c, Plan__c, Watch__c, Swap__c, Video__c, Also_Called__c, Shown__c, Shown_On__c, Shown_By__r.Name
                FROM WCF_Fitness_Item__c WHERE Kind__c IN :kinds ORDER BY CreatedDate DESC, Id DESC LIMIT 400])
            if (!shownOnly || (i.Shown__c && (i.Kind__c != CHALLENGE || i.Ends_On__c >= gone))) out.add(i);
        return out;
    }

    public static Map<String, Object> view(WCF_Fitness_Item__c i) {
        Map<String, Object> v = new Map<String, Object>{
            'id' => i.Id, 'kind' => i.Kind__c, 'title' => i.Title__c, 'about' => i.About__c, 'activity' => i.Activity__c, 'minutes' => i.Minutes__c, 'level' => i.Level__c,
            'needs' => rows(i.Needs__c), 'steps' => rows(i.Steps__c), 'serves' => i.Serves__c, 'goalType' => i.Goal_Type__c, 'goal' => i.Goal__c,
            'starts' => day(i.Starts_On__c), 'ends' => day(i.Ends_On__c)
        };
        if (i.Kind__c == PROGRAM) v.put('plan', i.Plan__c);
        if (i.Kind__c == EXERCISE) v.putAll(new Map<String, Object>{ 'watch' => rows(i.Watch__c), 'swap' => i.Swap__c, 'video' => i.Video__c, 'also' => rows(i.Also_Called__c) });
        return v;
    }
    static List<String> rows(String s) {
        List<String> out = new List<String>();
        if (s != null) for (String r : s.split('\r?\n')) if (String.isNotBlank(r)) out.add(r.trim());
        return out;
    }

    // =========================== requests and answers ===========================
    public static String route(RestRequest req, String base) { return req.requestURI.substringBefore('?').substringAfter(base).removeEnd('/'); }
    public static Map<String, Object> body(RestRequest req) {
        try {
            return (Map<String, Object>) JSON.deserializeUntyped(req.requestBody.toString());
        } catch (Exception e) { throw stop(400, 'bad_json'); }
    }
    public static Id idOf(Object raw, SObjectType type) {
        if (!(raw instanceof String) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', (String) raw)) return null;
        try {
            Id i = Id.valueOf((String) raw);
            return i.getSObjectType() == type ? i : null;
        } catch (Exception e) { return null; }
    }
    /** Trimmed text up to this long, or null when it is blank. Anything else is refused. */
    public static String text(Object raw, Integer max) {
        if (raw == null) return null;
        String s = raw instanceof String ? ((String) raw).trim() : null;
        if (s == null || s.length() > max) throw stop(400, 'bad_details');
        return s == '' ? null : s;
    }
    public static Integer whole(Object raw, Integer least, Integer most) {
        if (!(raw instanceof Integer) || (Integer) raw < least || (Integer) raw > most) throw stop(400, 'bad_details');
        return (Integer) raw;
    }
    public static Date dayOf(Object raw) {
        try {
            if (raw instanceof String && Pattern.matches('\\d{4}-\\d{2}-\\d{2}', (String) raw)) {
                Date d = Date.valueOf((String) raw + ' 00:00:00');
                if (day(d) == raw) return d;
            }
        } catch (Exception e) { throw stop(400, 'bad_details'); }
        throw stop(400, 'bad_details');
    }
    public static String day(Date d) { return d == null ? null : String.valueOf(d); }

    public static void send(Integer status, Object answer) {
        RestResponse res = RestContext.response;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(answer));
    }
    /** Answers a failure. Only a refusal says why. */
    public static void failed(String who, Exception e) {
        if (e instanceof StopException) {
            send(((StopException) e).status, new Map<String, Object>{ 'error' => ((StopException) e).code });
            return;
        }
        System.debug(LoggingLevel.ERROR, who + ' ' + e.getTypeName() + ': ' + e.getMessage() + ' ' + e.getStackTraceString());
        send(500, new Map<String, Object>{ 'error' => 'server_error' });
    }
}
