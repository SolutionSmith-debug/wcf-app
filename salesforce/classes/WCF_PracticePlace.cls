/**
 * Where a handler trained and the weather there, on a practice session (WCF_Practice_Session__c). Seth and A.J., Dec 28 2026.
 * The app looks the weather up at the National Weather Service and sends it here with the session: WCF_MemberHandler saves it,
 * and WCF_MemberDogTag reads it back for the training history. Every number is checked again, and nothing is filled in.
 */
public without sharing class WCF_PracticePlace {
    static final Set<String> FROM_WHERE = new Set<String>{ 'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW' };

    static WCF_MemberHandler.StopException bad() { return WCF_MemberHandler.fail(400, 'bad_request'); }

    /** Puts the place on a session that isn't saved yet. Nothing sent means nothing recorded. */
    public static void put(WCF_Practice_Session__c s, Object raw) {
        if (raw == null) return;
        Map<String, Object> w = asMap(raw);
        s.Place__c = text(w.get('place'), 200);
        s.Start_Time__c = text(w.get('time'), 5);
        if (s.Place__c == null || s.Start_Time__c == null || !Pattern.matches('([01][0-9]|2[0-3]):[0-5][0-9]', s.Start_Time__c)) throw bad();
        s.Time_Zone__c = text(w.get('zone'), 40);
        s.Place_Name__c = text(w.get('name'), 80);
        s.Latitude__c = num(w.get('lat'), -90, 90, 5);
        s.Longitude__c = num(w.get('lng'), -180, 180, 5);
        if (s.Latitude__c == null || s.Longitude__c == null) throw bad();
        if (w.get('weather') == null) return;
        Map<String, Object> x = asMap(w.get('weather'));
        s.Weather_Station__c = text(x.get('station'), 120);
        s.Weather_At__c = moment(x.get('at'));
        if (s.Weather_Station__c == null || s.Weather_At__c == null) throw bad();
        s.Station_Miles__c = num(x.get('miles'), 0, 100, 1);
        s.Temperature_F__c = num(x.get('tempF'), -100, 150, 1);
        s.Humidity__c = num(x.get('humidity'), 0, 100, 0);
        s.Dew_Point_F__c = num(x.get('dewF'), -100, 150, 1);
        s.Pressure_InHg__c = num(x.get('pressure'), 15, 35, 2);
        s.Wind_Mph__c = num(x.get('windMph'), 0, 250, 0);
        s.Wind_From__c = text(x.get('windFrom'), 3);
        if (s.Wind_From__c != null && !FROM_WHERE.contains(s.Wind_From__c)) throw bad();
        s.Sky__c = text(x.get('sky'), 80);
    }

    /** As the app reads it, or null when the handler added no place. */
    public static Map<String, Object> out(WCF_Practice_Session__c s) {
        if (s.Place__c == null) return null;
        return new Map<String, Object>{
            'time' => s.Start_Time__c, 'zone' => s.Time_Zone__c, 'place' => s.Place__c, 'name' => s.Place_Name__c,
            'weather' => s.Weather_Station__c == null ? null : new Map<String, Object>{
                'tempF' => s.Temperature_F__c, 'humidity' => s.Humidity__c, 'dewF' => s.Dew_Point_F__c, 'pressure' => s.Pressure_InHg__c, 'windMph' => s.Wind_Mph__c,
                'windFrom' => s.Wind_From__c, 'sky' => s.Sky__c, 'station' => s.Weather_Station__c, 'miles' => s.Station_Miles__c, 'at' => WCF_MemberHandler.gmt(s.Weather_At__c)
            }
        };
    }

    static Map<String, Object> asMap(Object o) {
        if (!(o instanceof Map<String, Object>)) throw bad();
        return (Map<String, Object>) o;
    }
    static String text(Object o, Integer max) {
        if (o == null) return null;
        if (!(o instanceof String)) throw bad();
        return WCF_MemberHandler.text((String) o, max);
    }
    static Decimal num(Object o, Decimal least, Decimal most, Integer places) {
        if (o == null) return null;
        if (!(o instanceof Integer || o instanceof Decimal || o instanceof Double)) throw bad();
        Decimal d = Decimal.valueOf(String.valueOf(o));
        if (d < least || d > most) throw bad();
        return d.setScale(places, System.RoundingMode.HALF_UP);
    }
    /** "2026-12-28T19:53:00.000Z" */
    static Datetime moment(Object o) {
        String t = text(o, 30);
        if (t == null || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,3})?Z', t)) return null;
        try { return Datetime.valueOfGmt(t.left(19).replace('T', ' ')); } catch (Exception e) { return null; }
    }
}
