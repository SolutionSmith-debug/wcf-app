// Each state's own pages about charity registration and corporate reports, for one place's page (Seth, Dec 28 2026: "when you click into
// each state, you get deep links to all of the appropriate information"). Public pages only: nothing here is about WCF.
//
// Found on each state's own site on Dec 28 2026; Nebraska, Wyoming and Indiana get the national list of offices instead. States move their pages, so change LINKS_READ with the links. Never a page that signs
// someone in with a name or key in its address. North Carolina asks for no automated searches: a person opens its search page.

export const LINKS_READ = "2026-12-28";
type Urls = { office: string; file?: string; search?: string; forms?: string };

/** The state charity officials' own association, which lists every state's office. */
const EVERY_OFFICE = "https://www.nasconet.org/resources/state-government/";
const WI = "https://dfi.wi.gov/Pages/BusinessServices/CharitableProfessionalOrganizations", MS = "https://charities.sos.ms.gov/online/portal/ch/page", FL = "https://consumercompliance.fdacs.gov";

const CHARITY: Record<string, Urls> = {
  AL: { office: "https://www.alabamaag.gov/consumer-protection/charitable-organizations/", file: "https://ago.igovsolution.net/online/UserRegistrations/Business_Login.aspx", search: "https://ago.igovsolution.net/online/Lookups/Business.aspx" },
  AK: { office: "https://law.alaska.gov/department/civil/consumer/charityreg.html", search: "https://law.alaska.gov/department/civil/consumer/charities_list.html", forms: "https://law.alaska.gov/pdf/consumer/RegIntructions-Online.pdf" },
  AZ: { office: "https://azsos.gov/business/other-services/veterans-charities-organizations", search: "https://azsos.gov/business/other-services/veterans-charities-organizations/veterans-charities-list", forms: "https://azsos.gov/media/175" },
  AR: { office: "https://sos.arkansas.gov/business-commercial-services-bcs/nonprofit-charitable-entities/charitable-entities", search: "https://www.sos.arkansas.gov/corps/charity/index.php" },
  CA: { office: "https://oag.ca.gov/charities", file: "https://ca-rcf.evokeplatform.com/app/registrationPortal/home", search: "https://ca-rcf.evokeplatform.com/app/publicPortal/verification", forms: "https://oag.ca.gov/charities/forms" },
  CO: { office: "https://coloradosos.gov/pubs/charities/charitableHome.html", file: "https://www.coloradosos.gov/ccsa/pages/secure/loginRedirect.xhtml", search: "https://www.coloradosos.gov/ccsa/pages/search/basic.xhtml", forms: "https://coloradosos.gov/pubs/charities/instructions/charity/renew.html" },
  CT: { office: "https://portal.ct.gov/dcp/charities/charitable-solicitation-registration-information", file: "https://www.elicense.ct.gov/", search: "https://portal.ct.gov/DCP/License-Services-Division/License-Division/Verify-a-License-Permit-or-Registration" },
  DE: { office: "https://attorneygeneral.delaware.gov/fraud/" },
  DC: { office: "https://dlcp.dc.gov/page/charitable-services-business-0", file: "https://boss.dc.gov/", search: "https://scout.dcra.dc.gov/" },
  FL: { office: "https://www.fdacs.gov/business-services/solicitation-of-contributions", file: `${FL}/`, search: `${FL}/Check-A-Charity/` },
  GA: { office: "https://sos.ga.gov/how-to-guide/how-guide-charitable-organization", file: "https://georgiasos.seamlessdocs.com/sc/charitiesdivision", search: "https://verify.sos.ga.gov/Verification", forms: "https://sos.ga.gov/sites/default/files/2022-01/c-100_initial_and_reinstatement_charity_registration_update_11.8_.2018_4.pdf" },
  HI: { office: "https://ag.hawaii.gov/tax", file: "https://ag.hawaii.gov/tax/file/", search: "https://ag.hawaii.gov/tax/search/" },
  ID: { office: "https://www.ag.idaho.gov/consumer-protection/" },
  IL: { office: "https://illinoisattorneygeneral.gov/Consumer-Protection/Charities", file: "https://charitable.illinoisattorneygeneral.gov/", search: "https://charitable.illinoisattorneygeneral.gov/search", forms: "https://illinoisattorneygeneral.gov/Consumer-Protection/Charities/Filing-and-Reporting-for-Organizations" },
  KS: { office: "https://www.ag.ks.gov/divisions/civil/licensing-inspections/charitable-organization-registration", search: "https://www.ag.ks.gov/divisions/public-protection/resources/registration-directory-for-charitable-organizations", forms: "https://www.ag.ks.gov/home/showpublisheddocument/2630/639040916899800000" },
  KY: { office: "https://www.ag.ky.gov/Resources/Consumer-Resources/charity/Pages/default.aspx", forms: "https://ag.ky.gov/Resources/Consumer-Resources/charity/Pages/registration.aspx" },
  LA: { office: "https://ag.louisiana.gov/Charities" },
  ME: { office: "https://www.maine.gov/pfr/professionallicensing/professions/charitable-solicitations-act/licensing/charitable-organizations", file: "https://licensing.web.maine.gov/cgi-bin/online/licensing/begin.pl", search: "https://www.pfr.maine.gov/ALMSOnline/ALMSQuery/Welcome.aspx", forms: "https://www.maine.gov/pfr/professionallicensing/professions/charitable-solicitations-act/applications-forms" },
  MD: { office: "https://sos.maryland.gov/Charity/Pages/default.aspx", file: "https://onestop.md.gov/", search: "https://onestop.md.gov/list_views/62f3e1797f7e3200016a3dab" },
  MA: { office: "https://www.mass.gov/info-details/online-charity-filing-portal", file: "https://masscharities.my.site.com/CharityPortal/s/login/", search: "https://masscharities.my.site.com/FilingSearch/s/" },
  MI: { office: "https://www.michigan.gov/consumerprotection/charities", search: "https://www.michigan.gov/agcharitysearch", forms: "https://www.michigan.gov/consumerprotection/charities/forms" },
  MN: { office: "https://www.ag.state.mn.us/Charity/InfoCharitableorgandTrusts.asp", search: "https://www.ag.state.mn.us/Charity/Search/Default.asp", forms: "https://www.ag.state.mn.us/Charity/DownloadForms.asp" },
  MS: { office: `${MS}/instructions/Portal.aspx`, file: `${MS}/charities-online-filing/Portal.aspx`, search: `${MS}/charities-search/Portal.aspx` },
  MO: { office: "https://ago.mo.gov/get-help/programs-services-from-a-z/charity/for-nonprofits/registration-faqs/" },
  NV: { office: "https://www.nvsos.gov/licensing/charitable-organizations", search: "https://orion.nv.gov/portal/public/", forms: "https://www.nvsos.gov/licensing/state-business-license/nonprofit-solicitation-requirements" },
  NH: { office: "https://www.doj.nh.gov/bureaus/charitable-trusts-unit", file: "https://www.doj.nh.gov/businesses/annual-registrations", search: "https://www.doj.nh.gov/bureaus/charitable-trusts-unit/registered-charities", forms: "https://www.doj.nh.gov/bureaus/charitable-trusts-unit/ctu-forms" },
  NJ: { office: "https://dca.njoag.gov/charities/", file: "https://dca.njoag.gov/charities/charities-registration-information-portal/", search: "https://charportal.dca.njoag.gov/Charity-Registration/CHR-Public-Search-Page/", forms: "https://dca.njoag.gov/charities/frequently-asked-questions/" },
  NM: { office: "https://nmdoj.gov/get-help/charities/", file: "https://secure.nmdoj.gov/coros/", search: "https://secure.nmdoj.gov/CharitySearch/" },
  NY: { office: "https://ag.ny.gov/resources/government-organizations/charities-nonprofits-fundraisers/charities-registration", file: "https://ag.ny.gov/i-want/registersubmit-filing", search: "https://charities-search.ag.ny.gov/RegistrySearch", forms: "https://ag.ny.gov/resources/government-organizations/charities-nonprofits-fundraisers/charities-annual-filing-char500" },
  NC: { office: "https://sosnc.gov/divisions/charities", file: "https://sosnc.gov/divisions/charities/online_filing", search: "https://sosnc.gov/online_services/search/by_title/search_charities", forms: "https://sosnc.gov/forms/by_title/_Charities" },
  ND: { office: "https://www.sos.nd.gov/business/nonprofit-services/charitable-organizations", file: "https://firststop.sos.nd.gov/", search: "https://firststop.sos.nd.gov/" },
  OH: { office: "https://charitable.ohioago.gov/Charity-Registration", file: "https://charitableregistration.ohioago.gov/", search: "https://charitableregistration.ohioago.gov/Charities/ResearchCharities" },
  OK: { office: "https://oklahoma.gov/sos/businesses/charitable-organizations.html", file: "https://business.sos.ok.gov/corp/change.aspx?fClass=52", search: "https://business.sos.ok.gov/corp/charityInquiryFind.aspx", forms: "https://oklahoma.gov/sos/businesses/charitable-organizations/charity-forms.html" },
  OR: { office: "https://www.doj.state.or.us/charitable-activities/annual-reporting-for-charities/", file: "https://justice.oregon.gov/paymentportal/", search: "https://justice.oregon.gov/charities", forms: "https://www.doj.state.or.us/charitable-activities/annual-reporting-for-charities/file-your-annual-report/" },
  PA: { office: "https://www.pa.gov/agencies/dos/programs/charities", file: "https://www.charities.pa.gov/#/page/default", search: "https://www.charities.pa.gov/#/page/searchCharities", forms: "https://www.pa.gov/agencies/dos/resources/charities-resources/registration-forms-and-documents" },
  RI: { office: "https://dbr.ri.gov/banking-securities-and-charitable-organizations/securities-and-charities/charitable-organizations", file: "https://elicensing.ri.gov/", search: "https://elicensing.ri.gov/Lookup/LicenseLookup.aspx" },
  SC: { office: "https://www.sos.sc.gov/online-filings/charities-pfrs-and-raffles/charities", file: "https://www.sos.sc.gov/before-you-file-online", search: "https://search.scsos.com/charities" },
  SD: { office: "https://consumer.sd.gov/fastfacts/charity.aspx" },
  TN: { office: "https://sos.tn.gov/charities", file: "https://tncab.tnsos.gov/portal", search: "https://tncab.tnsos.gov/registered-charities-search" },
  TX: { office: "https://www.sos.texas.gov/statdoc/faqs3500.shtml" },
  UT: { office: "https://commerce.utah.gov/dcp/for-businesses/charities/", file: "https://commerce.utah.gov/corporations/renewal-process/" },
  VT: { office: "https://ago.vermont.gov/paid-fundraisers" },
  VA: { office: "https://www.vdacs.virginia.gov/food-charitable-solicitation.shtml", file: "https://vdacs.evokeplatform.com/app/charitiesPortal", search: "https://vdacs.evokeplatform.com/app/publicPortal", forms: "https://www.vdacs.virginia.gov/pdf/oca102registrationstatement.pdf" },
  WA: { office: "https://www.sos.wa.gov/corporations-charities", file: "https://ccfs.sos.wa.gov/#/", search: "https://ccfs.sos.wa.gov/#/cftSearch", forms: "https://www.sos.wa.gov/corporations-charities/nonprofits-charities/charities/charitable-org-online-filing-instructions/file-charity-renewal-online" },
  WV: { office: "https://sos.wv.gov/business/charities/charitable-organizations", file: "https://erls.wvsos.gov/", search: "https://erls.wvsos.gov/OnlineCharitiesSearch/Search", forms: "https://sos.wv.gov/charitable-organizations-professional-fundraiser-forms-and-fees" },
  WI: { office: `${WI}/OnlineServices.aspx`, file: "https://dfi.wi.gov/ice/berg/default.aspx", search: "https://dfi.wi.gov/ice/berg/Registration/Search.aspx", forms: `${WI}/Forms.aspx` },
};

