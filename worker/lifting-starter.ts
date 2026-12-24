// WCF's own starting lifting programs (Seth, Dec 23 2026: "preset different workouts, such as a weekly warrior lifting
// program"). Written for WCF. They are the sample data on localhost, and what WCF loads into Salesforce as drafts; any admin
// changes them there. Programs staff bring in stay in Salesforce only: never paste one here.

import { NO_WORDS, type FitnessWords } from "../src/lib/fitness";
import { STARTER_EXERCISES as LIFTING } from "./lifting-exercises";
import { STRETCH_EXERCISES } from "./stretch-exercises";

export const STARTER_EXERCISES: FitnessWords[] = [...LIFTING, ...STRETCH_EXERCISES];

const program = (p: Pick<FitnessWords, "title" | "about" | "minutes" | "level" | "needs" | "steps" | "plan"> & { activity?: string }): FitnessWords =>
  ({ ...NO_WORDS, activity: "Strength", ...p, kind: "Program" });

const HARD = "\"Stop 3 short\" means you finish the set when you could still do 3 more good reps.";
const UP = "When you get every rep in every set, add 5 pounds next time. For small muscles, add the smallest weight you have.";
const WARM = "Warm up first: 5 minutes of easy movement, then 2 lighter sets of the day's first exercise.";

