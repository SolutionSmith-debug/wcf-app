import type { ReactNode } from "react";
import { CONTACT_EMAIL, ORG } from "./links";
import { NOTICE_DATE } from "./version";

/* Plain-language notices for the WCF web app. Staff and members each have their own privacy notice
   and terms; the cookie and accessibility pages cover both.
   Keep every statement true of the code: if the app starts collecting something new, or adds a
   cookie, a third party or a tracker, update the matching notice in the same change, and the date in
   version.ts with it.
   Statements here were written for WCF's review; they are not legal advice. */

export const UPDATED = new Date(`${NOTICE_DATE}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });

export type LegalDoc = "privacy" | "terms" | "cookies" | "accessibility" | "member-privacy" | "member-terms";

const Mail = () => <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

export const LEGAL: Record<LegalDoc, { title: string; body: ReactNode }> = {
  privacy: {
    title: "Privacy notice",
    body: (
      <>
        <p>
          This notice covers the Team Room, the staff side of the WCF app (this website). {ORG} runs it for its own
          staff and authorized volunteers. People in WCF's programs, volunteers and donors have
          their <a href="/member/privacy">own privacy notice</a>. Neither covers warriorschoice.org or
          WCF's forms, which have their own notices.
        </p>
        <h2>Where records live</h2>
        <p>
          People's records stay in WCF's Salesforce. This app shows them to you and saves the
          updates you make back to Salesforce. It does not keep its own copy of anyone's record. For
          members with an app account it keeps only what signing in needs (see
          the <a href="/member/privacy">member notice</a>). Members' applications, saved drafts and
          uploads go to Salesforce too. One exception: training photos and videos that dog
          handlers send, videos staff add to a sponsorship or a community post, and the proof members send for the leaderboard, are kept in the app's own file storage at Cloudflare, because
          videos are too large for Salesforce. Salesforce holds a record of each one, and that record decides who can play it.
          What you can see is decided by your Salesforce user, its profile and its permission sets.
        </p>
        <h2>What this app stores about staff</h2>
        <ul>
          <li>
            <strong>Your sign-in session</strong>: your Salesforce user ID and name, the Salesforce
            organization you signed in to, and the times you signed in and were last active. The
            Salesforce access keys for your session are stored encrypted. A session ends after 30
            minutes without activity, after 12 hours at most, or when you sign out, and is then
            deleted.
          </li>
          <li>
            <strong>Your own profile</strong>: several people can share one Salesforce login, so after Salesforce you sign in with your
            last name and a PIN you set. Your name, the login you are under and, if WCF linked it, your own participant or volunteer
            record are kept in the app, not in Salesforce. What you save in Salesforce is saved there under the login, and the app keeps whose it
            is: which Team chat messages and time entries are yours, and the activity log below. The app keeps your PIN only in a scrambled form that can&rsquo;t be read back, so nobody at WCF can look it up. When you leave, your
            profile is turned off, your PIN is deleted, and what you did keeps your name.
          </li>
          <li>
            <strong>When you were last here</strong>: the time you were last active in the app, kept with your profile&rsquo;s or your Salesforce
            user ID so the home page can show what changed since then. Deleted after 12 months without a visit.
          </li>
          <li>
            <strong>Team chat</strong>: what you write to other staff, who it is to, when, and who checked something off or opened it again are kept in
            WCF&rsquo;s Salesforce, not in this app. Everyone it is to can read it. Leadership can also read what is written to any
            responsibility, and a Salesforce administrator could read any of it in Salesforce. You can take back what you wrote. When
            you ask someone to do something, they get an email that says only that something is waiting. Salesforce also keeps how
            far you have read, so the app can count what is new.
          </li>
          <li>
            <strong>Board meetings</strong>: if you run them, what you write in the board&rsquo;s chat shows to every board member as from the
            Secretary or the Chair, without your name, and is kept in WCF&rsquo;s Salesforce with the meeting&rsquo;s records. The board&rsquo;s
            Secretary can see staff names, to say who carries out what the board decided.
          </li>
          <li>
            <strong>Feedback</strong>: a bug report, feedback or a suggestion you send is kept in WCF&rsquo;s Salesforce with your name and the day, and
            a bug report with a rough name for what you were using, such as &ldquo;Chrome on Windows&rdquo;. Admins read it. You see what you sent and
            whether someone is working on it.
          </li>
          <li>
            <strong>AI agents you connect</strong> (see below): the name the agent gives, the address it returns to, whether
            you let it record changes, when it was connected and last used, and its own Salesforce access keys, stored
            encrypted. A connection ends after 12 hours at most, when you disconnect it, or when WCF takes away your
            permission, and is then deleted.
          </li>
          <li>
            <strong>An activity log</strong>, under your own name: when you sign in or out, give your PIN or a wrong one, set a new PIN, hand the login to someone else, add or change a colleague&rsquo;s profile, save an update, message someone or log a call from a follow-up (which follow-up, how, and whether it went, never the words), log or change your time, write, answer or take back a message in Team chat, or add a task to one or check it off (which one, never the words), change what members can ask to talk about, close a time to calls or open it again, set, move, cancel or finish a booking (which one, never the time or what the person wrote), change your hours or time away, set up, change, answer or cancel a meeting (that you did, never the hours, its name or who is asked), add, change or take off something on WCF&rsquo;s Google calendar or connect it (never what it says), send feedback or change where a piece of it stands (which one, never the words), invite someone to
            create an account, open or mark seen a dog handler's upload, open a person's assessment scores, open a person's page, scores or intake answers in the class dashboard, open the Participant progress page, open a class's
            weekly check scores or a person's weekly check answers, change, approve or hide weekly check questions (which week,
            never the words, answers or scores), move a service
            dog applicant to another stage (not the reason you give, which goes to Salesforce), check a binder address with
            USPS (USPS's answer, not the address), try to open your own participant record, give
            or take away a colleague's role in the app, post, change, move or take
            down a website event, change, publish or take down what donors read about WCF&rsquo;s money, open, change or close
            something donors can sponsor (which one, never the words or amounts), do a step for a board meeting, a vote or its minutes, or open a board member&rsquo;s own pages (which record, never the words or how anyone voted), add, change, show, hide or delete a workout, challenge,
            recipe, lifting program or exercise for members (which one, never the words), open the workout logs members share (never whose, or the numbers), open the blood work list or one member&rsquo;s blood work (whose, never a test or a result), add or take off what a dog&rsquo;s DNA report says (which dog, never what it says), open the proof or the video a member sent for the leaderboard, approve it, send it back or take it off (which one, never the event, the number or the reason), add a picture to the website, add or change a
            shop product (which one and which details, never the words or prices), mark a shop order
            printed, packed, on hold or shipped or undo that, buy, open or void its shipping label (which order, never the buyer or the price), say whether a payment was a gift, add, finish, skip or put back a donor&rsquo;s thank-you, change
            when thank-yous are made (never the donor&rsquo;s name, an amount or the message), make a donor&rsquo;s giving history as
            a PDF (which year), show or take down a post
            in the member community (and the reason you picked, never the post), see who wrote a post on the community&rsquo;s No names board (never the name), see, leave or take down a private message a
            member reported (never the message or who wrote it), post there as WCF (not your words), add, change or close a
            topic or group (never its name), change
            the community's settings (which switches are on, never the watch phrases), add or remove a note about someone&rsquo;s
            volunteering (whose record, never the note), name or stop an outreach volunteer, give them a task or an inquiry, take one back or say WCF followed up (whose record, never the words), connect or disconnect an AI
            agent, or an agent you connected does something as you, with the record's ID and whether it worked. The log
            never holds notes, assessment
            scores, minutes, money or other content of a record. Entries are deleted after 12 months. WCF's Salesforce
            admins can read it on the app's Systems &amp; Governance page.
          </li>
          <li>
            <strong>Changes to your access</strong>: when a super admin gives you a role in this app or takes one away,
            Salesforce keeps who did it, when, which role and the reason they typed. Only super admins see that list in
            the app.
          </li>
        </ul>
        <p>This app does not store your Salesforce password. You type it on Salesforce's own page.</p>
        <h2>Safety flags and assessment scores</h2>
        <ul>
          <li>
            In this app, high-risk follow-ups, and check-in results that need a call, show only to staff with a safety role (the program
            safety lead, the deputy and staff with a response duty). They see that a follow-up is needed, never scores or answers.
            Staff on the Class facilitator track and the Resiliency track can also see where a high-risk follow-up stands for someone in a class (below).
          </li>
          <li>
            In this app, assessment scores show only to the one person WCF has approved to view them: one person at a time, read only, with
            no download. Each time they are opened, the activity log records who opened them, whose record and when.
          </li>
          <li>
            There is one exception. Staff on the Class facilitator track or the Resiliency track, who run Resiliency classes, can open these for someone who has
            a place in a class that is planned or running, one person at a time, with no download: the scores from each check-in, the
            answers on the intake, their phone number and email address, and whether there is a high-risk follow-up, how far along it is and who has it. Each
            time a person&rsquo;s page, scores or answers are opened is recorded the same way.
          </li>
          <li>
            The Participant progress page shows how scores change on average, for everyone, by class, and with or without a
            service dog. It shows only to staff with the Participant progress role and to the person approved to view scores.
            It never shows a name or one person&rsquo;s score, and shows nothing for a group of fewer than 5 people.
          </li>
          <li>
            Weekly checks are the short quizzes after each Resiliency session, not assessments. The questions, and each
            participant&rsquo;s answers and how many they got right, show only to staff with the Weekly checks role. Salesforce keeps who
            last changed a question and who approved each week.
          </li>
          <li>No one can open their own participant record, flags or scores through a staff account.</li>
          <li>
            Members&rsquo; community posts show, with their names, only to staff who hold the Community moderator role. A
            moderator who is also a participant can&rsquo;t show or take down their own post. When you post there as WCF,
            members see &ldquo;Warriors Choice Foundation&rdquo;, and Salesforce keeps which staff member posted it.
            Posts on the No names board show to moderators without a name until they ask for it, one post at a time, and
            each time is logged. Use it only to keep people safe or to look after the community.
          </li>
          <li>
            Private messages between two members never show to staff in this app, unless one of the two reports a
            message. Community moderators then see that message and up to 5 before it, with both names, and nothing else
            of the conversation. Each time reported messages show to a moderator, that is logged.
          </li>
        </ul>
        <h2>Check-in results sent outside this app</h2>
        <p>
          Check-in results are also summarized and sent by email, with the person&rsquo;s name, to appropriate WCF personnel. That includes
          the results of staff who took part in the program. This app&rsquo;s activity log doesn&rsquo;t cover those emails. Keep them inside
          WCF and don&rsquo;t forward them.
        </p>
        <h2>Volunteer hours for work outside an event</h2>
        <ul>
          <li>
            Super admins and community relations staff see the hours volunteers log for work outside an event: who, the day, how
            long, the kind of work, where, and what they wrote. They approve, change or leave out each entry, and can add hours
            themselves. Salesforce keeps who decided and when, and the hours as first sent. You can&rsquo;t do this for your own hours.
          </li>
          <li>
            A volunteer&rsquo;s link opens that person&rsquo;s hours and certificate without a sign-in for 90 days, and can&rsquo;t be switched
            off sooner. Send it only to them. The activity log records that you made or emailed a link, made a certificate or decided on
            hours, and for whom, never the hours or what was done. AI agents get none of it.
          </li>
        </ul>
        <h2>Outreach volunteers</h2>
        <ul>
          <li>
            Super admins and community relations staff can name a volunteer who does outreach for WCF. That volunteer gets one more page in
            their own app account, where they record who they reached and finish tasks. Staff read what they write there, with their
            name. Outreach volunteers have no Salesforce sign-in and get no program records.
          </li>
          <li>
            Those staff can hand a website, partner or volunteer inquiry to an outreach volunteer. The volunteer sees that person&rsquo;s name,
            phone number, email address and message until they finish, give it back or staff take it back. Salesforce keeps who handed it over and when.
          </li>
        </ul>
        <h2>A participant&rsquo;s primary care doctor</h2>
        <ul>
          <li>
            Staff who work with the Resiliency program can keep the name, clinic, phone number and email address of a participant&rsquo;s doctor
            on their page, tick that WCF has the signed permission, and email or log a call to that doctor. Salesforce keeps each email and call
            with what was written and who made it. The activity log records whose page and the step, never the doctor or the words. AI agents get
            none of it, and you can&rsquo;t see this on your own record.
          </li>
        </ul>
        <h2>Planning classes, class notes and time on forms</h2>
        <ul>
          <li>
            The Next class page shows who has a place in a Resiliency class, who is waiting, the dates they can start and the sessions
            someone missed. It shows only to staff with the Class planning role. The Class dashboard shows staff who run classes the people in a
            class: who came, what they asked and wrote in the workbook, and class notes. Salesforce keeps who made each change, and the
            reason when someone goes ahead of a person who has waited longer.
          </li>
          <li>
            Those staff can add a note about how someone took part in a class. Notes are saved in Salesforce with who wrote them and
            when. A removed note leaves the app, and Salesforce keeps it, marked as removed. The person can&rsquo;t see it in the app but can
            ask WCF what it holds about them, so leave out health and family details. You can&rsquo;t see or write notes about yourself.
          </li>
          <li>
            The Time on forms page shows how long people usually take on each part of a check-in or service dog application, and who went
            through one in less than a third of the usual time. It never shows an answer, and works nothing out for fewer than 5
            people. The app doesn&rsquo;t time staff. AI agents get none of these pages.
          </li>
        </ul>
        <h2>The Calendar page and WCF&rsquo;s Google calendar</h2>
        <ul>
          <li>
            Members can ask for a time to talk with WCF, with the parts of the week that suit them. Staff see what was asked of their own team
            and set the day and time: who, when, by phone or on
            Zoom, and what the person wrote. One kind of call can be for several teams, and then each of them sees it. Leadership sees all of them. Once a time is set, the member sees the first name of whoever takes the call, never a last name. Salesforce keeps whether each one happened. You can&rsquo;t see your own
            booking as a member there, and AI agents get none of it.
          </li>
          <li>
            <strong>Your hours, time away and meetings</strong>: what you fill in under My hours and Meetings is kept in WCF&rsquo;s Salesforce, under a code
            that doesn&rsquo;t say who you are, and the app puts your name to it. Everyone in the Team Room sees when you work, when you take calls
            with members, your own Zoom link if you add one, and when you&rsquo;re away with the note you add. Only the people asked to a meeting see what it is and who is asked; everyone else sees
            that you&rsquo;re busy then. A meeting for everyone shows to all staff. A Salesforce administrator could read any of it in Salesforce. Members
            never see your hours: only which parts of the week WCF usually has someone for a call, without a name. These pages are for planning, and the
            app doesn&rsquo;t compare your hours with the time you log.
          </li>
          <li>
            The app keeps one calendar in Google, made by the app and owned by the WCF account an admin connected. The app can&rsquo;t open anyone&rsquo;s
            own calendar. Calls that are set, class nights, training sessions, closed times and WCF&rsquo;s events go onto it with the time and a plain title: no
            names, notes or links. A meeting for everyone goes onto it with its name, time and place. Your hours, your time away and other meetings never do. Everyone WCF shares that calendar with can see it, also on their phones.
          </li>
          <li>
            What you add there, from the app or from Google, is kept by Google and shown to all staff on the Calendar page, so leave out the
            names of people WCF serves and anything private about them. The app keeps the connecting account&rsquo;s email address and
            its Google access key, encrypted, until an admin disconnects it.
          </li>
        </ul>
        <h2>Event sign-ups and notes about volunteers</h2>
        <ul>
          <li>
            The Event sign-ups pages show who signed up for which WCF events, who came, their hours, and when they agreed to
            WCF&rsquo;s volunteer policies. They show only to staff with the Event check-in and volunteers role.
          </li>
          <li>
            Those staff can add a note about how someone did at an event, and which kinds of event to ask them to first. Notes are
            saved in Salesforce with who wrote them and when. A removed note leaves the app, and Salesforce keeps it, marked as
            removed. The person can&rsquo;t see it in the app but can ask WCF what it holds about them, so keep to how the event
            went, with no health, program or family details. You can&rsquo;t see or write notes about yourself, and AI agents get none of it.
          </li>
          <li>
            The Large events and event pages keep their plans in Salesforce: who does what and who to call, tables and seats, a few words
            about each guest, costs with their receipts, and pictures. Staff with that role see all of it, with guests&rsquo; profile
            photos. Other guests see someone&rsquo;s card, their photo with it, only after that person says yes, so tick that box only when
            they told you. What came in shows only to staff with the Development or Spending role, as totals. AI agents get none of it.
          </li>
        </ul>
        <h2>Donors, the shop and the newsletter</h2>
        <ul>
          <li>The Development pages show gifts, donors and grants from Salesforce, only to staff given the WCF Development permission set.</li>
          <li>
            Those staff can also open a donor&rsquo;s giving history with their mailing address, say whether a payment was a gift, and
            work through the list of thank-yous. That is all saved in Salesforce, with who did it. Only super admins change when a
            thank-you is made by itself. AI agents get none of it.
          </li>
          <li>
            The Development pages also show totals from WCF&rsquo;s website shop: order number, date, status, items, total and the
            state it ships to, with no buyer&rsquo;s name.
          </li>
          <li>
            The Finances page shows the money WCF received by month and where it came from (gifts, grants, events, the shop and
            application fees), as totals, to staff with the Development or Spending role. It never shows who paid.
          </li>
          <li>
            The Store orders page shows staff given the WCF Store Orders permission set what they need to print and ship an
            order: its number, date and status, the items and any words to print on them, the name, city and state it ships to,
            the customer&rsquo;s note and the tracking number. Staff can mark an order&rsquo;s ornaments printed, which is saved on the order in the shop.
          </li>
          <li>
            The Shop products page lets staff with the Shop products role change what WCF sells, on the website and in the members&rsquo; shop. It
            shows products only, never who bought them. Changes and pictures are saved on the website, where shoppers can see them.
          </li>
          <li>
            A buyer&rsquo;s email address, phone number, street address and payment details never come into the app, and the app
            keeps no copy of an order.
          </li>
          <li>
            The Donor pages page shows staff given the WCF Donor Pages permission set the money figures and sponsorships donors
            read: totals only, never who gave or how many did. Who approved each set of figures, and who published it, is kept
            with the figures in Salesforce. Donors don&rsquo;t see that. Photos and videos staff add to a sponsorship are shown to
            donors. Their hidden details, such as where they were taken, are removed before they are sent.
          </li>
          <li>
            The Photos for sponsors page works in your browser only. The photos, the sponsor&rsquo;s name and the caption aren&rsquo;t
            saved or sent by the app: you share them yourself.
          </li>
          <li>Newsletter numbers come from Mailchimp, through WCF&rsquo;s Salesforce, as counts only. No one&rsquo;s email address comes into the app.</li>
          <li>
            The donor map shades states and counties by how many donors or orders are there. ZIP codes are used only on the app&rsquo;s
            server to find the county, and are never shown or kept. A county with fewer than 5 shows only as &ldquo;fewer than 5&rdquo;.
          </li>
          <li>
            The volunteer skills map shows staff who work with volunteers how many are in each part of Florida, each state and each
            county, and what they can help with. Their list of volunteers shows the same beside each name. The county comes only from
            the ZIP code WCF has for a volunteer. Without one, the part of Florida or the state is a guess from their phone
            number&rsquo;s area code. The ZIP code and the area code are used only on the app&rsquo;s server and are never shown there
            or kept.
          </li>
          <li>Contacts that came in with the October 2026 contact import are never used for outreach, and are left off the lapsed-donor list.</li>
        </ul>
        <h2>AI agents</h2>
        <p>
          Staff whom WCF permits in Salesforce may connect their own AI agent (such as an AI assistant) to this app. They
          approve each connection here, and WCF doesn't limit it to one company. The agent works as that staff member and
          sees only what they can see, but never assessment scores, high-risk or check-in follow-ups, safety roles, the
          Systems page, member accounts, or members&rsquo; community posts or private messages. It can record outreach, assign work or set follow-up dates only if the staff
          member allows that when connecting it. What an agent reads leaves WCF and goes to the company that runs the
          agent, under that company's terms.
        </p>
        <h2>What this app does not do</h2>
        <ul>
          <li>No advertising, no analytics or tracking tools, and no selling or sharing of data for marketing.</li>
          <li>No cookies other than the sign-in cookies described in the <a href="/cookies">cookie notice</a>.</li>
        </ul>
        <h2>Services this app uses</h2>
        <ul>
          <li><strong>Salesforce</strong>: WCF's system of record and the sign-in provider.</li>
          <li><strong>Cloudflare</strong>: hosts the app and its store of sessions, member sign-in records and the activity log, and stores dog handlers' training photos and videos, the videos on sponsorships and on community posts from WCF, leaderboard proof until someone decides on it, and the videos members choose to show with a result.</li>
          <li><strong>WooCommerce</strong> (WCF&rsquo;s website shop): shop totals on the Development page, orders and where each one stands on the Store orders page, and products on the Shop products page.</li>
          <li><strong>ShipStation</strong>: WCF&rsquo;s shipping account, for the labels on the Store orders page. The buyer&rsquo;s address is on the label and isn&rsquo;t kept in the app.</li>
          <li><strong>Mailchimp</strong> (WCF&rsquo;s newsletter): sign-up counts, read through Salesforce.</li>
          <li><strong>Google Calendar</strong>: WCF&rsquo;s own calendar for staff, once an admin connects it (see &ldquo;The Calendar page&rdquo;).</li>
          <li>
            <strong>USPS</strong>: when you press "Check address with USPS" on a binder ready to mail, the street, apartment,
            city, state and ZIP code (never a name) go to the US Postal Service's address service, which answers whether it
            can deliver there. Nothing USPS says is saved.
          </li>
          <li>
            <strong>WCF&rsquo;s website</strong> (warriorschoice.org, run on WordPress): on the Website events page the app saves
            the events and pictures you post there, where anyone can see them, and your browser loads the website&rsquo;s pictures.
          </li>
          <li>
            <strong>Adobe Fonts</strong>: serves WCF's brand typeface. Your browser asks Adobe for the
            font files, so Adobe receives your IP address and the page address for font licensing.
            No Adobe cookies are set.
          </li>
        </ul>
        <h2>Notes you write</h2>
        <p>
          Notes you save go onto the person's Salesforce record and can be read by other staff who
          have access to it. Write only what is needed to follow up.
        </p>
        <h2>Your time log</h2>
        <p>
          Time you log on My time (the day, how long, the activity and program, a short note, and the person it was for when
          you log it after outreach) is saved in Salesforce under the login you use, and the app keeps which entries are yours. You see only your own time and can change it
          for 14 days. WCF&rsquo;s super admins see everyone&rsquo;s time and what it costs, worked out from an hourly cost they
          keep for each person. Other staff can&rsquo;t see hourly costs. The app counts only the time you log: it doesn&rsquo;t
          work out your hours from when you sign in.
        </p>
        <h2>Questions or requests</h2>
        <p>
          Ask about this notice, or ask to see or correct what the app holds about you, at <Mail />.
        </p>
      </>
    ),
  },
  terms: {
    title: "Terms of use",
    body: (
      <>
        <p>
          This app is for {ORG} staff and volunteers whom WCF has authorized. By signing in you
          agree to these terms.
        </p>
        <h2>Use</h2>
        <ul>
          <li>Use the app only for WCF work, and only with the Salesforce login WCF gave you and your own profile. Several people may share a login only when a WCF super admin has given each of them a profile under it. Never tell anyone your PIN, use someone else&rsquo;s profile or let someone else use yours. Choose Switch person before you hand over a computer.</li>
          <li>Treat everything you see as confidential. Veterans' and first responders' information, including health and program details, stays inside WCF.</li>
          <li>Do not copy, export, photograph or forward records outside WCF's systems unless WCF has approved it.</li>
          <li>Sign out on shared devices. The app signs you out after 30 minutes without activity.</li>
          <li>Report a lost device, a suspected leak, or anything that looks wrong to a WCF Salesforce admin or <Mail /> straight away.</li>
          <li>
            Connect an AI agent only if WCF has given you that permission in Salesforce, and only one you trust with
            participants' information. You answer for what it does as you: check what it changes, and disconnect it
            when you're done.
          </li>
        </ul>
        <h2>Records and accuracy</h2>
        <p>
          Salesforce is the official record. This app reads from it and writes to it. If the two
          ever disagree, Salesforce is correct, and you should tell an admin.
        </p>
        <h2>Monitoring</h2>
        <p>
          WCF keeps an activity log of sign-ins, saved updates and what AI agents do as you (see the <a href="/privacy">privacy notice</a>).
          Salesforce keeps its own history of changes.
        </p>
        <h2>Access</h2>
        <p>
          WCF can change or remove anyone's access at any time, for example when a role changes or
          someone leaves. The app is provided as is and may change while it is being built.
        </p>
        <h2>Contact</h2>
        <p><Mail /></p>
      </>
    ),
  },
  cookies: {
    title: "Cookie notice",
    body: (
      <>
        <p>This app sets cookies only when you sign in, ask for an emailed code, use a passkey or connect an AI agent. Staff get the first and last ones below. Members can get the other four.</p>
        <table className="legal-table">
          <thead>
            <tr><th scope="col">Cookie</th><th scope="col">Purpose</th><th scope="col">How long</th></tr>
          </thead>
          <tbody>
            <tr>
              <td data-label="Cookie"><code>__Host-wcf_session</code></td>
              <td data-label="Purpose">Keeps staff signed in.</td>
              <td data-label="How long">Until you sign out, 30 minutes without activity, or 12 hours, whichever comes first</td>
            </tr>
            <tr>
              <td data-label="Cookie"><code>__Host-wcf_member</code></td>
              <td data-label="Purpose">Keeps members signed in.</td>
              <td data-label="How long">Until you sign out, 30 minutes without activity, or 12 hours, whichever comes first</td>
            </tr>
            <tr>
              <td data-label="Cookie"><code>__Host-wcf_device</code></td>
              <td data-label="Purpose">Remembers that a member already typed an emailed code on this device, so the next sign-in needs only the password. Not set when you say the device is shared.</td>
              <td data-label="How long">90 days after your last sign-in here, or until you sign out on every device or reset your password</td>
            </tr>
            <tr>
              <td data-label="Cookie"><code>__Host-wcf_code</code></td>
              <td data-label="Purpose">Links this browser to the code we just emailed, so the code works nowhere else.</td>
              <td data-label="How long">15 minutes, or until the code is used</td>
            </tr>
            <tr>
              <td data-label="Cookie"><code>__Host-wcf_passkey</code></td>
              <td data-label="Purpose">Links this browser to a passkey request (signing in with a passkey, or adding one), so the answer works only here and only once.</td>
              <td data-label="How long">5 minutes, or until the passkey answers</td>
            </tr>
            <tr>
              <td data-label="Cookie"><code>__Host-wcf_agent</code></td>
              <td data-label="Purpose">Links this browser to an AI agent's request to connect, so the request can be allowed only here.</td>
              <td data-label="How long">10 minutes, or until the agent is allowed or turned away</td>
            </tr>
          </tbody>
        </table>
        <p>
          Each cookie holds only a random code. Scripts can't read it, and it isn't sent to other
          websites. All of them are strictly necessary for signing in safely, so the app does not ask
          for cookie consent. The app sets no analytics, advertising or third-party cookies. If that ever
          changes, the app will ask for your consent before setting them, and this notice will be
          updated first.
        </p>
        <p>
          Salesforce sets its own cookies on its sign-in page, which only staff use, and Stripe sets its own on
          its payment page. Those are covered by Salesforce's and Stripe's notices.
        </p>
        <h2>Other things kept in your browser</h2>
        <ul>
          <li>
            <strong>Text size.</strong> If a member picks a larger text size, the browser remembers it on that device so every page
            uses it. It is never sent to WCF. Choosing &ldquo;Standard&rdquo; clears it.
          </li>
          <li>
            <strong>Reading help.</strong> If a member leaves &ldquo;Reading help&rdquo; open, the browser remembers that on that device
            so it stays open on every page. It is never sent to WCF. Hiding it clears it.
          </li>
          <li>
            <strong>Hidden menu.</strong> If you hide the menu beside the page, the browser remembers that on that device
            so it stays hidden on every page. It is never sent to WCF. Showing the menu again clears it.
          </li>
          <li>
            <strong>Your menu.</strong> If you open a group in the menu, pin a page or move things around, the browser remembers that
            on that device. When a member finishes the Resiliency Program, the app folds that group once and the browser remembers that it did.
            It is never sent to WCF. &ldquo;Back to WCF&rsquo;s order&rdquo; clears the pins and the order, and clearing this site&rsquo;s data in the browser clears all of it.
          </li>
          <li>
            <strong>Exercise videos.</strong> The Fitness page can play videos from YouTube. Nothing loads from YouTube until a member presses play. The
            video then plays in YouTube&rsquo;s privacy-enhanced player, and YouTube may keep items of its own in the browser from then on.
          </li>
          <li>
            <strong>Training slides.</strong> If you train as a dog handler, the browser remembers how many slides of a module you have
            seen on that device, so the module goes on where you stopped and its quiz opens after the last slide. It is never sent to WCF,
            and it is cleared when you send that quiz.
          </li>
          <li>
            <strong>Workbook words not saved yet.</strong> What a member types in a workbook box is kept in that tab until they save it, so a page that
            reloads doesn&rsquo;t lose it. It is never sent to WCF before it is saved. Saving it, signing out or closing the tab clears it.
          </li>
          <li>
            <strong>The bot check.</strong> When WCF switches on its bot check, the create-account and new-password pages show
            Cloudflare Turnstile in a small frame from Cloudflare. That frame may keep its own strictly necessary item for the check.
            It isn&rsquo;t used for advertising. See the members&rsquo; <a href="/member/privacy">privacy notice</a>.
          </li>
        </ul>
      </>
    ),
  },
  accessibility: {
    title: "Accessibility",
    body: (
      <>
        <p>
          WCF wants every member and everyone on its team to be able to use this app. We aim to meet the Web Content
          Accessibility Guidelines (WCAG) 2.2 at level AA.
        </p>
        <h2>What we do</h2>
        <ul>
          <li>Every page works with a keyboard alone, with a visible focus outline and a "Skip to content" link.</li>
          <li>Buttons and form fields have clear text labels, and images have text alternatives.</li>
          <li>Text meets AA contrast in light and dark mode. Status is never shown by color alone.</li>
          <li>Pages work at 200% zoom and on phone screens.</li>
          <li>Every member page has a &ldquo;Reading help&rdquo; button at the top. It opens a text size choice (Standard, Large, Largest) and, when the phone or computer has its own voice, a &ldquo;Read this page aloud&rdquo; button that marks each part as it reads.</li>
          <li>Each release is checked with automated accessibility tests in light and dark mode. Keyboard use was last checked on December 20, 2026.</li>
        </ul>
        <h2>Known gaps</h2>
        <p>
          The app is new and still being built, and it has not had a full manual review with
          screen readers yet. The bot check on the create-account and new-password pages comes from Cloudflare; if it
          stops you, email us and we&rsquo;ll set up your account another way. Some steps, such as staff opening a full application, happen in Salesforce,
          which has its own accessibility support.
        </p>
        <h2>Tell us about a problem</h2>
        <p>
          If something is hard to use, email <Mail /> with the page and what happened. We will reply
          and help you get the information another way while we fix it.
        </p>
      </>
    ),
  },
  "member-privacy": {
    title: "Privacy notice for members",
    body: (
      <>
        <p>
          This notice covers your WCF account on this website. {ORG} runs it for people in its
          programs, volunteers, donors and anyone who comes to its events. It does not cover
          warriorschoice.org or WCF's forms, which have their own notices. Parts about a class, a course or
          a dog only matter to you if you're in that program.
        </p>
        <h2>The short version</h2>
        <ul>
          <li>You see your own information. Other members see only your first name, last initial and photo: the people in your class (with your team), and, once you finish the course, other alumni (everyone who has finished it). If you choose to be open to contact, or say yes to a post WCF wrote about you, everyone in a class sees that too. If you send a result to the leaderboard and WCF approves it, everyone with a WCF account sees it with your name and photo, and can watch the video if you chose to show it. If WCF gives you a battle buddy in your class, your buddy sees your phone number only if you choose to show it. If you aren&rsquo;t in a program, no other member sees anything about you except that, and the people at your table at a WCF event if you choose to share your card with them. If you&rsquo;re on WCF&rsquo;s board, the rest of the board sees more: see &ldquo;If you&rsquo;re on WCF&rsquo;s board&rdquo; below.</li>
          <li>If you create an account without an invitation, WCF adds you to its Salesforce with your name and email address, or matches you to the record it already has.</li>
          <li>Your program records stay in WCF's Salesforce, including the answers you send here. This website shows you your steps, your class and your certificate, and does not keep a copy. A mailing address you give for your binder is saved straight to Salesforce.</li>
          <li>When you ask WCF to call you, rate a session, say Zoom works, sign up for a WCF event, offer to volunteer or log volunteer hours, that goes to WCF's Salesforce. So does a note you add when you ask for a call, and a phone number you add or change here. Session ratings don't carry your name.</li>
          <li>If you ask for a time to talk with WCF, the times that suit you and what you write go to WCF&rsquo;s Salesforce, and the staff who take that kind of call see them with your name. Once WCF sets a time, you see the first name of the person you&rsquo;ll talk with.</li>
          <li>Your Resiliency check-in results are summarized and sent, with your name, to appropriate WCF personnel. You get a letter about them by email.</li>
          <li>When you send feedback here, it is saved with your record in WCF&rsquo;s Salesforce, and WCF&rsquo;s admins read it with your name.</li>
          <li>WCF staff can write to you here. Their messages are kept with your record in WCF&rsquo;s Salesforce, and no other member sees them.</li>
          <li>In the Resiliency Program, WCF keeps your primary care doctor&rsquo;s name and contact details with your record in Salesforce once you give them to us. WCF staff who work with the program can see them and, with your signed permission, email or call your doctor.</li>
          <li>If you post in the community, the people in that space see what you wrote beside your first name, last initial and photo, and WCF staff who look after the community can read it with your full name. If you post without your name, other members don&rsquo;t see who wrote it, but WCF staff can, to keep people safe.</li>
          <li>If you&rsquo;re in a class or finished the course and turn on private messages, only you and the person you write to see them in the app, unless one of you reports a message to WCF.</li>
          <li>If you log workouts or build your own, only you see them in the app. If you put a workout you built on a post or a message, the people who see that see its exercises. Your reps and weight stay yours even then. If you choose to share, the WCF staff chosen for it see how many days and minutes you work out each week. Sharing starts off.</li>
          <li>You can send a result to the leaderboard. WCF staff look at your proof first. Once they approve it, everyone with a WCF account can see it, volunteers and donors included. If you choose to, your video shows with it. You can stop showing the video, or take the result off, any time.</li>
          <li>If you save your blood work, the results you save go into WCF&rsquo;s Salesforce with your record. WCF staff with the Blood work role can see all of them. The paper itself is read on your own device and never sent.</li>
          <li>If you care for a WCF dog, what you send about your dog is kept for WCF: receipts, dog records, heats, lab results and DNA reports, your feeding tracker, your training log and your one-on-one training sessions in Salesforce, training photos and videos in this website's storage.</li>
          <li>In a Resiliency class, WCF can pair you with one or two classmates as battle buddies, to talk once a week. When one of you presses &ldquo;We talked this week&rdquo;, that week is kept in WCF&rsquo;s Salesforce, and staff see that your pair talked. We don&rsquo;t ask what you said.</li>
          <li>If you help at a WCF event, staff can scan your volunteer pass to check you in. That records in WCF's Salesforce that you came and your volunteer hours. The pass is a code made by this website: it shows no name, email address or ID.</li>
          <li>We never store your password in a form anyone can read, including us.</li>
          <li>No ads and no advertising or analytics trackers, and we never sell your information. We do record how long you spend on a check-in or an application (see &ldquo;What you send WCF from here&rdquo;).</li>
        </ul>
        <h2>What your account keeps</h2>
        <ul>
          <li><strong>Your password</strong>, scrambled one way. It can be checked but not turned back into the password.</li>
          <li><strong>Your email address</strong>, also scrambled one way, so we can match it when you sign in. While an emailed code is running (15 minutes), the address is kept encrypted so the code can be sent again.</li>
          <li><strong>The ID of your record in Salesforce</strong>, so your account opens your record and no one else's.</li>
          <li><strong>Dates</strong>: when you created the account, last signed in and last changed your password, and which version of this notice you accepted.</li>
          <li><strong>Devices you signed in on</strong>, as random codes, for 90 days after you last used them, each with a rough name such as &ldquo;Safari on iPhone&rdquo; so you can tell them apart on your Account page. We don&rsquo;t keep the device&rsquo;s full details, its internet address or where it was.</li>
          <li><strong>Passkeys, if you add one</strong>: the public half of the key, when it was added and last used, and the rough name of the device it was added on. The private half, and your face or fingerprint, never leave your device. The passkey knows your account by a random code, not your name, email address or record ID. A new password, or signing out on every device, removes them all.</li>
          <li><strong>An activity log</strong>: when your account was created, signed in to, signed out of or had its password changed, when you sent or deleted an application, when you asked for a call, booked, moved or cancelled a time to talk with WCF (not what about, or when), picked class dates or answered for a place in a class (not the dates), rated a session (not the rating), said you talked with your battle buddy or showed them your number (not who, or the number), saved a mailing address (not the address), added or changed your photo or your dog&rsquo;s (not the photo), changed, put up or took down your dog&rsquo;s emergency page, saved your dog&rsquo;s insurance or downloaded your dog&rsquo;s training record (never what any of them says), said Zoom works, signed up for or cancelled an event (not which one), did something on the board&rsquo;s pages, such as answered a vote or signed (not what about, or how), said how you heard about WCF or your state (not the answer), saved your card for an event table (not the words), offered to volunteer (not your skills), sent or took back volunteer hours (not the hours or what you did), recorded outreach, changed it or finished a task as an outreach volunteer (not what you wrote, or who you reached), added, removed or signed in with a passkey or signed out one of your devices, when you saved or handed in a check-in and which one (never your answers), when you logged or took back a training session (not what you logged, or where) or set how a command is going (not which one, or the number), when you downloaded your training history (not what it says), when you asked for a one-on-one training session, asked for another time or called one off (not what about, or when), when you logged or took back a workout or your sets, saved or deleted a workout you built, added a WCF workout or program to yours, changed its days or took it off (not which one, or the days), started a lifting program over, joined or left a challenge, turned sharing your workout log on or off, or saved or took off a blood test (never what you did, for how long, how much you lifted, which challenge or program, or anything on the blood test), when you sent a result to the leaderboard, took one off or stopped showing its video (not which event, or the result), when you posted, replied, reported a post or took one back in the community (never the words), joined or left a group (not which one), turned private messages or the community email on or off, sent, reported or took back a private message, or blocked or unblocked someone (never the words, or who), and when we sent you a reminder or told you something is new (not what it was about) or you stopped the reminders to set up your account, with your record's ID. Never your name, email address or answers. Entries are deleted after 12 months.</li>
          <li><strong>Counts of recent tries</strong>, so someone guessing passwords is slowed down, and so a stuck button can't send the same request over and over. These use your email address, internet address or account, scrambled one way, and are deleted within two days.</li>
        </ul>
        <h2>If you create an account without an invitation</h2>
        <ul>
          <li><strong>A code first</strong>: we email a code to the address you type, to check it&rsquo;s yours. If you don&rsquo;t finish, the address is deleted within two days and nothing goes to Salesforce.</li>
          <li><strong>Your record</strong>: once the code is right, your name, email address and photo go to WCF&rsquo;s Salesforce. If WCF already has a record with that address and name, your account opens that record. If not, WCF makes a new one.</li>
          <li><strong>Sometimes a person checks first</strong>, for example when more than one person shares an email address. Until they have, this website keeps the name you typed, encrypted, so WCF staff can tell who it was. Your photo isn&rsquo;t kept. WCF then emails you a code to finish.</li>
        </ul>
        <h2>If you apply for a service dog here</h2>
        <ul>
          <li><strong>Your answers and files</strong> are saved in WCF's Salesforce as you go, so you can stop and come back. An application you haven't sent stays there until you send it, delete it with "Delete my answers", or ask us to delete it. When you send it, it becomes part of your program record.</li>
          <li><strong>The "Your Health and Disability" part is your choice.</strong> You can leave any of it blank and still send your application. Those answers are kept apart from the rest of your application, for WCF's service dog staff and the admins who run Salesforce. They are left out of WCF's emails and summary reports.</li>
          <li><strong>Some other questions touch on health too</strong>, such as the conditions a dog would help with, your VA disability rating, and the medical forms you add. Those are part of the application itself, and WCF staff who work with applications can see them.</li>
          <li><strong>Files</strong>: cover any Social Security number before you add a file, such as on a DD-214. We don't need it.</li>
          <li><strong>Your signature</strong>: we keep the name you type, the date and time, and the internet address you signed from.</li>
          <li><strong>The fee</strong>: you pay on Stripe's own page, so we never see your full card number. We tell Stripe what the fee is and a code for your application, not your name or your answers. Stripe tells us that you paid, how much, a payment number, and the email address you typed there.</li>
        </ul>
        <h2>Who at WCF can see what</h2>
        <p>
          WCF staff who have access to your record in Salesforce can also see whether you have an
          account and when you last signed in. They can't see your password. Your pages here show
          your steps, and your class: its dates and meeting time, your own Zoom link, your team, your
          own attendance and when your check-ins are due. The Check-in page shows the results letter you
          were sent after each check-in, with the scores in it, and may show the areas where you have made
          progress since you started. After the course your pages show your certificate. They don't show
          staff notes.
        </p>
        <h2>Your class attendance</h2>
        <p>
          Zoom tells WCF when you join and leave each class session, and WCF keeps that with your place
          in your class in Salesforce, where staff who run your class see it. My class shows you your
          own: the sessions you were at, joined part of or missed, and where a make-up stands,
          including how much of the recording you have watched. If nothing was recorded for a session,
          it says so and doesn&rsquo;t count it as missed. Your pages never show anyone else&rsquo;s
          attendance, other members never see yours, and this website keeps no copy of it.
        </p>
        <h2>Your certificate and binder address</h2>
        <p>
          Once WCF issues your Certificate of Recognition, you can see it and download it here. If WCF
          is mailing you a printed binder, you can confirm or correct your mailing address here. The
          address is saved to your record in WCF's Salesforce, not on this website, and becomes the
          mailing address WCF has for you. Staff who mail the binders see it there.
        </p>
        <h2>What you send WCF from here</h2>
        <ul>
          <li>
            <strong>&ldquo;Ask WCF to call me&rdquo;</strong> adds a call request to your record in Salesforce: what it&rsquo;s about and
            the best time to call, from the choices on the page, and a note about why you&rsquo;d like a call if you write one. WCF staff who work with your program see it and call you back during
            business hours. They read a note before they call, not right away. This is not crisis care.
          </li>
          <li>
            <strong>&ldquo;Book a time&rdquo;</strong> saves which times of the week suit you, what kind of call it is and what you write about it to your record in
            Salesforce. The WCF staff who take that kind of call see it with your name and phone number, set the day and time, and note whether it happened. They
            read what you wrote before the call, not right away. If the words match a phrase WCF looks for, the page shows you the crisis lines, and
            nothing is kept about that. Once a time is set, it also goes on WCF&rsquo;s own Google calendar for staff, as the kind of call only: never your name, your number or
            what you wrote. &ldquo;Add to my calendar&rdquo; downloads a file that says &ldquo;Call with WCF&rdquo; and the time. This is not crisis care.
          </li>
          <li>
            <strong>Your phone number.</strong> You can add or change it on your Account page, or when you ask for a call or book one. It is saved to your record
            in Salesforce, not on this website, and WCF staff who can open your record see it. If you change it, WCF may keep the old one on your record as another number, and a yes to text
            messages on the old number ends. The page shows only the last 4 digits of the number WCF has for you, so you can check it.
          </li>
          <li>
            <strong>Feedback</strong> (a bug report, feedback or a suggestion) is saved with your record in Salesforce: what you wrote, the page you say
            it&rsquo;s about, the day and, for a bug report, a rough name for what you were using, such as &ldquo;Safari on iPhone&rdquo;. WCF&rsquo;s
            admins read it with your name. You can see what you sent and whether someone is working on it. Please leave out health details,
            passwords and card numbers. If the words match a phrase WCF looks for, the page shows you the crisis lines, and nothing is kept about that.
          </li>
          <li>
            <strong>Your class dates</strong>: the days you say you can start a class, and your answer when we hold a place for you, are
            saved to your record in Salesforce. WCF staff who plan classes see them. If you miss more sessions than the class
            allows, your place may move to the next class; My class tells you the number while that rule is on, and we email you if it happens.
          </li>
          <li>
            <strong>Time on check-ins and applications</strong>: while you fill in a check-in or a service dog application here, we count how many
            seconds each part is open and in use, and save that to your record in Salesforce. WCF staff who work with your
            program use it to see whether a form is too long, and whether someone may have gone through one too fast for the answers to be a true picture. It never
            includes what you typed or picked, and nothing is decided by it alone.
          </li>
          <li>
            <strong>Session ratings</strong> are kept in Salesforce with the week, your rating, your class and a scrambled code made from
            your account, so tapping again changes the same rating. Your name and record ID are not kept with it, and the code can&rsquo;t
            be traced back to you without this website&rsquo;s secret key. Staff see each week&rsquo;s average and how many people
            rated it, never who gave which rating.
          </li>
          <li>
            <strong>&ldquo;Add dates to my calendar&rdquo;</strong> downloads a file to your device with your remaining class dates and
            times. It doesn&rsquo;t name the program or include your Zoom link. <strong>&ldquo;Add to my calendar&rdquo;</strong> on a WCF
            event does the same with that event&rsquo;s name, time and place. Once you add a file, your calendar app&rsquo;s own privacy
            terms apply to it.
          </li>
          <li>
            <strong>Check-ins</strong> (your starting check-in and each one after) go to your record in Salesforce, the same place the
            check-in forms on WCF&rsquo;s website send them. While you&rsquo;re part way through, your answers so far are kept there too,
            so you can stop and come back; once you hand it in they become your check-in result and that saved copy is cleared. Your
            starting check-in also records your choices about the disclosure and research use, whether you are a veteran or first
            responder and your branch or service, and a phone number if WCF doesn&rsquo;t have one. WCF staff who work with the Resiliency
            program see your answers and results and may reach out to you about them. While you have a place in a class,
            the WCF staff who run the class or the Resiliency program can see your phone number and email address, the scores from each of your check-ins, your answers on the
            starting check-in, and whether WCF is following up with you because of a check-in. This app keeps none of your answers itself.
          </li>
          <li>
            <strong>Your check-in results</strong> are summarized and sent, with your name, to appropriate WCF personnel, so someone can
            reach out if you may need support. You also get a letter about your results by email, and you can read it again on your Check-in page. It isn&rsquo;t a diagnosis. If anything in it raises
            questions, email <Mail />.
          </li>
          <li>
            <strong>Weekly checks</strong>: your answers and how many you got right are saved to your record in Salesforce, with
            the questions as you were asked them. WCF staff who run the weekly checks can see them. If your class asks for every weekly check, your certificate waits
            until they are all done.
          </li>
          <li>
            <strong>Notes from your class</strong>: WCF staff who run your class can add notes to your record about how you took part. They are
            kept in Salesforce, and only staff with that role see them in this app. To ask what WCF holds about you, email <Mail />.
          </li>
          <li>
            <strong>&ldquo;Test your Zoom&rdquo;</strong>: when you tap &ldquo;It worked&rdquo;, the date is saved with your place in your
            class in Salesforce, so WCF staff who run your class can see you&rsquo;re ready. The test meeting itself is on Zoom&rsquo;s
            website, under Zoom&rsquo;s privacy notice. WCF doesn&rsquo;t see or hear it.
          </li>
          <li>
            <strong>WCF events</strong>: you can sign up here to help at upcoming WCF events, or to come to one. Signing
            up adds you to that event&rsquo;s list in Salesforce, the same list the event sign-up form on WCF&rsquo;s website uses, and
            WCF staff who run events see it and may contact you about it. Cancelling here marks your sign-up cancelled. Other members
            don&rsquo;t see who signed up. An event&rsquo;s picture comes from warriorschoice.org, so that website receives your internet
            address when the page shows one. Some events have a ticket page on another website, under its own privacy notice.
            After you sign up we may ask how you heard about WCF and what state you live in. You can skip both. Your answers are
            saved with that sign-up, and WCF counts them to see how people find us.
          </li>
          <li>
            <strong>Your table at an event</strong>: for some events WCF gives each guest a table, and you can see yours here. You can write
            a few words about yourself. They are saved in Salesforce, and WCF staff who run events can read them, see your profile
            photo and mark that you arrived. The other people at your table see your card only if you say yes:
            your words, first name, last initial and profile photo together. If you tell WCF staff yes instead, they record it for you.
            You can change your answer here at any time. WCF may also keep pictures from its events in its own records.
          </li>
          <li>
            <strong>Offering to volunteer</strong>: the skills you pick are
            saved to your record in Salesforce as your volunteer skills, the same as on the volunteer form on WCF&rsquo;s website, and
            your record is marked as interested in volunteering. If WCF has no address for you, you can add your ZIP code, and it is
            saved there too. WCF staff who work with volunteers see this and roughly where you are, and may contact you about events
            near you. With a ZIP code they see your county. Without one they see a part of Florida, or a state, guessed from your
            phone number&rsquo;s area code. To stop, email <Mail />.
          </li>
          <li>
            <strong>Your agreement to WCF&rsquo;s volunteer policies</strong>: the first time you offer to volunteer or sign up to help at
            an event, you check a box to agree to the policies, which include a confidentiality policy and a liability waiver. The
            date, the version of the policies and the words beside the box are saved to your record in Salesforce. If the
            policies change, you&rsquo;ll be asked again.
          </li>
          <li>
            <strong>Notes from events</strong>: WCF staff who run events can add notes to your record about how your volunteering went and
            which kinds of event may suit you, so they know who to ask next time. Only staff with that role see them. To ask what
            WCF holds about you, email <Mail />.
          </li>
          <li>
            <strong>Your volunteer hours</strong>: the Volunteer page shows the hours WCF has recorded for you in Salesforce, and you can send
            WCF hours for work outside an event: the day, how long, the kind of work, where, and what you did. WCF staff who look
            after volunteers approve them, change them or leave them out. Only you and WCF staff see them. Your certificate of service hours is
            made when you download it, and goes to nobody else unless you or WCF, for you, pass it on.
          </li>
          <li>
            <strong>Outreach for WCF</strong>: if WCF asks you to do outreach, you get an Outreach page. What you write there (who you
            reached, when, how it went, your notes, and your tasks) is saved in WCF&rsquo;s Salesforce with your name, and WCF staff who look after volunteers read it.
            What you take off leaves the app, and Salesforce keeps it, marked as removed. If WCF hands you an inquiry, use that person&rsquo;s details only to answer them.
          </li>
          <li>
            <strong>If you write to WCF about volunteering or a partnership</strong>, or with a question, WCF staff may ask a volunteer who does outreach for WCF
            to answer you. That volunteer sees your name, phone number, email address and message until it&rsquo;s answered. If WCF knows you&rsquo;re in a program, only staff answer you.
          </li>
          <li>
            <strong>Your own link for volunteer hours</strong>: WCF can send you a link that opens your hours and certificate without an
            account. It shows your first name, those hours and nothing else about you, and works for 90 days. Anyone who has the
            link can see and send hours as you, so keep it to yourself.
          </li>
          <li>
            <strong>Donating</strong> happens on WCF&rsquo;s donation page, not here. This website never sees your card.
          </li>
          <li>
            <strong>The Shop page</strong>, when WCF has it open, is for people with an account. Your cart stays in the open page and is gone when you close it or
            sign out. When you check out, this website tells warriorschoice.org which things you picked and how many, and nothing about you. You
            give your name, address and card there, under that website&rsquo;s own privacy policy, and it keeps your order. Product pictures come
            from warriorschoice.org too, so it receives your internet address when the page shows them.
          </li>
          <li>
            <strong>Sponsoring</strong> a dog, a program, an event or something WCF needs happens on WCF&rsquo;s donation page too. It opens with a
            code for the one you picked, and nothing about you goes along. What you gave is kept in WCF&rsquo;s Salesforce, and the
            Sponsor page shows you your own gifts. If you give every month, Home and the Sponsor page show you how much, since when and
            what it goes to. Everyone else with an account sees only the total given, never who gave.
          </li>
        </ul>
        <h2>Your gifts to WCF</h2>
        <p>
          If you have given to WCF, My giving shows your own gifts by year from WCF&rsquo;s Salesforce: the date, the kind, the amount
          and, when there was one, the value of what you received in return. You can download a year as a PDF, which also carries
          your name and mailing address. No other member sees them, and this website keeps no copy. In this app, only WCF staff who work with
          donors see your gifts, so they can answer you and thank you by email, by mail or with a call. Giving, or not giving,
          has nothing to do with your place in a program.
        </p>
        <h2>Your photo</h2>
        <p>
          Every account needs a photo of you. You add it when you create your account, and the account isn&rsquo;t
          opened without one. If your account is older than that rule, your first page asks you for one.
        </p>
        <ul>
          <li>Your phone or computer makes it square and smaller before it&rsquo;s sent, which also leaves out where it was taken. This website checks it again and removes any hidden details a picture can carry.</li>
          <li>It is saved as a file on your record in WCF&rsquo;s Salesforce, where WCF staff who have access to your record can see it. This website doesn&rsquo;t keep a copy.</li>
          <li>If you&rsquo;re in a program, other members see it next to your first name and last initial, as described below. If you aren&rsquo;t, only WCF staff see it, with two exceptions. If you have a result on the leaderboard, everyone with a WCF account sees your photo beside it. If you share your card with your table at a WCF event, the people at that table see your photo on it.</li>
          <li>You can change it from your Account page at any time. The old photo is deleted from Salesforce. To have your photo taken down, email <Mail />. WCF staff can also take down a photo that doesn&rsquo;t suit the program. Either way, your first page then asks you for a new one.</li>
        </ul>
        <h2>What other members see</h2>
        <p>
          Wherever these pages show your name to another member, they show your photo beside it. The one place that shows
          neither is a post on the No names board (see below). Volunteers and donors who aren't in a program don't see other members,
          and other members don't see them, with two exceptions: the leaderboard (see below), where everyone with a WCF
          account sees the people who chose to send a result, and your table at a WCF event, where the others there see
          your card if you say yes. Neither says who is in a program. In a program, members can't turn the rest of this off. The people in your class see your first name, the first
          letter of your last name, your team and your photo, and you see theirs. Once
          your class finishes, everyone else who has finished the course sees your first name, last
          initial, photo and the month your class started, and you see theirs. No member ever sees your
          full last name, email address, where you live, your answers or your scores. No member sees your phone
          number either, unless you have a battle buddy in your class and choose to show it to them. Then it is kept with your place in the
          class in WCF&rsquo;s Salesforce until you stop showing it or your buddy changes. If
          you leave a class, or WCF takes you out of a program, you're no longer listed and your photo
          is no longer shown to other members.
        </p>
        <h2>The community</h2>
        <p>
          When WCF has opened it, the Community page has a space for your class and, once you finish the course, a
          space for alumni (everyone who has finished it), with topics to post under and groups you can join. Posting is your choice. If you post or reply:
        </p>
        <ul>
          <li><strong>Who sees it</strong>: the people in that space, beside your first name, last initial and photo (except when you post without your name, below). No one outside the space sees it, and no member sees more about you than that. What you write in a group shows to the alumni in that group, and any of the alumni can join one.</li>
          <li><strong>Posting without your name</strong>: when WCF has switched it on, everyone in a class and all alumni share a board called No names. Other members see what you write there and the day you wrote it, not your name, your photo or the time. WCF staff who look after the community can see who wrote a post there, to keep people safe, and each time they do is logged. WCF&rsquo;s Salesforce administrators can see it too. People who know you may still recognize your story.</li>
          <li><strong>Groups</strong>: members see how many people are in a group, never a list of who. WCF&rsquo;s Salesforce keeps which groups you joined. If you leave one, your posts there stop showing to the others.</li>
          <li><strong>Photos</strong>: when WCF allows them, you can add a photo to a post. Your device makes it smaller first, which leaves out where it was taken, and this website takes out any other hidden details before saving it. It shows to the same people as the post, it may wait until WCF staff have seen it, and it is kept as a file in WCF&rsquo;s Salesforce. No outside service looks at it.</li>
          <li><strong>From WCF and The standard</strong>: posts there are written by WCF only, for everyone in a class and all alumni. They can have a photo or a video.</li>
          <li><strong>Health studies</strong>: when WCF has switched it on, the Community page lists new studies from PubMed, the U.S. government&rsquo;s index of medical research. The list updates by itself, and nobody at WCF reads it first. WCF&rsquo;s server asks PubMed for a few set subjects: PubMed gets nothing about you, and this website doesn&rsquo;t record which subjects or studies you look at. If you open a study, PubMed&rsquo;s own site and privacy notice apply.</li>
          <li><strong>If WCF writes about you</strong>: WCF may want to spotlight you, or show something you earned and what WCF sent you. You see the whole post first, and it shows to nobody else in the community unless you say yes. It uses your first name and last initial. You can take your yes back at any time, and the post stops showing. WCF keeps the post and your answer in Salesforce.</li>
          <li><strong>Workouts you share</strong>: you can put a workout you built on a post. It shows to the same people as the post, is checked and can be reported like the rest of it, and WCF staff who look after the community can read it. Anyone who sees it can save a copy to keep, and taking the post back doesn&rsquo;t take those copies away.</li>
          <li><strong>WCF staff</strong> who look after the community can read every post, with your full name, including one that isn&rsquo;t showing to members. WCF&rsquo;s Salesforce administrators can also see posts in Salesforce.</li>
          <li><strong>Where it is kept</strong>: in WCF&rsquo;s Salesforce, with your record. This website doesn&rsquo;t keep a copy.</li>
          <li><strong>Waiting and taking down</strong>: a post may wait until WCF staff have read it before others see it, and WCF may take a post down. You&rsquo;re shown when your own post is waiting or was taken down.</li>
          <li><strong>A list of words and phrases</strong>: this website checks each post against a list that WCF keeps. A match only means WCF staff read that post before it shows, or sooner. The list decides nothing about you on its own, and nothing is sent to an outside service. After some posts you may see a short note with the crisis lines.</li>
          <li><strong>Taking a post back</strong>: you can take back anything you wrote. It stops showing to members. WCF keeps it in its records.</li>
          <li><strong>Reporting</strong>: if you report someone&rsquo;s post, WCF staff see the reason you chose and when. Your report is saved with your record in Salesforce so the same post can&rsquo;t be reported twice by one person. The person who wrote the post isn&rsquo;t told who reported it.</li>
          <li><strong>If you leave</strong>: if you leave a class, or WCF takes you out of a program, your posts in that space stop showing to other members. What you wrote on the No names board stays until you take it back or email us to take it down.</li>
          <li><strong>When you last looked</strong>: WCF&rsquo;s Salesforce keeps when you last opened the Community page, so new replies can be marked as new.</li>
          <li><strong>AI agents</strong> used by WCF staff (see below) never get community posts.</li>
        </ul>
        <h2>Private messages</h2>
        <p>
          When WCF has switched them on, two people in the same class, or two people who have finished the course, can write
          to each other, one to one. A class coach, or one of our alumni, can also choose to be open to contact (see below). Nobody can write to you unless you turn messages on, and you read how they work first. If you do:
        </p>
        <ul>
          <li><strong>Who sees a message</strong>: you and the person you wrote to. WCF staff can&rsquo;t open or search conversations in this app. A workout you send with a message is part of it, and the other person can save a copy to keep.</li>
          <li><strong>If one of you reports a message</strong>: WCF&rsquo;s community moderators see that message and up to 5 messages before it, with both of your full names, the reason chosen and when. They don&rsquo;t see the rest of the conversation. The other person isn&rsquo;t told who reported it. WCF may take the message down.</li>
          <li><strong>Where they are kept</strong>: in WCF&rsquo;s Salesforce, with your record and the other person&rsquo;s. This website doesn&rsquo;t keep a copy. WCF&rsquo;s Salesforce administrators run that system, so they could reach messages there, for example if the law requires it.</li>
          <li><strong>The list of words and phrases</strong>: a message is checked against the same list as posts, for one reason only: to show you, the writer, a short note with the crisis lines. A match isn&rsquo;t saved, and it isn&rsquo;t shown or sent to anyone.</li>
          <li><strong>Who can find you</strong>: once you turn messages on, the people in your class who have them on, and other alumni once you finish, see your first name, last initial and photo in the list of people they can write to. WCF&rsquo;s Salesforce keeps that you turned them on, when, and which words you agreed to.</li>
          <li><strong>If you choose to be open to contact</strong>: this starts off, and only alumni and the coaches WCF has named can turn it on. Everyone in a class and all alumni then see your first name, last initial, photo, whether you&rsquo;re a coach, and what you said you can help with, and any of them with messages on can write to you. They never see your email address or phone number. When you turn it off you leave the list and nobody new can write to you that way. Conversations that had started go on until one of you blocks the other. WCF&rsquo;s Salesforce keeps your choice and when you made it.</li>
          <li><strong>Taking back, blocking and turning off</strong>: you can take back a message you sent, and it stops showing to both of you, though WCF keeps it in its records. If you block someone, they can&rsquo;t write to you and you don&rsquo;t see posts with their name on them. They can still see yours. They aren&rsquo;t told, and WCF&rsquo;s Salesforce keeps the block. You can turn messages off at any time.</li>
          <li><strong>AI agents</strong> used by WCF staff never get private messages.</li>
        </ul>
        <p>
          When you send an application, WCF's service dog staff get an email with a copy of it and your
          files. Your answers in the "Your Health and Disability" part are not in that email.
        </p>
        <h2>Your workbook</h2>
        <p>
          If you&rsquo;re in the Resiliency class or caring for a WCF dog, you can write in the workbook for each week of the class, or beside each training module.
          It&rsquo;s your choice what you write. It goes into WCF&rsquo;s Salesforce with your record, the lesson, the slide you were on and the day. This website doesn&rsquo;t keep a copy.
        </p>
        <ul>
          <li><strong>WCF staff can read what you write</strong>, with your name: your notes, your answers to exercises, your questions and what you think of a lesson. Notes and answers to exercises can be opened in this app by WCF&rsquo;s senior administrators, community moderators, the staff who run the Resiliency class (for class weeks) and the service dog staff (for dog lessons). Questions and what you think of a lesson go to the staff who run the class or the dog training. No other member sees any of it.</li>
          <li><strong>If you wrote a note while this notice said notes were private</strong>, it stays closed to staff in this app.</li>
          <li><strong>Questions and what you think of a lesson</strong> are there for staff to act on. They can answer a question. An answer shows in your workbook. WCF also counts which questions come up most, so staff have good answers ready. Staff write that list in their own words, and members don&rsquo;t see it.</li>
          <li><strong>What WCF does with it</strong>: staff use what people write to make the lessons, the workbook and the training better, and to know what to go over in class.</li>
          <li><strong>What the page shows you back</strong>: Week 7 of the class workbook shows you again what you wrote to carry forward from the weeks before. Beside each week are words from the service branches. The page opens on the branch in your WCF record, and you can look at any other. WCF doesn&rsquo;t record which ones you look at.</li>
          <li><strong>Words you haven&rsquo;t saved yet</strong> stay in that tab of your browser, so you don&rsquo;t lose them if the page reloads. They aren&rsquo;t sent to WCF. They go when you save them, sign out or close the tab. If you&rsquo;re signed out for being away, they wait there for you to sign in again.</li>
          <li><strong>Changing your mind</strong>: you can change or remove what you wrote. Removing it deletes it from Salesforce. Once WCF has answered a question you can&rsquo;t change it, but you can still remove it.</li>
          <li><strong>It isn&rsquo;t for emergencies.</strong> A workbook is not watched. If certain words are in what you write, the page shows you the crisis lines, and no one is told.</li>
          <li><strong>Salesforce administrators</strong> run the system the workbook is kept in, so they could reach it there, for example if the law requires it.</li>
          <li><strong>AI agents</strong> used by WCF staff never get what you write in a workbook.</li>
        </ul>
        <h2>If you&rsquo;re on WCF&rsquo;s board</h2>
        <p>Once WCF has opened the board&rsquo;s pages for you, what you do there becomes part of WCF&rsquo;s board records.</p>
        <ul>
          <li><strong>What is kept</strong>: whether you said you&rsquo;re coming, whether you were there, your votes, your signature on a written consent with the words you signed, what you say about minutes, your reviews, your action items and what you write in the board&rsquo;s chat, with your name and the time. It goes into WCF&rsquo;s Salesforce. This website doesn&rsquo;t keep a copy.</li>
          <li><strong>Who sees it</strong>: the other board members, WCF&rsquo;s Board Secretary, the Chair and the staff member who answers for the board, with your full name. How you voted shows once the vote has closed. “My record” puts your own votes, meetings and tasks together, and only you open it. What you say about minutes goes to the Secretary, the Chair and that staff member only, and the chat to the board, the Secretary and the Chair only.</li>
          <li><strong>Who you are to the board</strong>: your full name, your photo, your title, when your term ends and a short bio show to the other board members. The Board Secretary, the Chair and the staff member who answers for the board see the same, without the photo. WCF may start your bio from its website. You can change it or empty it on your board pages, and change your photo under Account. Your email address and phone number never show there.</li>
          <li><strong>If you&rsquo;re the Chair or the Secretary</strong>: you can run the board&rsquo;s meetings from your own pages. Each step you take there is noted in WCF&rsquo;s activity log as yours, with the time, never the words.</li>
          <li><strong>Changing it</strong>: you can change a vote until it closes. A closed vote, a signature on a consent that took effect and a chat message stay.</li>
          <li><strong>Salesforce administrators</strong> run the system these records are kept in, so they could reach them there, for example if the law requires it.</li>
        </ul>
        <h2>Your blood work</h2>
        <p>
          Once WCF has opened the Blood work page, people in a WCF program can keep their own blood tests there. It&rsquo;s your choice, and
          nothing in a program depends on it.
        </p>
        <ul>
          <li><strong>What is kept</strong>: the day, the lab if you type it, and each row you save: the test, the result, its unit and the range on the paper. It goes into WCF&rsquo;s Salesforce with your record. This website doesn&rsquo;t keep a copy.</li>
          <li><strong>Reading the paper</strong> happens on your own phone or computer. The photo or PDF isn&rsquo;t sent to WCF or anywhere else. You check the rows before you save.</li>
          <li><strong>Who sees it</strong>: you, and every WCF staff member with the Blood work role. They see all of it, with your name, from the moment you save it. There is no way to save it here and hide it from them. Each time one of them opens your results, that is logged. No other member sees it.</li>
          <li><strong>What it isn&rsquo;t</strong>: WCF isn&rsquo;t your doctor and nobody here watches your results for problems. The app shows the range on your paper and never says what a result means. Ask your doctor.</li>
          <li><strong>Taking one off</strong> deletes it from Salesforce, and staff stop seeing it.</li>
        </ul>
        <h2>Your workout log</h2>
        <p>
          Once WCF has opened the Fitness page, everyone with a WCF account can log workouts there, join challenges, follow a lifting program, build workouts and find workouts and recipes from WCF.
          All of it is your choice.
        </p>
        <ul>
          <li><strong>What is kept</strong>: the day, what you did, the minutes, and how hard it felt and a note if you add them. It goes into WCF&rsquo;s Salesforce with your record, along with the challenges you joined, the WCF workouts and programs you added to yours and the days of the week you picked for them, and, for a lifting program, the reps and weight you wrote down for each exercise and the day. Workouts you build are kept there too, with what you lifted for them. This website doesn&rsquo;t keep a copy.</li>
          <li><strong>Workouts you build</strong>: only you see them, until you put one on a community post or a private message. Then a copy of its name, exercises, sets, reps, rest and notes goes with it, never what you lifted. Later changes don&rsquo;t reach that copy. Deleting a workout deletes it from Salesforce, except for copies you already shared, and keeps what you lifted in your own history.</li>
          <li><strong>Who sees it</strong>: you. No other member sees your log, that you joined a challenge or how you&rsquo;re doing in one. WCF staff don&rsquo;t see it in this app unless you turn sharing on.</li>
          <li><strong>If you share it</strong>: the WCF staff chosen for this see your name, the date you turned sharing on, when you last logged a workout, and how many days and minutes you worked out each week, from the day you turned sharing on. This website points out to them when your weeks change, such as nothing logged for two weeks, so someone may ask how you&rsquo;re doing. They don&rsquo;t see your notes, what you did, how hard it felt, or your reps and weight.</li>
          <li><strong>Turning it off</strong>: you can do that any time on the Fitness page. Staff stop seeing your log in the app right away. If you turn it on again, they see workouts from that new day on.</li>
          <li><strong>Taking a workout or your sets back</strong> deletes them from Salesforce. Starting a program over empties its tables and keeps what you lifted before in your own history.</li>
          <li><strong>Exercise videos</strong> are on YouTube and made by people outside WCF. Nothing loads from YouTube until you press play. See &ldquo;YouTube&rdquo; below.</li>
          <li><strong>Salesforce administrators</strong> run the system the log is kept in, so they could reach it there, for example if the law requires it.</li>
        </ul>
        <h2>The leaderboard</h2>
        <p>
          Everyone with a WCF account can send their best lifts, run times and fitness test scores to a leaderboard
          on the Fitness page. It&rsquo;s your choice each time, and the leaderboard is separate from your workout log: nothing in your log ever goes there.
        </p>
        <ul>
          <li><strong>What you send</strong>: the event, your result, the day, whether it goes on the women&rsquo;s or men&rsquo;s list, and a photo or video as proof. The result goes into WCF&rsquo;s Salesforce with your record.</li>
          <li><strong>Your proof</strong>: it is stored for WCF by Cloudflare, in this website&rsquo;s own storage. Only WCF staff can open it, unless you choose to show your video. The hidden details of where a photo or video was taken are left out before it&rsquo;s sent. It is deleted when WCF approves the result or sends it back, or when you take the result back.</li>
          <li><strong>Showing your video</strong>: this is a box you check, for one result at a time. It starts unchecked. If you check it, the video is kept after WCF approves the result, and everyone with a WCF account can watch it on your results page. Someone could record their screen, so leave out anything you want kept private. Use Stop showing the video, any time: it&rsquo;s deleted from our storage, and your result stays. It&rsquo;s also deleted when the result comes off or a newer one takes its place.</li>
          <li><strong>Who sees your result</strong>: WCF staff, and once they approve it, everyone with a WCF account, volunteers and donors included. They see your first name, last initial, photo, result, the day, and which list it&rsquo;s on. Your name opens a page with all of your results on the leaderboard. It doesn&rsquo;t say whether you&rsquo;re in a program. No one sees it without signing in. If WCF takes you out of a program, it no longer shows.</li>
          <li><strong>Taking it off</strong>: use Remove beside your result, any time. It comes off the leaderboard right away and is deleted from Salesforce.</li>
        </ul>
        <h2>If you care for a WCF dog</h2>
        <p>
          On the My dog page you can send training photos and videos, receipts for what your dog costs, and your
          dog's records, such as vet visits. On the Training log page you can log the time you train with your
          dog and how each command is going. Here is what happens to them.
        </p>
        <ul>
          <li><strong>Receipts and dog records</strong> go into WCF's Salesforce as files on your record and your dog's record, with the details you give: the date, the amount, the store, what it was for and your note. You see a running total of your receipts.</li>
          <li><strong>When the next one is due</strong>: if you give a dog record a next due date, such as for a rabies shot or a license, it is kept with the record. You see a reminder from 30 days before, and we email you 30 days before, 7 days before and the day after (see Emails below).</li>
          <li><strong>Heats, lab results and DNA</strong>: if your dog is female you can mark the first signs of a heat, with what you saw and a note, on the Health and travel page. For a lab result you send, you can read the paper on your own device or type what was tested, the result and the range on it. If staff add what your dog&rsquo;s DNA report says, you see the breeds, health markers and inbreeding number. All of it is kept in WCF's Salesforce on your dog's record and stay with it. Someone who has the dog after you sees the days of its heats, never who marked them or your note. You can change a heat you marked, or take it off, while the dog is with you.</li>
          <li><strong>Your feeding tracker</strong>, if you keep one: your dog&rsquo;s feeding plan, what you log each day (such as how much your dog ate, the stool, activity, weight and your note) and what you buy and pay go into WCF's Salesforce on your record and your dog's. WCF staff who look after the dogs can read the plan, the log and the weights on the dog&rsquo;s page. They don&rsquo;t see there what you pay. Someone who has the dog after you doesn&rsquo;t see any of it. You can change or take off a day from the last 120 days.</li>
          <li><strong>Your dog's photo</strong>, if you or WCF adds one, is kept on your dog's record in WCF's Salesforce, where staff who work with you and your dog can see it. It stays with the dog's record. You can change it on My dog.</li>
          <li><strong>Your training log</strong> goes into WCF's Salesforce under your record: the day, the minutes, the skills you worked on, your note about how your dog did, the time you started, where you trained, what you call the place if you name it, and the weather there. WCF staff who work with handlers can see that in Salesforce. You can take a session back for 14 days after you log it. If you set how often your dog does a command when you ask, that number and the day you set it are kept there too, with your earlier numbers.</li>
          <li><strong>Where you trained</strong> is part of every training session you log. You can type a ZIP code instead of an address. If you press the button that uses where you are, your browser asks you first, and we get the spot to about 100 yards, once, for that session. We never follow where you are. To look up the weather, this website sends that spot, or the middle of the ZIP code you typed, to the National Weather Service. If you type a street address, it goes to the U.S. Census Bureau&rsquo;s address search to find the spot. Both get it from WCF&rsquo;s server: never your name or anything about your account.</li>
          <li><strong>Your training history</strong> is a file made when you ask for it, from what is already in WCF&rsquo;s Salesforce: your full name, your dog, and the training you logged in the days you pick, with places and weather, and your notes unless you leave them out. This website doesn&rsquo;t keep a copy, and who gets it is up to you.</li>
          <li><strong>One-on-one training</strong>: when you ask for a session on the Training lessons page, what you want to work on, what you write and the days that suit you go into WCF's Salesforce under your record, with the time that's set and its Zoom link. The session itself is on Zoom (see Zoom's own privacy notice). Afterward your trainer writes notes about your dog, and you see the ones they share with you. Trainers can keep their own working notes that aren't shown here. We keep when you first opened the notes. We email you when a session has a time, moves or is called off, and when notes are ready. Those emails don't say what they're about.</li>
          <li><strong>Looking up a dog food</strong>: a photo of a barcode is read on your own device. Only the number goes to Open Pet Food Facts, an open list of pet foods, from WCF&rsquo;s own server, never who asked or anything about your dog. WCF doesn&rsquo;t keep what you looked up.</li>
          <li><strong>Reading a receipt</strong> happens on your own phone or computer. Open-source text recognition (Tesseract) runs in your browser to fill in the amount, date, store and what it was for. The receipt isn't sent anywhere to be read. You check and fix the details before you save, and you can fix them later.</li>
          <li><strong>Training photos and videos</strong> are stored for WCF by Cloudflare, in this website's own storage. Salesforce keeps a record of each one: the date, your note, the file's name and size. Photos are usually made smaller before they leave your device, which also removes where they were taken. Videos, and any photo your browser can't open, are sent as they are, so they can carry where they were taken if your phone's camera records that.</li>
          <li><strong>Who sees them</strong>: you, and WCF staff who work with dogs and their handlers. No other member can.</li>
          <li><strong>Taking something back</strong>: until staff have looked at it, you can take back anything you sent, and it is deleted from Salesforce and from storage. After that, email us.</li>
        </ul>
        <h2>If you put up an emergency page for your dog</h2>
        <p>
          On the Emergency patch page you can make a page that opens when someone scans the code on your dog&rsquo;s vest patch. It is
          your choice, and it&rsquo;s down until you put it up.
        </p>
        <ul>
          <li><strong>Who can see it</strong>: anyone who scans the patch or has its address, without signing in. They can keep a copy. It isn&rsquo;t listed anywhere, and we ask search engines to leave it out.</li>
          <li><strong>What it shows</strong>: only the parts you tick. That can be your dog&rsquo;s name and photo, what to do with your dog, your dog&rsquo;s allergies and medicine, who to call, your dog&rsquo;s vet, your full name, and what you type about your own health, such as your blood type, allergies, medicines, conditions and disabilities. Never your address, program or insurance. The page is on WCF&rsquo;s website, so it may tell people you&rsquo;re a veteran or have a disability.</li>
          <li><strong>What we count</strong>: how many times it was opened, and when last. You see both. We don&rsquo;t record who opened it or where they were. To slow down anyone guessing codes, their internet address is used in a scrambled form and deleted within two days.</li>
          <li><strong>Taking it down</strong>: any time, on the same page, right away. &ldquo;I lost the patch&rdquo; also ends that patch for good. A copy someone already made can&rsquo;t be taken back.</li>
          <li><strong>Where it&rsquo;s kept</strong>: in WCF&rsquo;s Salesforce, with your record and your dog&rsquo;s, along with the day you agreed to put it up. That includes what you type about your health, even in a part you don&rsquo;t tick. To delete an answer, clear it and save. So are the insurance company, policy number, phone and end date you type there, which are never on the page.</li>
          <li><strong>Your dog&rsquo;s training record</strong> is a file made when you ask for it, from what is already in WCF&rsquo;s Salesforce. This website doesn&rsquo;t keep a copy, and who gets it is up to you.</li>
        </ul>
        <h2>Emails</h2>
        <p>
          We email you about your account: an invitation, a reminder once a day until you&rsquo;ve set your account up, a code, or a notice that your password
          changed or a passkey was added. Each reminder has a button that stops them. If you haven&rsquo;t answered your first questions yet, we remind you up to
          three times that a step is waiting in your account. If you care for a WCF dog and give a dog record a next due date, we also email a reminder
          that something in your account is due, without saying what. If you use the community, WCF may email you that something
          new is in your account when someone answers you or sends you a message: at most one until you&rsquo;ve been back, and you
          can switch it off on the Community page. If WCF staff write to you in your account, we email you that there is a
          message, without saying what it&rsquo;s about. Staff can also write to your email address directly. If you ask for a time to talk with WCF, we may email you when WCF sets it, moves it,
          cancels it or can&rsquo;t find one that works, and a reminder the day before, without saying what it&rsquo;s about. These emails don't name a program, your
          dog or your records, in case someone else sees your phone. One does: if you send our Resiliency interest form, the
          reply says what that program is. If you send
          an application, WCF's Salesforce emails you that it arrived and about your next steps, and
          those emails do name the program. Emails about your Resiliency class and check-ins, and your
          results letter, come from WCF&rsquo;s Salesforce too and also name the program. The emails this website
          sends are delivered by Google, from WCF's own email account, so Google handles your email address and the words of the
          email. If one can't be sent, it is held, encrypted, where a WCF admin can read it, and is deleted within two days.
        </p>
        <h2>Other services</h2>
        <ul>
          <li><strong>Salesforce</strong> holds WCF's program records.</li>
          <li><strong>Cloudflare</strong> hosts this website and the account information above, and stores training photos and videos and the videos on sponsorships and on community posts from WCF.</li>
          <li><strong>USPS</strong>: before WCF mails your printed binder, staff may check your mailing address with the US Postal Service's address service. Only the address goes to USPS, never your name, and nothing USPS says is saved.</li>
          <li><strong>Stripe</strong> takes card payments for application fees, on its own page and under its own <a href="https://stripe.com/privacy" target="_blank" rel="noopener">privacy policy<span className="sr-only"> (opens in a new tab)</span></a>.</li>
          <li><strong>Have I Been Pwned</strong> tells us if a new password has appeared in a known data leak. We send the first 5 characters of a scrambled version of the password. We never send the password, your email address or your name.</li>
          <li>
            <strong>U.S. Department of Veterans Affairs (VA)</strong>: on Help near you, this website turns the ZIP code you type into
            the point in the middle of that ZIP code, and asks VA&rsquo;s public facility directory for places near that point. VA gets
            only the point, from WCF&rsquo;s server: never your ZIP code, your name or anything about your account. The ZIP code
            isn&rsquo;t saved anywhere, not even in the activity log.
          </li>
          <li><strong>Zoom</strong> (your class and Zoom&rsquo;s test meeting), <strong>Google Chat</strong> (your team), and <strong>Google Maps</strong> and <strong>VA.gov</strong> (directions and details on Help near you, and directions to a WCF event) open in their own pages when you choose those links, under their own privacy notices. This website sends them nothing about you.</li>
          <li><strong>Google Calendar</strong> holds WCF&rsquo;s own staff calendar. A call WCF set with you shows there as the kind of call and when it is, with nothing about who it&rsquo;s with.</li>
          <li>
            <strong>YouTube</strong> shows the exercise videos on the Fitness page, only once you press play. Your browser then loads the
            video from YouTube, a Google service, which receives your internet address, details about your browser, which video you
            played and that you played it from this website, under <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google&rsquo;s privacy policy<span className="sr-only"> (opens in a new tab)</span></a>. This website sends it nothing about you, your program or what you logged.
          </li>
          <li><strong>Adobe Fonts</strong> serves WCF's typeface. Your browser asks Adobe for the font files, so Adobe receives your internet address and the page address. No Adobe cookies are set.</li>
          <li>
            <strong>Cloudflare Turnstile</strong>, when WCF switches it on, checks that a person and not a program is using the
            create-account, sign-up and new-password pages. Your browser loads it from Cloudflare, which receives your internet address and
            details about your browser for that check, under Cloudflare&rsquo;s Turnstile privacy addendum. It isn&rsquo;t used for
            advertising, and it never sees your email address, code or password.
          </li>
        </ul>
        <h2>What your browser remembers, and read-aloud</h2>
        <p>
          The text size you choose, whether you leave &ldquo;Reading help&rdquo; open, and whether you hide the menu are kept in your
          browser on that device, not sent to WCF. So is how you lay the menu out: the groups you leave open, the pages you pin, the
          order you choose, and that the app folded the Resiliency group for you when you finished. Anyone who uses the same
          browser sees the menu the same way. If you train as a dog handler, your browser also remembers how many slides of a module
          you have seen, until you send its quiz. Words you type in a workbook box and haven&rsquo;t saved stay in that tab until you save them, sign out or close it. &ldquo;Read this page aloud&rdquo; uses
          a voice that runs on your own phone or computer, so the words on the page aren&rsquo;t sent anywhere. If your device has no
          voice of its own, the button doesn&rsquo;t appear.
        </p>
        <h2>AI agents used by WCF staff</h2>
        <p>
          WCF staff may use an AI agent (such as an AI assistant) to help with their work. A staff member&rsquo;s agent works as
          them on the staff side of this website and can read what they can see about you there, such as your program steps,
          your class and notes about WCF&rsquo;s calls with you. What it reads goes to the company that runs the agent. It never
          gets your assessment scores, your safety follow-ups, what you post in the community, your private messages, your workout log or your blood work, and each time it opens your record that is logged.
        </p>
        <p>Cookies are listed in the <a href="/cookies">cookie notice</a>.</p>
        <h2>Your choices</h2>
        <p>
          Email <Mail /> to see or correct your information, to close your account, or to ask about
          this notice. Closing your account deletes the account information above. WCF keeps its
          program records in Salesforce.
        </p>
      </>
    ),
  },
  "member-terms": {
    title: "Terms for members",
    body: (
      <>
        <p>These terms cover your WCF account on this website. By creating an account you agree to them.</p>
        <h2>This is not for emergencies</h2>
        <p>
          No one watches this website around the clock. If you or someone else is in danger, call 911.
          In a crisis, <a href="tel:988">call 988</a> and press 1, or <a href="sms:838255">text 838255</a>,
          for the Veterans Crisis Line, day or night. This website doesn't give medical advice. Asking WCF to call you, or for a time to talk, isn't crisis care:
          WCF calls during business hours or at the time it set with you. Workouts, lifting programs and recipes here are general ideas, not medical advice: talk with your doctor before you start something new.
          The leaderboard is for fitness and fun. It isn&rsquo;t an official score or record from any military service, and WCF can turn down a result or take one off.
        </p>
        <h2>Your account</h2>
        <ul>
          <li>You must be 18 or older.</li>
          <li>The account is for you alone. Don't share your password or let someone else use it.</li>
          <li>Never tell anyone a code we email you. WCF will never ask for it.</li>
          <li>On a shared or public device, check "This is a shared or public device" and sign out when you're done.</li>
          <li>Your Account page lists the devices signed in to your account. Sign out any you don&rsquo;t recognize.</li>
          <li>If you think someone else got in, change your password, which signs out every device and removes your passkeys, and email <Mail />.</li>
        </ul>
        <h2>Events and volunteering</h2>
        <p>
          Signing up for an event tells WCF you plan to come. If you can't, cancel here so someone else can have the
          spot. Events can change or be called off. Log only hours you gave yourself: WCF checks them before they count. When you volunteer, WCF&rsquo;s volunteer policies apply, including its
          confidentiality policy and liability waiver. They are
          on <a href="https://warriorschoice.org/volunteer/" target="_blank" rel="noopener">WCF&rsquo;s website<span className="sr-only"> (opens in a new tab)</span></a>.
        </p>
        <h2>Other members</h2>
        <p>
          If you're in a program, you'll see the first names, last initials and photos of people in your class and, once you
          finish, of other alumni. On the leaderboard, everyone with an account sees those of the people on it, and the videos they chose to show. Keep who took part to yourself. Don't share, copy, screenshot or post
          these lists, photos or videos, and don't use them to contact anyone who hasn't agreed to hear from you.
        </p>
        <h2>The community and private messages</h2>
        <p>
          When WCF has opened it, the Community page is a place to talk with the people in your class and, once you
          finish, with other alumni. You may also be able to send private messages to people in your class, once you finish to other alumni, or to a coach or alum who has chosen to be open to contact. No one reads posts or
          messages as they arrive, and no one watches the community day and
          night, so it is never the way to get help in an emergency: use the crisis lines above.
        </p>
        <ul>
          <li>What&rsquo;s said there stays there. Don&rsquo;t copy, screenshot or share what someone else wrote, or who wrote it.</li>
          <li>Be respectful, even when you disagree. No threats, harassment, selling or advertising. This goes for private messages too, and if someone stops answering or asks you to stop, stop.</li>
          <li>Only post a photo you took or may share, and only with the OK of anyone in it.</li>
          <li>Keep private details out: phone numbers, addresses, and health or legal details, yours or anyone else&rsquo;s.</li>
          <li>What members post is their own view. It isn&rsquo;t advice from WCF, and it isn&rsquo;t medical advice.</li>
          <li>The Health studies list comes from PubMed by itself. Nobody at WCF has read or checked it, it isn&rsquo;t medical advice, and WCF doesn&rsquo;t recommend, sell or supply anything in it. Talk with your doctor or VA care team before you start, stop or change anything.</li>
          <li>Posts on the No names board show to other members without your name, but WCF staff can see who wrote them, to keep people safe. The same rules apply there. Don&rsquo;t try to work out who wrote something.</li>
          <li>WCF staff can read every post. WCF may hold a post until staff have read it, take a post down, or pause posting for everyone.</li>
          <li>If a post worries you or doesn&rsquo;t belong, use &ldquo;Report&rdquo; under it. A report isn&rsquo;t read right away.</li>
        </ul>
        <h2>What you see here</h2>
        <p>
          Your steps come from WCF's records and can take a while to catch up. If something looks
          wrong, email us and we'll check it. Having an account, or being invited to one, doesn't promise a place in a program.
        </p>
        <h2>Applying here</h2>
        <ul>
          <li>Give true and complete answers, and add only files you have the right to share.</li>
          <li>Your application is sent when you press the last button and any fee is paid, not before. Saved answers are not an application.</li>
          <li>The application itself has its own agreements. Read them before you sign.</li>
          <li>Applying, or paying the fee, doesn't promise that you'll be approved or matched with a dog.</li>
        </ul>
        <h2>What you send</h2>
        <p>
          Your profile photo must be of you alone, and something you don't mind other members seeing.
          WCF can remove a photo that doesn't suit the program. Send only photos, videos and papers about
          your own WCF dog and your own training. Ask before you film or photograph other people, and
          leave out anything you don't want WCF staff to see.
        </p>
        <h2>Changes</h2>
        <p>
          The website is new and will change. WCF can pause or close an account that is misused. If
          these terms change in a way that matters to you, we'll tell you when you next sign in.
        </p>
        <h2>Contact</h2>
        <p><Mail /></p>
      </>
    ),
  },
};
