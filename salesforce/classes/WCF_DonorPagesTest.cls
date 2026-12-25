/** Donor pages: publishing how money was used, sponsor listings, what donors get and never get. Everyone here is made up. */
@IsTest
private class WCF_DonorPagesTest {
    static final String STAFF = '/services/apexrest/wcfdonorpages/v1/', DONOR = '/services/apexrest/wcfmemberdonor/v1/';
    static User editor() { return WCF_AppTestRoles.staff('donor', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Donor_Pages' }); }

    static Map<String, Object> run(String method, String base, String path, Map<String, String> params, Object body) {
        RestRequest req = new RestRequest();
        req.requestURI = base + path;
        req.httpMethod = method;
        if (params != null) req.params.putAll(params);
        if (method == 'POST') req.requestBody = body instanceof Blob ? (Blob) body : Blob.valueOf(body instanceof String ? (String) body : JSON.serialize(body));
        RestContext.request = req;
        RestContext.response = new RestResponse();
        if (base == DONOR) WCF_MemberDonorPages.doGet(); else if (method == 'GET') WCF_AppDonorPages.doGet(); else WCF_AppDonorPages.doPost();
        Boolean picture = RestContext.response.headers.get('Content-Type') == 'image/jpeg';
        Map<String, Object> out = picture ? new Map<String, Object>() : (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    static Map<String, Object> post(String path, Map<String, Object> body) { return run('POST', STAFF, path, null, body); }
    static Map<String, Object> donor(String path, Id cid) { return run('GET', DONOR, path, new Map<String, String>{ 'contact' => cid }, null); }
    static Map<String, Object> obj(Object o) { return (Map<String, Object>) o; }
    static List<Object> rows(Map<String, Object> a, String k) { return (List<Object>) a.get(k); }
    static Map<String, Object> id(Map<String, Object> o) { return new Map<String, Object>{ 'id' => o.get('id'), 'version' => o.get('version') }; }

    static Map<String, Object> part(String name, Decimal amount, List<Object> lines) {
        return new Map<String, Object>{ 'part' => name, 'amount' => amount, 'text' => 'What ' + name + ' paid for.', 'lines' => lines };
    }
    static Map<String, Object> report() {
        return new Map<String, Object>{ 'id' => null, 'version' => null, 'period' => '2025', 'starts' => '2025-01-01', 'ends' => '2025-12-31', 'source' => 'Sample source for 2025',
            'link' => 'https://example.org/form-990', 'parts' => new List<Object>{
                part('Programs', 640, new List<Object>{ new Map<String, Object>{ 'label' => 'Dog care and training', 'amount' => 400 } }),
                part('Administration', 90, new List<Object>()), part('Fundraising', 270, new List<Object>()) } };
    }
    static Map<String, Object> listing(String kind, String title) {
        return new Map<String, Object>{ 'id' => null, 'version' => null, 'kind' => kind, 'title' => title, 'story' => 'A sample listing.', 'purpose' => 'Food, vet care and training.',
            'fallback' => 'The other dogs in the program.', 'goal' => 1000, 'other' => null, 'ends' => null, 'news' => null, 'dog' => null, 'event' => null };
    }
    static Dog__c dog(String name, String status) {
        Dog__c d = new Dog__c(Name = name, Status__c = status, Sex__c = 'Female', Breed__c = 'Belgian Malinois', Date_of_Birth__c = System.now().addDays(-400));
        insert d;
        return d;
    }
    static Contact person(String last) {
        Contact c = new Contact(FirstName = 'Dana', LastName = last, Email = 'zz.' + last.toLowerCase() + '@example.com');
        insert c;
        return c;
    }
    static WCF_Donation__c gift(String key, String code, String status, Decimal amount, Id who) {
        return new WCF_Donation__c(Gift_Key__c = key, Sponsor_Code__c = code, Status__c = status, Amount__c = amount, Contact__c = who, Committed_On__c = System.now());
    }
    static Map<String, Object> openDog(Dog__c d) {
        Map<String, Object> b = listing('Dog', d.Name);
        b.put('dog', d.Id);
        Map<String, Object> l = obj(post('sponsors/save', b).get('listing'));
        return obj(post('sponsors/open', id(l)).get('listing'));
    }
    static Map<String, Object> first(Map<String, Object> answer) { return obj(rows(answer, 'listings')[0]); }

    @IsTest static void onlyTheDonorPagesRole() {
        System.runAs(WCF_AppTestRoles.staff('plain', new List<String>{ WCF_AppTestRoles.APP })) {
            for (String p : new List<String>{ 'funds', 'sponsors' }) System.assertEquals(403, run('GET', STAFF, p, null, null).get('_status'));
            System.assertEquals(403, post('funds/save', report()).get('_status'));
            System.assertEquals(403, run('GET', STAFF, 'photo', new Map<String, String>{ 'id' => 'x' }, null).get('_status'));
        }
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Fund_Report__c WHERE Source__c = 'Sample source for 2025']);
    }

    /** Finances > Use of funds is for super admins, who approve the figures as well (Seth, Dec 23 2026). */
    @IsTest static void superAdminsKeepThemToo() {
        System.runAs(WCF_AppTestRoles.staff('super', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Super_Admin' })) {
            for (String p : new List<String>{ 'funds', 'sponsors' }) System.assertEquals(200, run('GET', STAFF, p, null, null).get('_status'), p);
            Map<String, Object> go = id(obj(post('funds/save', report()).get('report')));
            System.assertEquals('bad_approval', post('funds/publish', go).get('error'), 'super admins write down who approved the figures too');
            go.put('approval', 'Approved by the sample board, Dec 1 2026');
            System.assertEquals('Published', obj(post('funds/publish', go).get('report')).get('status'));
        }
        // Another money role is not enough.
        System.runAs(WCF_AppTestRoles.staff('spend', new List<String>{ WCF_AppTestRoles.APP, 'WCF_Spending_Admin', 'WCF_Development' })) {
            System.assertEquals(403, run('GET', STAFF, 'funds', null, null).get('_status'));
        }
    }

    @IsTest static void donorsReadOnlyWhatWasPublished() {
        Contact c = person('Reader');
        System.runAs(editor()) {
            Map<String, Object> saved = post('funds/save', report());
            System.assertEquals(200, saved.get('_status'), JSON.serialize(saved));
            Map<String, Object> r = obj(saved.get('report'));
            System.assertEquals('Draft', r.get('status'));
            System.assertEquals(0, mine(donor('funds', c.Id)).size(), 'a draft never reaches donors');
            // Publishing needs a name behind the figures.
            System.assertEquals('bad_approval', post('funds/publish', id(r)).get('error'));
            Map<String, Object> go = id(r);
            go.put('approval', 'Approved by the sample board, Dec 1 2026');
            Map<String, Object> pub = obj(post('funds/publish', go).get('report'));
            System.assertEquals('Published', pub.get('status'));
            System.assertNotEquals(null, pub.get('publishedAt'));
            List<Object> seen = mine(donor('funds', c.Id));
            System.assertEquals(1, seen.size());
            System.assertEquals(new Set<String>{ 'period', 'starts', 'ends', 'source', 'link', 'parts' }, obj(seen[0]).keySet(), 'never who approved it');
            System.assertEquals(640, obj(rows(obj(seen[0]), 'parts')[0]).get('amount'));
            // A published report can't be edited, only taken down first.
            Map<String, Object> edit = report();
            edit.putAll(id(pub));
            System.assertEquals('changed', post('funds/save', edit).get('error'));
            Map<String, Object> down = obj(post('funds/takedown', id(pub)).get('report'));
            System.assertEquals(0, mine(donor('funds', c.Id)).size());
            edit.putAll(id(down));
            edit.put('source', 'Sample source for 2025, corrected');
            System.assertEquals(200, post('funds/save', edit).get('_status'));
            // Donors have read it, so it stays on file.
            Map<String, Object> now = obj(rows(run('GET', STAFF, 'funds', null, null), 'reports')[0]);
            System.assertEquals('was_published', post('funds/remove', id(now)).get('error'));
        }
    }
    static List<Object> mine(Map<String, Object> answer) {
        System.assertEquals(200, answer.get('_status'));
        return rows(answer, 'reports');
    }

    @IsTest static void figuresHaveToAddUp() {
        System.runAs(editor()) {
            Map<String, Object> over = report();
            over.put('parts', new List<Object>{ part('Programs', 100, new List<Object>{ new Map<String, Object>{ 'label' => 'Too much', 'amount' => 101 } }),
                part('Administration', 0, new List<Object>()), part('Fundraising', 0, new List<Object>()) });
            System.assertEquals('lines_over', post('funds/save', over).get('error'));
            for (String k : new List<String>{ 'period', 'starts', 'ends', 'source', 'parts' }) {
                Map<String, Object> b = report();
                b.put(k, null);
                System.assertEquals('bad_report', post('funds/save', b).get('error'), k);
            }
            Map<String, Object> twice = report();
            twice.put('parts', new List<Object>{ part('Programs', 1, null), part('Programs', 1, null), part('Fundraising', 1, null) });
            System.assertEquals('bad_report', post('funds/save', twice).get('error'));
            Map<String, Object> bad = report();
            bad.put('link', 'http://example.org');
            System.assertEquals('bad_link', post('funds/save', bad).get('error'));
            // One published report per period, and a never-published draft can go.
            Map<String, Object> a = obj(post('funds/save', report()).get('report')), b = obj(post('funds/save', report()).get('report'));
            Map<String, Object> go = id(a);
            go.put('approval', 'Approved by the sample board');
            System.assertEquals(200, post('funds/publish', go).get('_status'));
            go = id(b);
            go.put('approval', 'Approved by the sample board');
            System.assertEquals('same_period', post('funds/publish', go).get('error'));
            System.assertEquals(true, post('funds/remove', id(b)).get('removed'));
            System.assertEquals('bad_request', run('POST', STAFF, 'funds/save', null, 'not json').get('error'));
            System.assertEquals(404, post('funds/other', new Map<String, Object>()).get('_status'));
        }
    }

    @IsTest static void aDogIsOfferedOnlyWhileNobodyIsMatched() {
        Contact c = person('Giver'), handler = person('Handler');
        Dog__c d = dog('Sample Scout', 'In Training'), gone = dog('Sample Gone', 'Placed'), promised = dog('Sample Promised', 'In Training');
        insert new Placement__c(Dog__c = promised.Id, Recipient__c = handler.Id, Placement_Status__c = 'Pending');
        System.runAs(editor()) {
            Set<Object> free = new Set<Object>();
            for (Object o : rows(run('GET', STAFF, 'sponsors', null, null), 'dogs')) free.add(obj(o).get('id'));
            System.assert(free.contains((String) d.Id) && !free.contains((String) gone.Id) && !free.contains((String) promised.Id), 'only dogs nobody is matched with');
            for (Dog__c no : new List<Dog__c>{ gone, promised }) {
                Map<String, Object> b = listing('Dog', no.Name);
                b.put('dog', no.Id);
                System.assertEquals('dog_matched', post('sponsors/save', b).get('error'));
            }
            Map<String, Object> l = openDog(d);
            System.assertEquals('Open', l.get('status'));
            Map<String, Object> v = first(donor('sponsors', c.Id));
            System.assertEquals('open', v.get('state'));
            System.assertEquals(new Set<String>{ 'code', 'kind', 'title', 'story', 'purpose', 'fallback', 'goal', 'raised', 'ends', 'news', 'newsOn', 'photo', 'dog', 'event', 'media', 'id', 'state', 'mine' }, v.keySet());
            System.assertEquals(new Set<String>{ 'sex', 'breed', 'born', 'stage' }, obj(v.get('dog')).keySet());
            // The same dog can't be open twice.
            Map<String, Object> again = listing('Dog', 'Scout again');
            again.put('dog', d.Id);
            System.assertEquals('dog_listed', post('sponsors/open', id(obj(post('sponsors/save', again).get('listing')))).get('error'));
        }
        String code = [SELECT Name FROM WCF_Sponsor_Listing__c WHERE Title__c = 'Sample Scout'].Name;
        insert gift('ZZT-DOG-1', code, 'Processed', 50, c.Id);
        // Matched now: gone for everyone except the person who gave, and nobody is told why.
        update new Dog__c(Id = d.Id, Recipient__c = handler.Id);
        System.assertEquals(0, rows(donor('sponsors', handler.Id), 'listings').size());
        Map<String, Object> after = donor('sponsors', c.Id);
        System.assertEquals('closed', first(after).get('state'));
        System.assertEquals(null, obj(first(after).get('dog')).get('stage'));
        System.assert(!JSON.serialize(after).contains('Handler') && !JSON.serialize(after).contains(handler.Id) && !JSON.serialize(after).contains('matched'));
    }

    /** An open listing can't be moved onto a dog that already has an open one, the same as when a listing is opened. */
    @IsTest static void anOpenListingCantMoveOntoAListedDog() {
        Dog__c d = dog('Sample Scout', 'In Training'), birch = dog('Sample Birch', 'In Training');
        System.runAs(editor()) {
            openDog(d);
            Map<String, Object> l = openDog(birch);
            Map<String, Object> b = listing('Dog', birch.Name);
            b.putAll(id(l));
            b.put('dog', d.Id);
            System.assertEquals('dog_listed', post('sponsors/save', b).get('error'));
            // Keeping its own dog still saves.
            b.put('dog', birch.Id);
            System.assertEquals(200, post('sponsors/save', b).get('_status'));
        }
    }

    @IsTest static void giftsAreCountedOnceAndFairly() {
        Contact c = person('Monthly'), other = person('Other');
        Dog__c d = dog('Sample Ranger', 'In Kennel');
        Map<String, Object> l;
        User u = editor();
        System.runAs(u) { l = openDog(d); }
        String code = (String) l.get('code');
        WCF_Donation__c firstCharge = gift('ZZT-FA-1', code, 'Processed', 26.08, c.Id);
        firstCharge.Covered_Processing_Fee__c = 1.08;
        firstCharge.Stripe_Subscription_ID__c = 'sub_zztest_1';
        firstCharge.Processed_On__c = System.now().addDays(-31);
        WCF_Donation__c later = gift('ZZT-INV-1', null, 'Processed', 26.08, c.Id);
        later.Covered_Processing_Fee__c = 1.08;
        later.Stripe_Subscription_ID__c = 'sub_zztest_1';
        later.Processed_On__c = System.now().addDays(-1);
        WCF_Donation__c part = gift('ZZT-FA-2', code, 'Partly refunded', 100, other.Id);
        part.Refunded_Amount__c = 40;
        insert new List<WCF_Donation__c>{ firstCharge, later, part, gift('ZZT-FA-3', code, 'Failed', 500, c.Id), gift('ZZT-FA-4', code, 'Committed', 500, c.Id),
            gift('ZZT-FA-5', code, 'Refunded', 500, c.Id), gift('ZZT-FA-6', code, 'Disputed', 500, c.Id), gift('ZZT-FA-7', null, 'Processed', 500, c.Id) };
        Map<String, Object> v = first(donor('sponsors', c.Id));
        System.assertEquals(110, v.get('raised'), '25 + 25 + 60, without added fees, refunds, declines or gifts for something else');
        System.assertEquals(52.16, v.get('mine'), 'their own two charges, as on their receipts');
        // The monthly gift, and only to the person who gives it.
        List<Object> every = rows(donor('sponsors', c.Id), 'monthly');
        System.assertEquals(1, every.size());
        System.assertEquals(code, obj(every[0]).get('code'), 'the code is on the first charge only');
        System.assertEquals(52.16, obj(every[0]).get('given'));
        System.assertEquals(0, rows(donor('sponsors', other.Id), 'monthly').size());
        System.runAs(u) {
            // What donors were told can't change once a gift is in. The rest can.
            Map<String, Object> now = first(run('GET', STAFF, 'sponsors', null, null));
            System.assertEquals(true, now.get('locked'));
            for (String k : new List<String>{ 'purpose', 'fallback' }) {
                Map<String, Object> b = listing('Dog', 'Sample Ranger');
                b.putAll(id(now));
                b.put('dog', d.Id);
                b.put(k, 'Something else.');
                System.assertEquals('has_gifts', post('sponsors/save', b).get('error'), k);
            }
            Map<String, Object> b = listing('Dog', 'Sample Ranger');
            b.putAll(id(now));
            b.put('dog', d.Id);
            b.put('news', 'Ranger learned to sit.');
            b.put('other', 890);
            Map<String, Object> saved = obj(post('sponsors/save', b).get('listing'));
            System.assertEquals(String.valueOf(WCF_AppApi.todayEt()), saved.get('newsOn'));
            System.assertEquals('funded', saved.get('stopped'), '110 online + 890 in checks reaches the goal');
            System.assertEquals('changed', post('sponsors/close', id(now)).get('error'), 'an old version of the page changes nothing');
            System.assertEquals('Closed', obj(post('sponsors/close', id(saved)).get('listing')).get('status'));
        }
        System.assertEquals('closed', first(donor('sponsors', c.Id)).get('state'), 'the people who gave still see it');
        System.assertEquals(0, rows(donor('sponsors', person('Nobody').Id), 'listings').size());
        System.assertEquals('Sample Ranger', WCF_DonorPages.titles(new Set<String>{ code, 'SP-NOPE' }).get(code));
    }

    @IsTest static void eventsAndItems() {
        Contact c = person('Events');
        Id rt = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get('Volunteers_Campaign').getRecordTypeId();
        Campaign soon = new Campaign(Name = 'ZZTEST Sponsor Day', RecordTypeId = rt, IsActive = true, StartDate = WCF_AppApi.todayEt().addDays(20), EndDate = WCF_AppApi.todayEt().addDays(20));
        Campaign off = new Campaign(Name = 'ZZTEST Private Day', RecordTypeId = rt, IsActive = false, StartDate = WCF_AppApi.todayEt().addDays(20));
        insert new List<Campaign>{ soon, off };
        System.runAs(editor()) {
            Map<String, Object> hidden = listing('Event', 'Private Day');
            hidden.put('event', off.Id);
            System.assertEquals('event_off', post('sponsors/save', hidden).get('error'), 'an event the app may not show is never offered');
            Map<String, Object> b = listing('Event', 'Sponsor Day');
            b.put('event', soon.Id);
            Map<String, Object> l = obj(post('sponsors/save', b).get('listing'));
            System.assertEquals('Open', obj(post('sponsors/open', id(l)).get('listing')).get('status'));
            System.assertEquals(String.valueOf(soon.StartDate), obj(first(donor('sponsors', c.Id)).get('event')).get('start'));
            // An item without the two promises can be written down but not opened.
            Map<String, Object> item = listing('Item', 'Kennel fans');
            item.put('fallback', null);
            item.put('goal', null);
            Map<String, Object> draft = obj(post('sponsors/save', item).get('listing'));
            System.assertEquals('not_ready', post('sponsors/open', id(draft)).get('error'));
            item.putAll(id(draft));
            item.put('fallback', 'Other kennel repairs.');
            item.put('ends', '2020-01-01');
            draft = obj(post('sponsors/save', item).get('listing'));
            System.assertEquals('ended', post('sponsors/open', id(draft)).get('error'));
            for (Map<String, Object> bad : new List<Map<String, Object>>{ new Map<String, Object>{ 'kind' => 'Person' }, new Map<String, Object>{ 'title' => ' ' }, new Map<String, Object>{ 'goal' => -5 },
                    new Map<String, Object>{ 'ends' => 'soon' }, new Map<String, Object>{ 'kind' => 'Dog' }, new Map<String, Object>{ 'story' => 'x'.repeat(1501) } }) {
                Map<String, Object> x = listing('Item', 'Bad one');
                x.putAll(bad);
                System.assertEquals(400, post('sponsors/save', x).get('_status'), JSON.serialize(bad));
            }
        }
        update new Campaign(Id = soon.Id, IsActive = false);
        System.assertEquals(0, rows(donor('sponsors', c.Id), 'listings').size(), 'gone as soon as the event is no longer shown');
    }

    /** Emptying the goal or the checks-and-cash box takes the amount off the listing, instead of leaving the old one in place. */
    @IsTest static void anEmptiedAmountIsTakenOff() {
        System.runAs(editor()) {
            Map<String, Object> b = listing('Item', 'Kennel fans');
            b.put('other', 250);
            Map<String, Object> l = obj(post('sponsors/save', b).get('listing'));
            System.assertEquals(1000, l.get('goal'));
            System.assertEquals(250, l.get('raised'), 'checks and cash count toward the goal');
            b.putAll(id(l));
            b.put('goal', null);
            b.put('other', null);
            Map<String, Object> saved = obj(post('sponsors/save', b).get('listing'));
            System.assertEquals(null, saved.get('goal'), 'no goal any more');
            System.assertEquals(null, saved.get('other'));
            System.assertEquals(0, saved.get('raised'), 'and nothing typed in is still counted');
            System.assertEquals(false, saved.get('locked'));
        }
    }

    @IsTest static void photos() {
        Contact c = person('Photos');
        Dog__c d = dog('Sample Pixel', 'Intake');
        Blob jpeg = EncodingUtil.base64Decode('/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==');
        Map<String, Object> l;
        System.runAs(editor()) {
            l = openDog(d);
            Map<String, String> which = new Map<String, String>{ 'id' => (String) l.get('id') };
            System.assertEquals(404, run('GET', STAFF, 'photo', which, null).get('_status'));
            System.assertEquals('bad_file', run('POST', STAFF, 'photo', which, Blob.valueOf('GIF89a')).get('error'));
            System.assertEquals(200, run('POST', STAFF, 'photo', which, jpeg).get('_status'));
            System.assertEquals(200, run('GET', STAFF, 'photo', which, null).get('_status'));
        }
        Map<String, String> ask = new Map<String, String>{ 'contact' => c.Id, 'listing' => (String) l.get('id') };
        System.assertEquals(200, run('GET', DONOR, 'photo', ask, null).get('_status'));
        System.assertEquals((String) c.Id, RestContext.response.headers.get('X-WCF-Contact'));
        update new WCF_Sponsor_Listing__c(Id = (Id) (String) l.get('id'), Status__c = 'Closed');
        System.assertEquals(404, run('GET', DONOR, 'photo', ask, null).get('_status'), 'only of a listing this person may see');
        System.runAs(editor()) {
            System.assertEquals(200, run('POST', STAFF, 'photo/remove', new Map<String, String>{ 'id' => (String) l.get('id') }, Blob.valueOf('')).get('_status'));
        }
    }

    /** A monthly gift that stopped is not called running. */
    @IsTest static void aMonthlyGiftThatStopped() {
        Contact c = person('Stopped');
        WCF_Donation__c old = gift('ZZT-FA-OLD', null, 'Processed', 25, c.Id), back = gift('ZZT-FA-BACK', null, 'Refunded', 25, c.Id), now = gift('ZZT-FA-NOW', null, 'Processed', 40, c.Id);
        old.Stripe_Subscription_ID__c = 'sub_zztest_old';
        old.Processed_On__c = System.now().addDays(-60);
        back.Stripe_Subscription_ID__c = 'sub_zztest_back';
        back.Processed_On__c = System.now().addDays(-2);
        now.Stripe_Subscription_ID__c = 'sub_zztest_now';
        now.Processed_On__c = System.now().addDays(-2);
        insert new List<WCF_Donation__c>{ old, back, now };
        List<Object> every = rows(donor('sponsors', c.Id), 'monthly');
        System.assertEquals(1, every.size());
        System.assertEquals(40, obj(every[0]).get('amount'));
        System.assertEquals(null, obj(every[0]).get('code'), 'for wherever WCF needs it');
    }

    @IsTest static void photosAndVideosOfWhatGiftsPayFor() {
        Contact c = person('Gallery');
        String jpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==', key = 'sponsor/0123abcd-0123-4abc-8def-0123456789ab';
        String lid, video;
        System.runAs(editor()) {
            Map<String, Object> l = obj(post('sponsors/save', listing('Program', 'Sample classes')).get('listing'));
            lid = (String) l.get('id');
            System.assertEquals('Program', l.get('kind'));
            System.assertEquals(200, post('sponsors/open', id(l)).get('_status'));
            Map<String, Object> photo = new Map<String, Object>{ 'listing' => lid, 'kind' => 'photo', 'caption' => 'New workbooks', 'jpeg' => jpeg };
            System.assertEquals(200, post('media/save', photo).get('_status'));
            System.assertEquals(200, run('GET', STAFF, 'media/room', new Map<String, String>{ 'listing' => lid }, null).get('_status'));
            Map<String, Object> clip = new Map<String, Object>{ 'listing' => lid, 'kind' => 'video', 'caption' => 'First class', 'jpeg' => jpeg, 'key' => key, 'type' => 'video/mp4', 'size' => 5000 };
            List<Object> shown = rows(obj(post('media/save', clip).get('listing')), 'media');
            System.assertEquals(2, shown.size());
            for (Object o : shown) {
                System.assertEquals(new Set<String>{ 'id', 'kind', 'caption', 'on' }, obj(o).keySet());
                if (obj(o).get('kind') == 'video') video = (String) obj(o).get('id');
            }
            System.assertEquals(key, run('GET', STAFF, 'media/video', new Map<String, String>{ 'id' => video }, null).get('key'));
            System.assertEquals(200, run('GET', STAFF, 'media', new Map<String, String>{ 'id' => video }, null).get('_status'));
            for (Map<String, Object> bad : new List<Map<String, Object>>{ new Map<String, Object>{ 'caption' => ' ' }, new Map<String, Object>{ 'kind' => 'file' }, new Map<String, Object>{ 'key' => 'handler/x' },
                    new Map<String, Object>{ 'type' => 'text/html' }, new Map<String, Object>{ 'jpeg' => 'R0lGODlh' } }) {
                Map<String, Object> x = clip.clone();
                x.putAll(bad);
                System.assertEquals(400, post('media/save', x).get('_status'), JSON.serialize(bad));
            }
        }
        System.assertEquals(key, videoOf(donor('sponsors', c.Id)).get('key'), 'the app needs to know where it is');
        Map<String, String> ask = new Map<String, String>{ 'contact' => c.Id, 'media' => video };
        System.assertEquals(200, run('GET', DONOR, 'media', ask, null).get('_status'));
        System.assertEquals((String) c.Id, RestContext.response.headers.get('X-WCF-Contact'));
        update new WCF_Sponsor_Listing__c(Id = (Id) lid, Status__c = 'Closed');
        System.assertEquals(404, run('GET', DONOR, 'media', ask, null).get('_status'), 'only of a listing this person may see');
        System.runAs(editor()) {
            Map<String, Object> gone = post('media/remove', new Map<String, Object>{ 'id' => video });
            System.assertEquals(key, gone.get('key'));
            System.assertEquals(1, rows(obj(gone.get('listing')), 'media').size());
        }
    }
    static Map<String, Object> videoOf(Map<String, Object> answer) {
        for (Object o : rows(first(answer), 'media')) if (obj(o).get('kind') == 'video') return obj(o);
        return new Map<String, Object>();
    }

    @IsTest static void onlySoManyVideos() {
        System.runAs(editor()) {
            String lid = (String) obj(post('sponsors/save', listing('Item', 'Kennel fans')).get('listing')).get('id');
            List<WCF_Sponsor_Media__c> four = new List<WCF_Sponsor_Media__c>();
            for (Integer i = 0; i < 4; i++) four.add(new WCF_Sponsor_Media__c(Listing__c = (Id) lid, Kind__c = 'Video', Caption__c = 'Clip'));
            insert four;
            System.assertEquals('media_full', run('GET', STAFF, 'media/room', new Map<String, String>{ 'listing' => lid }, null).get('error'));
        }
        System.runAs(WCF_AppTestRoles.staff('plain2', new List<String>{ WCF_AppTestRoles.APP })) {
            System.assertEquals(403, post('media/save', new Map<String, Object>()).get('_status'));
            System.assertEquals(403, run('GET', STAFF, 'media', new Map<String, String>{ 'id' => 'x' }, null).get('_status'));
        }
    }

    @IsTest static void donorSideRefusesAnythingElse() {
        Contact c = person('Refused');
        System.assertEquals(400, run('GET', DONOR, 'funds', new Map<String, String>(), null).get('_status'));
        System.assertEquals(400, run('GET', DONOR, 'funds', new Map<String, String>{ 'contact' => c.Id, 'x' => '1' }, null).get('_status'));
        System.assertEquals(400, run('GET', DONOR, 'sponsors', new Map<String, String>{ 'contact' => UserInfo.getUserId() }, null).get('_status'));
        System.assertEquals(404, donor('else', c.Id).get('_status'));
        Id cid = c.Id;
        delete c;
        System.assertEquals(404, donor('funds', cid).get('_status'));
    }
}
