// WCF's starting set of stretches, range of motion moves and band exercises (Seth and A.J., Dec 24 2026), for "Stretch and
// bands" on the Fitness page. Written for WCF in plain words, general and not medical advice: nobody's therapy plan. Like
// the lifting pages (lifting-exercises.ts), these are the sample data on localhost and what WCF loads into Salesforce once.
//
// Each video is a stranger's on YouTube, picked by title, channel and description on Dec 24 2026, most of them from physical
// therapists or clinics. WCF should watch each one through before real members get it.

import { page } from "./lifting-exercises";
import type { FitnessWords } from "../src/lib/fitness";

const CHAIR = "A sturdy chair";
const ANCHOR = "A band on a door anchor or something that can't move";
const stretch = (...x: Parameters<typeof page>): FitnessWords => ({ ...page(...x), activity: "Stretching" });
const motion = (...x: Parameters<typeof page>): FitnessWords => ({ ...page(...x), activity: "Range of motion" });
const band = (...x: Parameters<typeof page>): FitnessWords => ({ ...page(...x), activity: "Bands" });

export const STRETCH_EXERCISES: FitnessWords[] = [
  // ── stretching: hold still, breathe ──
  stretch("Calf stretch at the wall", "dEJgPRgsnnY", "Stretch the back of your lower leg. Good after walking, running or rucking.", "A wall",
    "Put both hands on the wall and step one foot back.|Keep the back knee straight and the heel down.|Lean in until you feel a stretch in your calf.|Hold for 30 seconds, then do it again with the back knee bent a little.|Change legs.",
    "Point your back foot straight ahead.|Lean in slowly. Don't bounce.", "Stand closer to the wall."),
  stretch("Seated hamstring stretch", "aJvfeuu71gw", "Stretch the back of your thigh, sitting down.", CHAIR,
    "Sit on the front half of the chair.|Straighten one leg with the heel on the floor.|Sit tall and tip forward from your hips.|Hold for 30 seconds, then change legs.",
    "Keep your back straight: tip, don't round.|Ease off if you feel tingling down your leg.", "Keep the knee a little bent."),
  stretch("Kneeling hip flexor stretch", "gqoPYLUgP48", "Open the front of your hip. Good if you sit a lot.", "A pad or a folded towel for your knee",
    "Kneel on one knee with the other foot flat in front of you.|Squeeze the glute on the kneeling side and tuck your hips under.|Shift forward a little until the front of that hip stretches.|Hold for 30 seconds, then change sides.",
    "Don't arch your lower back.|A small shift is enough.", "Do it standing, with one foot stepped back and a hand on a chair."),
  stretch("Standing quad stretch", "v7DtYL2nTxg", "Stretch the front of your thigh, holding on to something.", CHAIR,
    "Stand beside the chair and hold it.|Bend one knee and take hold of that ankle behind you.|Keep your knees side by side.|Hold for 30 seconds, then change legs.",
    "Stand tall and don't lean forward.|Don't pull hard on the knee.", "Loop a towel or strap around your ankle, or do it lying on your side."),
  stretch("Figure 4 stretch", "E6sqUHFt6Ng", "Stretch your glutes and the outside of your hip, lying down.", "A mat or a carpet",
    "Lie on your back with your knees bent.|Cross one ankle over the other knee.|Pull the lower leg toward you until your hip stretches.|Hold for 30 seconds, then change sides.",
    "Keep your head and shoulders down.|Ease off if your knee hurts.", "Sit in a chair, cross your ankle over your knee and lean forward a little."),
  stretch("Doorway chest stretch", "M850sCj9LHQ", "Open your chest and the front of your shoulders.", "A doorway",
    "Stand in a doorway with your elbow at shoulder height and your forearm on the frame.|Step through with one foot.|Turn away a little until your chest stretches.|Hold for 30 seconds, then change sides.",
    "Feel it in your chest, not deep in the shoulder.|Skip this one if your shoulder slips out of place.", "Put your elbow lower on the frame."),
  stretch("Child's pose", "qYvYsFrTI0U", "A resting stretch for your back, hips and shoulders.", "A mat or a carpet",
    "Start on your hands and knees.|Sit your hips back toward your heels.|Reach your arms forward and let your head rest.|Breathe slowly for 30 seconds or more.",
    "Come out of it slowly.|Put a pillow between your hips and heels if your knees complain.", "Sit in a chair and lean forward over a table, arms out in front."),
  stretch("Side neck stretch", "-r0eoFS7_5Q", "Ease the muscles between your neck and shoulder.", CHAIR,
    "Sit tall and hold the seat with one hand.|Tip your head away from that hand.|Rest your other hand on your head: no pulling.|Hold for 20 to 30 seconds, then change sides.",
    "Keep it gentle.|Stop for dizziness, numbness or tingling.", "Leave your hand off your head."),
  stretch("Cross-body shoulder stretch", "swvXpKN832E", "Stretch the back of your shoulder.", "",
    "Bring one arm across your chest.|Hold it above the elbow with your other hand.|Pull it in until the back of your shoulder stretches.|Hold for 30 seconds, then change arms.",
    "Keep your shoulder down, away from your ear.|Don't pull on the elbow itself.", "Bring your arm across lower, near your ribs."),
  // ── range of motion: move slowly through what you have ──
  motion("Cat-cow", "1Y0YjXS9sKI", "Round and arch your back, slowly, on your hands and knees.", "A mat or a carpet",
    "Start with your hands under your shoulders and your knees under your hips.|Breathe out and round your back toward the ceiling.|Breathe in and let your belly drop as you look ahead.|Go back and forth 10 times.",
    "Move only as far as it feels easy.|Go slowly, with your breath.", "Do it sitting in a chair, hands on your knees."),
  motion("Open book", "OW6YHlxY6JI", "Turn your upper back, lying on your side.", "A mat or a carpet|A pillow for your head",
    "Lie on your side with your hips and knees bent.|Put your arms straight out in front, palms together.|Lift the top arm and open it behind you, following your hand with your eyes.|Come back slowly. Do 10, then change sides.",
    "Keep your knees together.|Your shoulder doesn't have to reach the floor.", "Put your hand on your chest and open just the elbow."),
  motion("Seated trunk rotation", "fBQ1nMmf3b0", "Turn your upper body from side to side, sitting down.", CHAIR,
    "Sit tall with your feet flat.|Turn slowly to one side, using the chair to help a little.|Hold for a few seconds.|Turn to the other side. Do 5 to 10 each way.",
    "Keep both hips on the seat.|Don't yank yourself around.", "Cross your arms over your chest and turn only as far as is easy."),
  motion("Ankle alphabet", "vHMJ0zgrsFU", "Write the alphabet in the air with your foot, so your ankle moves every way it can.", CHAIR,
    "Sit with one foot off the floor.|Make believe your big toe is a pencil.|Write the alphabet with your foot, moving only the ankle.|Change feet.",
    "Keep your knee still.|Go as big as feels comfortable.", "Write half the alphabet, or make slow circles."),
  motion("Knee to wall", "ElrpduJn92Y", "Work on how far your ankle bends. It helps with squats, stairs and hills.", "A wall",
    "Stand facing the wall with one foot a few inches back from it.|Keep the heel down and bend your knee toward the wall.|Come back.|Do 10 to 15, then change legs. Move the foot back as it gets easier.",
    "Your heel stays on the floor.|Your knee goes over your toes, not inward.", "Do it half kneeling, or with your foot closer to the wall."),
  motion("Heel slide", "A7fcobCVppc", "Bend and straighten your knee, lying down.", "A firm bed or a mat|A towel or strap",
    "Lie on your back with your legs straight.|Slide one heel toward you as far as is comfortable.|Hold for a few seconds.|Slide it back out. Do 10, then change legs.",
    "Go to a stretch, never to sharp pain.|If you've had knee surgery, ask your therapist how far to bend.", "Wear a sock on a smooth surface so your heel slides easily."),
  motion("Wall slide", "4QqcbCjnnlw", "Slide your hand up a wall to work on raising your arm overhead.", "A wall|A small towel",
    "Stand facing the wall and hold the towel against it with your hand.|Slide the towel up as far as is comfortable.|Hold for a few seconds.|Slide it back down. Do 10, then change arms.",
    "Don't shrug toward your ear.|Don't lean back to get higher.", "Use your other hand to help the arm up."),
  motion("Shoulder pendulum", "zY5nq68IxwA", "Let your arm hang and swing gently. An easy way to get a stiff shoulder moving.", "A table or a chair to lean on",
    "Lean forward with one hand on the table.|Let your other arm hang loose.|Rock your body so the arm swings front to back, side to side, then in small circles.|Go for about 30 seconds each way.",
    "Your body moves the arm. The shoulder stays loose.|Stand up slowly if you get dizzy.", "Make the swings smaller."),
  motion("Wrist bends", "MD-ddObx9QA", "Bend your wrist up and down. Good after typing, tools or grip work.", "A table",
    "Rest your forearm on the table with your hand past the edge.|Bend your wrist up slowly.|Bend it down slowly.|Do 10 each way, then change hands.",
    "Keep your forearm still.|Stop for numbness or tingling.", "Use your other hand to help."),
  motion("Chin tuck", "7rnlAVhAK-8", "Slide your head straight back over your shoulders. Good after a long time at a screen.", CHAIR,
    "Sit tall and look straight ahead.|Slide your chin straight back, as if making a double chin.|Hold for 3 to 5 seconds.|Let go. Do 10.",
    "Don't tip your head up or down.|Stop for dizziness, numbness or tingling.", "Do it lying down, pressing your head lightly into a pillow."),
  // ── bands: light and slow ──
  band("Band external rotation", "_UvmPNGtlPM", "Turn your forearm out against a band. Works the small muscles that steady your shoulder.", `${ANCHOR}|A small towel`,
    "Stand side-on to the band with the towel between your elbow and ribs.|Hold the band in the hand farther from the anchor, elbow bent 90 degrees.|Turn your forearm out, away from your stomach.|Come back slowly. Do 10 to 15, then change arms.",
    "Your elbow stays at your side.|If your whole body turns, use a lighter band.", "Use a lighter band, or no band."),
  band("Band internal rotation", "HJIZP6hoMZU", "Turn your forearm in against a band. The other half of a steady shoulder.", `${ANCHOR}|A small towel`,
    "Stand side-on to the band with the towel between your elbow and ribs.|Hold the band in the hand nearer the anchor, elbow bent 90 degrees.|Turn your forearm in, toward your stomach.|Come back slowly. Do 10 to 15, then change arms.",
    "Don't let the band snap your arm back.|Keep your wrist straight.", "Stand closer to the anchor."),
  band("Standing band row", "db43OS-4ruY", "Pull a band toward you, standing. Works your back and helps you stand tall.", ANCHOR,
    "Face the anchor and hold an end of the band in each hand.|Step back until it pulls a little.|Pull your elbows back and squeeze your shoulder blades together.|Let it out slowly. Do 10 to 15.",
    "Keep your shoulders down.|Don't lean back.", "Do it sitting down (Seated band row)."),
  band("Band face pull", "CSP7YpPv3ds", "Pull a band toward your face with your elbows high. Works your upper back and the back of your shoulders.", ANCHOR,
    "Fix the band at about face height.|Hold it with both hands and step back.|Pull toward your face, hands apart and elbows out.|Come back slowly. Do 10 to 15.",
    "Check the band and the anchor first: it is pulling toward your face.|Keep your ribs down.", "Pull to your chest, or use a lighter band."),
  band("Band clamshell", "m_ZPapmqeNM", "Open your knee against a band, lying on your side. Works the outside of your hip.", "A loop band|A mat or a carpet",
    "Put the band just above your knees.|Lie on your side with your knees bent and feet together.|Keep your feet touching and lift the top knee.|Lower slowly. Do 10 to 15, then change sides.",
    "Don't roll your hips back.|Lift only as far as your hips stay still.", "Take the band off."),
  band("Band glute bridge", "2_Z61SwEuWw", "Lift your hips with a band around your knees. Works your glutes and hips.", "A loop band|A mat or a carpet",
    "Put the band just above your knees and lie on your back, feet flat.|Push your knees out against the band.|Lift your hips until your body is straight from shoulders to knees.|Lower slowly. Do 10 to 15.",
    "Keep your knees from falling in.|Don't arch your lower back at the top.", "Glute bridge without the band."),
  band("Band knee straightener", "W7n9dUiEbLM", "Straighten your knee against a band, standing. Works the muscle that steadies your knee.", ANCHOR,
    "Fix the band at knee height and step one leg into the loop, so it sits behind that knee.|Face the anchor and step back until it pulls.|Let the knee bend a little, then press it straight.|Hold for 2 seconds. Do 10 to 15, then change legs.",
    "Keep your heel down.|Squeeze the thigh. Don't snap the knee back.", "Sit down and straighten your knee with no band (Seated knee extension).", "Terminal knee extension"),
  band("Band ankle push-out", "xfrncpP5ONQ", "Push your foot out against a band. Helps with ankles that roll.", "A band|Something heavy that can't move, or your other foot",
    "Sit with your leg out in front and the band around your foot.|Hold or fix the other end toward your other foot.|Turn your foot out against the band.|Come back slowly. Do 10 to 15, then change feet.",
    "Move the ankle, not the whole leg.|Go slowly on the way back.", "Do it without a band."),
];