export const STARTER_PROGRAMS: FitnessWords[] = [
  program({
    title: "Weekly Warrior", about: "Three full body days a week for eight weeks. The same few lifts, a little more each time.", minutes: 45, level: "Medium",
    needs: ["A gym, or a rack, a bench, a barbell and dumbbells", "A pull-up bar or a lat pulldown machine"],
    steps: ["Train three days with a rest day between them, such as Monday, Wednesday and Friday.", WARM, HARD, UP, "Week 5 is lighter on purpose. Take it: it is what lets weeks 6 to 8 go up.", "Missed a day? Just do the next one on the list."],
    plan: `Weeks 1-2
Day 1: Squat and press
Back squat | 3 | 8 | Stop 3 short | 2-3 min | Learn the movement. Light is fine.
Bench press | 3 | 8 | Stop 3 short | 2-3 min
One-arm dumbbell row | 3 | 10 | Stop 3 short | 90 sec | Each side
Glute bridge | 2 | 12 | Stop 3 short | 60 sec
Plank | 3 | 30 sec | | 60 sec
Day 2: Hinge and pull
Romanian deadlift | 3 | 8 | Stop 3 short | 2-3 min | Feel the back of your thighs
Overhead press | 3 | 8 | Stop 3 short | 2-3 min
Lat pulldown | 3 | 10 | Stop 3 short | 90 sec
Split squat | 2 | 10 | Stop 3 short | 90 sec | Each side
Dead bug | 3 | 8 | | 60 sec | Each side
Day 3: Whole body
Goblet squat | 3 | 10 | Stop 3 short | 2 min
Incline dumbbell press | 3 | 10 | Stop 3 short | 2 min
Seated cable row | 3 | 10 | Stop 3 short | 90 sec
A1: Dumbbell curl | 2 | 12 | Stop 2 short | None
A2: Triceps pressdown | 2 | 12 | Stop 2 short | 60 sec
Farmer's carry | 3 | 40 sec | | 90 sec | Walk tall
Weeks 3-4
Day 1: Squat and press
Back squat | 4 | 6 | Stop 2 short | 3 min
Bench press | 4 | 6 | Stop 2 short | 3 min
One-arm dumbbell row | 3 | 10 | Stop 2 short | 90 sec | Each side
Hip thrust | 3 | 10 | Stop 2 short | 90 sec
Plank | 3 | 40 sec | | 60 sec
Day 2: Hinge and pull
Deadlift | 3 | 5 | Stop 3 short | 3 min | Set your back before every rep
Overhead press | 4 | 6 | Stop 2 short | 2-3 min
Lat pulldown | 3 | 10 | Stop 2 short | 90 sec
Split squat | 3 | 10 | Stop 2 short | 90 sec | Each side
Dead bug | 3 | 10 | | 60 sec | Each side
Day 3: Whole body
Goblet squat | 3 | 12 | Stop 2 short | 2 min
Incline dumbbell press | 3 | 10 | Stop 2 short | 2 min
Seated cable row | 3 | 12 | Stop 2 short | 90 sec
A1: Dumbbell curl | 3 | 12 | Stop 2 short | None
A2: Triceps pressdown | 3 | 12 | Stop 2 short | 60 sec
Farmer's carry | 3 | 45 sec | | 90 sec
Week 5
Day 1: Light squat and press
Back squat | 2 | 6 | Easy | 2 min | About two thirds of last week's weight
Bench press | 2 | 6 | Easy | 2 min | About two thirds of last week's weight
One-arm dumbbell row | 2 | 10 | Easy | 90 sec | Each side
Plank | 2 | 30 sec | | 60 sec
Day 2: Light hinge and pull
Romanian deadlift | 2 | 8 | Easy | 2 min
Overhead press | 2 | 6 | Easy | 2 min
Lat pulldown | 2 | 10 | Easy | 90 sec
Dead bug | 2 | 8 | | 60 sec | Each side
Day 3: Light whole body
Goblet squat | 2 | 10 | Easy | 90 sec
Incline dumbbell press | 2 | 10 | Easy | 90 sec
Seated cable row | 2 | 10 | Easy | 90 sec
Farmer's carry | 2 | 30 sec | | 90 sec
Weeks 6-8
Day 1: Squat and press
Back squat | 4 | 5 | Stop 2 short | 3 min | Start from your week 4 weight
Bench press | 4 | 5 | Stop 2 short | 3 min
One-arm dumbbell row | 4 | 8 | Stop 2 short | 90 sec | Each side
Hip thrust | 3 | 8 | Stop 2 short | 90 sec
Plank | 3 | 45 sec | | 60 sec
Day 2: Hinge and pull
Deadlift | 3 | 5 | Stop 2 short | 3 min
Overhead press | 4 | 5 | Stop 2 short | 2-3 min
Lat pulldown | 4 | 8 | Stop 2 short | 90 sec
Walking lunge | 3 | 10 | Stop 2 short | 90 sec | Each side
Side plank | 3 | 25 sec | | 60 sec | Each side
Day 3: Whole body
Front squat | 3 | 6 | Stop 3 short | 2-3 min | Goblet squat is fine too
Incline dumbbell press | 4 | 8 | Stop 2 short | 2 min
Seated cable row | 4 | 10 | Stop 2 short | 90 sec
A1: Hammer curl | 3 | 10 | Stop 1 short | None
A2: Overhead rope triceps extension | 3 | 10 | Stop 1 short | 60 sec
Farmer's carry | 4 | 45 sec | | 90 sec`,
  }),
  program({
    title: "Home Front", about: "Three short days a week at home with one or two dumbbells and a band. Six weeks.", minutes: 30, level: "Easy",
    needs: ["One or two dumbbells", "A light band", "A sturdy chair"],
    steps: ["Train three days a week with a rest day between them.", "Warm up first: march in place, roll your shoulders, and do 10 squats to a chair.", HARD, "When every set feels easy, slow down on the way down before you buy more weight."],
    plan: `Weeks 1-3
Day 1: Legs and push
Goblet squat | 3 | 10 | Stop 3 short | 90 sec
Dumbbell floor press | 3 | 10 | Stop 3 short | 90 sec
Glute bridge | 3 | 12 | Stop 3 short | 60 sec
Plank | 3 | 20 sec | | 60 sec
Day 2: Back and hips
Romanian deadlift | 3 | 10 | Stop 3 short | 90 sec | Dumbbells
One-arm dumbbell row | 3 | 10 | Stop 3 short | 60 sec | Each side
Band pull-apart | 3 | 15 | Stop 3 short | 60 sec
Dead bug | 3 | 8 | | 60 sec | Each side
Day 3: Whole body
Step-up | 3 | 8 | Stop 3 short | 60 sec | Each side. A stair works.
Push-up | 3 | 8-12 | Stop 2 short | 90 sec | Hands on a counter if you need it
Dumbbell curl | 2 | 12 | Stop 2 short | 60 sec
Farmer's carry | 3 | 30 sec | | 60 sec
Weeks 4-6
Day 1: Legs and push
Goblet squat | 4 | 12 | Stop 2 short | 90 sec
Dumbbell floor press | 4 | 10 | Stop 2 short | 90 sec
Single-leg hip thrust | 3 | 8 | Stop 2 short | 60 sec | Each side
Plank | 3 | 35 sec | | 60 sec
Day 2: Back and hips
Romanian deadlift | 4 | 10 | Stop 2 short | 90 sec | Dumbbells
One-arm dumbbell row | 4 | 10 | Stop 2 short | 60 sec | Each side
Band pull-apart | 3 | 20 | Stop 2 short | 60 sec
Side plank | 3 | 20 sec | | 60 sec | Each side
Day 3: Whole body
Split squat | 3 | 10 | Stop 2 short | 60 sec | Each side
Push-up | 4 | 8-12 | Stop 1 short | 90 sec
Hammer curl | 3 | 12 | Stop 1 short | 60 sec
Farmer's carry | 4 | 40 sec | | 60 sec`,
  }),
  program({
    title: "Seated Strength", about: "Two or three seated days a week with a band and light weights. Six weeks, all from a chair.", minutes: 25, level: "Easy", activity: "Seated or adaptive",
    needs: ["A sturdy chair, or your wheelchair with the brakes on", "A light band", "Light dumbbells or water bottles"],
    steps: ["Do two days a week. Do the third when you feel up to it.", "Warm up first: 10 shoulder rolls each way and 10 slow breaths.", HARD, "Skip any exercise that doesn't fit your body, and do another set of one that does."],
    plan: `Weeks 1-3
Day 1: Upper body
Seated band row | 3 | 10 | Stop 3 short | 60 sec
Seated band chest press | 3 | 10 | Stop 3 short | 60 sec
Dumbbell curl | 2 | 12 | Stop 3 short | 60 sec
Band pull-apart | 2 | 12 | Stop 3 short | 60 sec
Day 2: Trunk and legs
Seated march | 3 | 30 sec | | 60 sec
Seated knee extension | 3 | 10 | Stop 3 short | 60 sec | Each side
Pallof press | 3 | 8 | Stop 3 short | 60 sec | Each side, seated
Day 3: Shoulders and arms
Seated dumbbell shoulder press | 3 | 10 | Stop 3 short | 60 sec
Seated band row | 3 | 12 | Stop 3 short | 60 sec
Hammer curl | 2 | 12 | Stop 3 short | 60 sec
Weeks 4-6
Day 1: Upper body
Seated band row | 4 | 12 | Stop 2 short | 60 sec
Seated band chest press | 4 | 12 | Stop 2 short | 60 sec
Dumbbell curl | 3 | 12 | Stop 2 short | 60 sec
Band pull-apart | 3 | 15 | Stop 2 short | 60 sec
Day 2: Trunk and legs
Seated march | 4 | 40 sec | | 60 sec
Seated knee extension | 4 | 12 | Stop 2 short | 60 sec | Each side
Pallof press | 3 | 12 | Stop 2 short | 60 sec | Each side, seated
Day 3: Shoulders and arms
Seated dumbbell shoulder press | 4 | 10 | Stop 2 short | 60 sec
Seated band row | 4 | 12 | Stop 2 short | 60 sec
Hammer curl | 3 | 12 | Stop 2 short | 60 sec`,
  }),
];
