/**
 * A Malinois from the front with its ears up (Seth, Dec 24 2026: "buttons that are the outline of a Malinois facing directly forward
 * with its ears up for the dog side of things"). It is the face of a .dog-btn, whose words sit under it. The small one is Icon's
 * "malinois". Drawn for the app. Always decoration.
 */
export function DogHead() {
  return (
    <svg className="dog-head" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <path className="dog-line" d="M50 27C46 25 43 25 40 26 37 17 32 8 25 2 18 12 15 26 18 41 16 48 17 54 21 60l9 8c2 7 4 14 7 20l7 7 6 1 6-1 7-7c3-6 5-13 7-20l9-8c4-6 5-12 3-19 3-15 0-29-7-39-7 6-12 15-15 24-3-1-6-1-10 1Z" />
      <path className="dog-thin" d="M24 36C22 27 23 19 26 13c4 5 7 10 8 16M76 36c2-9 1-17-2-23-4 5-7 10-8 16M42 60c-1 5-3 8-6 11M58 60c1 5 3 8 6 11M50 83v5M43 91l7-3 7 3" />
      <path className="dog-solid" d="M28 50q6-5 12 2-6 3-12-2ZM72 50q-6-5-12 2 6 3 12-2ZM42 73h16l-2.5 7L50 84l-5.5-4Z" />
    </svg>
  );
}
