// Murph and the services' fitness tests as workouts members can do and log (Seth, Dec 24 2026: "We could have the MURF
// workout and the PFT or CFT from the Marine Corps, the AFT for the Army … or the other branches"). They are the sample data
// on localhost, and what WCF loads into Salesforce as drafts; any admin changes them there.
//
// Written in our own words from each source named in the card, checked Dec 24 2026. The services change these tests: check the
// source again before showing one, and at least once a year. They never carry scoring tables: members use the service's own.

import { NO_WORDS, type FitnessWords } from "../src/lib/fitness";

const NOTE = "For fitness and fun, not an official score.";
const w = (title: string, about: string, activity: string, minutes: number, needs: string[], steps: string[], source: string): FitnessWords =>
  ({ ...NO_WORDS, kind: "Workout", title, about, activity, minutes, level: "Hard", needs, steps: ["Warm up for 10 minutes: walk, jog, then a few easy reps of each movement.", ...steps, `Source: ${source}. Checked December 24, 2026.`] });

export const SERVICE_WORKOUTS: FitnessWords[] = [
  w("Murph", "Done in honor of Navy SEAL Lt. Michael Murphy, who was killed in Afghanistan in 2005. Go for time, or just finish.", "Strength", 60,
    ["A 1-mile route", "A pull-up bar", "A weighted vest, only if you're used to one: 20 pounds for men, 14 for women"],
    ["Run 1 mile.", "Do 100 pull-ups, 200 push-ups and 300 air squats. Split them up any way you like: 20 rounds of 5, 10 and 15 is a common way.", "Run 1 mile.",
      "First time? Do half of everything, skip the vest, and use a band or rows for the pull-ups."], "CrossFit, crossfit.com/benchmark/murph"),
  w("Marine Corps PFT", `The Marine Corps Physical Fitness Test, three events. ${NOTE}`, "Running", 60, ["A pull-up bar, or floor space for push-ups", "A watch", "A 3-mile route"],
    ["Pull-ups or push-ups: as many good reps as you can.", "Plank: hold it as long as you can.", "Run 3 miles for time."], "U.S. Marine Corps, marines.com"),
  w("Marine Corps CFT", `The Marine Corps Combat Fitness Test, three events. ${NOTE}`, "Strength", 45, ["A half-mile route", "A 30-pound ammo can or dumbbell", "A field with 25 yards marked"],
    ["Run 880 yards for time.", "Ammo can lifts: press a 30-pound can overhead as many times as you can.", "Maneuver under fire: a 300-yard course of sprints, crawls, carries and a throw. On your own, sprint and carry two weights for 300 yards instead. Never carry a person without training."],
    "U.S. Marine Corps, marines.com"),
  w("Army AFT", `The Army Fitness Test, five events. ${NOTE}`, "Strength", 75, ["A hex bar and plates", "Two 40-pound kettlebells", "A sled with 90 pounds", "A 2-mile route"],
    ["Deadlift: the most you can lift 3 times in a row.", "Hand-release push-ups: as many as you can in 2 minutes.", "Sprint-drag-carry: five 50-meter trips. Sprint, drag the sled, go sideways, carry the kettlebells, sprint.", "Plank: hold it as long as you can.", "Run 2 miles for time."],
    "U.S. Army, army.mil/aft"),
  w("Navy PRT", `The Navy Physical Readiness Test, three events. ${NOTE}`, "Running", 45, ["Floor space", "A watch", "A 1.5-mile route"],
    ["Push-ups: as many as you can in 2 minutes.", "Forearm plank: hold it as long as you can.", "Run 1.5 miles for time. The Navy may also allow a swim, a bike or a treadmill."],
    "Military OneSource, Navy Physical Readiness Test"),
  w("Air Force PFRA", `The Air Force fitness assessment, without the body measurement. ${NOTE}`, "Running", 45, ["Floor space", "A watch", "A 2-mile route"],
    ["Strength: push-ups for 1 minute, or hand-release push-ups for 2 minutes.", "Core: sit-ups for 1 minute, cross-leg reverse crunches for 2 minutes, or a plank.", "Cardio: run 2 miles for time, or do the 20-meter shuttle run."],
    "U.S. Air Force, AFMAN 36-2905, March 2026"),
  w("Space Force HPA", `The Space Force Human Performance Assessment, three parts. ${NOTE}`, "Running", 45, ["Floor space", "A watch", "A 2-mile route"],
    ["Strength: push-ups for 1 minute, or hand-release push-ups for 2 minutes.", "Core: sit-ups for 1 minute, cross-leg reverse crunches for 2 minutes, or a plank.", "Cardio: run 2 miles for time, or do the 20-meter shuttle run."],
    "U.S. Space Force, SPFMAN 36-2905, September 2025"),
  w("Coast Guard PFT", `The Coast Guard Physical Fitness Test, three events. ${NOTE}`, "Running", 45, ["Floor space", "A watch", "A 1.5-mile route"],
    ["Push-ups: as many as you can in 1 minute.", "Forearm plank: hold it as long as you can.", "Run or walk 1.5 miles for time. The Coast Guard also allows a 2,000-meter row or a swim."],
    "U.S. Coast Guard, COMDTINST 6100.1, June 2026"),
];