/** The corporation's own report, where WCF files one or may have to. */
const CORPORATE: Record<string, { file: string; search: string }> = {
  DC: { file: "https://corponline.dlcp.dc.gov/", search: "https://corponline.dlcp.dc.gov/" },
  FL: { file: "https://dos.fl.gov/sunbiz/manage-business/efile/annual-report/", search: "https://dos.fl.gov/sunbiz/search/" },
  MI: { file: "https://www.michigan.gov/lara/bureau-list/cscl/corps", search: "https://mibusinessregistry.lara.state.mi.us/search/business" },
  MT: { file: "https://biz.sosmt.gov", search: "https://biz.sosmt.gov" },
  ND: { file: "https://sos.nd.gov/business/nonprofit-services/maintain-nonprofit", search: "https://firststop.sos.nd.gov/" },
};

export interface StateLink { label: string; href: string }
/** The links that were found, in the order someone needs them. The same page is never listed twice. */
const once = (links: [string, string | undefined][]): StateLink[] =>
  links.flatMap(([label, href], i) => (href && links.findIndex(([, h]) => h === href) === i ? [{ label, href }] : []));

export function charityLinks(place: string): StateLink[] {
  const u = CHARITY[place];
  if (!u) return [{ label: "Find the state's charity office", href: EVERY_OFFICE }];
  return once([["Charity office", u.office], ["File or renew", u.file], ["Look up a charity", u.search], ["Forms and instructions", u.forms]]);
}
export function corporateLinks(place: string): StateLink[] {
  const u = CORPORATE[place];
  return u ? once([["File the corporate report", u.file], ["Look up a corporation", u.search]]) : [];
}
