/**
 * WCF_AppSchedules: everyone's hours and staff meetings, on the Calendar page of the Team Room (Seth, Dec 31 2026).
 *
 *   GET  /services/apexrest/wcfapp/v1/schedules/all?from=&to=    everyone's hours, time away and meetings between two days, 400 at most
 *   POST /services/apexrest/wcfapp/v1/schedules/hours   {key, work, book, takes, link}     one's own week
 *   POST /services/apexrest/wcfapp/v1/schedules/away    {key, startsAt, endsAt, note}
 *   POST /services/apexrest/wcfapp/v1/schedules/back    {key, id}                          takes off a time away
 *   POST /services/apexrest/wcfapp/v1/schedules/meeting {key, id, rev, title, day, start, minutes, repeats, until, place, link, notes, everyone, people, instead, saveKey}
 *   POST /services/apexrest/wcfapp/v1/schedules/skip    {key, id, rev, day}                one day of a repeating meeting isn't held
 *   POST /services/apexrest/wcfapp/v1/schedules/drop    {key, id, rev}                     all of it is off
 *   POST /services/apexrest/wcfapp/v1/schedules/answer  {key, id, says}                    yes or no
 *
 * Everyone with the staff app, whatever their track: other staff see when someone works. Members never do. "key" is the person using
 * the app (WCF_Schedules says what it is); the app works it out from who signed in, never from the page, and leaves out of the answer
 * what a meeting is about for whoever isn't in it. No emails, no export, never an agent tool. Access: the WCF_App_User permission set.
 * Contract mirrored in the app's worker/schedules.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/schedules/*')
global with sharing class WCF_AppSchedules {
    static final String BASE = '/wcfapp/v1/schedules/';
    static final Integer RANGE_MAX = 400;
    static final Set<String> POSTS = new Set<String>{ 'hours', 'away', 'back', 'meeting', 'skip', 'drop', 'answer' };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (WCF_Fitness.route(req, BASE) != 'all') throw WCF_Fitness.stop(404, 'not_found');
            Date a = WCF_Fitness.dayOf(req.params.get('from')), b = WCF_Fitness.dayOf(req.params.get('to'));
            if (b < a || a.daysBetween(b) >= RANGE_MAX) throw WCF_Fitness.stop(400, 'bad_details');
            WCF_Fitness.send(200, WCF_Schedules.everyone(a, b));
        } catch (Exception e) { WCF_Fitness.failed('WCF_AppSchedules', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = WCF_Fitness.route(req, BASE);
            if (!POSTS.contains(r)) throw WCF_Fitness.stop(404, 'not_found');
            Map<String, Object> b = WCF_Fitness.body(req);
            Id saved;
            if (r == 'hours') WCF_Schedules.hours(b);
            else if (r == 'away') WCF_Schedules.away(b);
            else if (r == 'back') WCF_Schedules.back(b);
            else saved = r == 'meeting' ? WCF_Schedules.meeting(b) : r == 'skip' ? WCF_Schedules.skip(b) : r == 'drop' ? WCF_Schedules.drop(b) : WCF_Schedules.answer(b);
            WCF_Fitness.send(200, new Map<String, Object>{ 'ok' => true, 'id' => saved });
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_Fitness.failed('WCF_AppSchedules', e);
        }
    }
}
