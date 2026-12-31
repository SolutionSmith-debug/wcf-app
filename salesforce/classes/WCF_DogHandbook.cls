/**
 * WCF_DogHandbook: WCF's Working Canine Nutrition & Feeding Handbook and its tracker workbook, for WCF_MemberHandler (a handler's
 * "Dog food" page) and WCF_AppDogs (the staff Dogs page). It has no route of its own: each of those checks who is asking first.
 *
 * The text is WCF's own, so it is in no repository. It is three static resources, loaded by hand (salesforce/README.md, "Nutrition handbook"):
 *   WCF_DogHandbook         the text, as JSON in the lesson format (salesforce/README.md, "Lessons")
 *   WCF_DogHandbookPdf      the handbook as a PDF
 *   WCF_DogFeedingWorkbook  the feeding tracker as an Excel workbook
 * Until the text is there, the app shows no handbook at all.
 */
public without sharing class WCF_DogHandbook {
    static final String TEXT = 'WCF_DogHandbook';
    public static final Map<String, String> FILES = new Map<String, String>{ 'pdf' => 'WCF_DogHandbookPdf', 'xlsx' => 'WCF_DogFeedingWorkbook' };
    public static final Map<String, String> TYPES = new Map<String, String>{
        'pdf' => 'application/pdf', 'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    };
    /** What a test reads instead of the org's own resources, by name. */
    @TestVisible static Map<String, Blob> testFiles;

    /** Whether WCF has loaded the text. */
    public static Boolean ready() { return !named(new Set<String>{ TEXT }).isEmpty(); }

    /** The text (null when it isn't loaded) and which files can be downloaded. */
    public static Map<String, Object> book() {
        Set<String> there = named(new Set<String>(FILES.values()));
        List<String> loaded = new List<String>();
        for (String f : FILES.keySet()) if (there.contains(FILES.get(f))) loaded.add(f);
        Blob b = body(TEXT);
        return new Map<String, Object>{ 'handbook' => b == null ? null : b.toString(), 'files' => loaded };
    }

    /** One file by its short name, or null. */
    public static Blob file(String f) { return FILES.containsKey(f) ? body(FILES.get(f)) : null; }

    static Set<String> named(Set<String> names) {
        Set<String> out = new Set<String>();
        for (StaticResource s : [SELECT Name FROM StaticResource WHERE Name IN :names AND NamespacePrefix = null]) out.add(s.Name);
        if (testFiles != null) { out = names.clone(); out.retainAll(testFiles.keySet()); }
        return out;
    }
    static Blob body(String name) {
        List<StaticResource> s = [SELECT Body FROM StaticResource WHERE Name = :name AND NamespacePrefix = null LIMIT 1];
        if (testFiles != null) return testFiles.get(name);
        return s.isEmpty() ? null : s[0].Body;
    }
}
