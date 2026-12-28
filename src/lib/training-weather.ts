// Where a handler trained and the weather there: what a practice can carry and how it reads.
// Shared by the Worker (worker/training-weather.ts) and the pages. No browser or Worker globals here.

/** One reading from a National Weather Service station. A value the station didn't report is null, never a guess. */
export interface Weather {
  tempF: number | null;
  humidity: number | null;
  dewF: number | null;
  /** Inches of mercury, as the station reports it. */
  pressure: number | null;
  windMph: number | null;
  /** "ESE", or null when it's calm or wasn't reported. */
  windFrom: string | null;
  sky: string | null;
  station: string;
  miles: number | null;
  /** When the station took it, ISO. */
  at: string;
}

/** Why there is no weather: too long ago, a reading that isn't out yet, no reading near there at that time, or the weather service didn't answer. */
export type NoWeather = "old" | "soon" | "none" | "down";

export interface PracticeWhere {
  /** The time it started where they were, "14:05". */
  time: string;
  /** The time zone there, such as "America/New_York". Null when nobody could say. */
  zone: string | null;
  /** The address found, "Near Jupiter, FL" or "ZIP code 33458". */
  place: string;
  /** What the handler calls it. */
  name: string | null;
  weather: Weather | null;
}

/** POST /api/member/handler/practice/weather. The token carries all of it to the save, so nobody can type their own weather. */
export interface WhereFound { where: PracticeWhere; why: NoWeather | null; token: string }

export const PLACE_MAX = 150;
export const PLACE_NAME_MAX = 80;
/** The weather service keeps a week of readings. A day less, so a time zone never decides it. */
export const WEATHER_DAYS = 6;

export const isTime = (x: unknown): x is string => typeof x === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);

/** "14:05" as "2:05 PM". */
export function clock(time: string): string {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "2:53 PM EST" for the moment a station took its reading. */
export function readingTime(at: string, zone: string | null): string {
  return new Date(at).toLocaleTimeString("en-US", { timeZone: zone ?? "UTC", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).replace(/\u202f/g, " ");
}

export const placeText = (w: PracticeWhere): string => (w.name ? `${w.name} (${w.place})` : w.place);

/** "72°F, humidity 64%, dew point 59°F, pressure 30.05 inHg, wind 8 mph from the ESE, Partly Cloudy". */
export function weatherText(w: Weather): string {
  return [
    w.tempF !== null && `${Math.round(w.tempF)}°F`,
    w.humidity !== null && `humidity ${w.humidity}%`,
    w.dewF !== null && `dew point ${Math.round(w.dewF)}°F`,
    w.pressure !== null && `pressure ${w.pressure.toFixed(2)} inHg`,
    w.windMph !== null && (w.windMph === 0 ? "wind calm" : `wind ${w.windMph} mph${w.windFrom ? ` from the ${w.windFrom}` : ""}`),
    w.sky,
  ].filter(Boolean).join(", ");
}

/** "Measured at Sample Airport, 3 miles away, at 2:53 PM EST". */
export const measuredText = (w: Weather, zone: string | null): string =>
  `Measured at ${w.station}${w.miles === null ? "" : `, ${w.miles < 1 ? "less than a mile" : `${Math.round(w.miles)} mile${Math.round(w.miles) === 1 ? "" : "s"}`} away`}, at ${readingTime(w.at, zone)}`;

export const NO_WEATHER: Record<NoWeather, string> = {
  old: `The weather service only keeps the last ${WEATHER_DAYS} days, so this one is saved without weather.`,
  soon: "The weather reading for that time isn't out yet. It can take an hour or two. Log this practice later today to get it, or save it now without weather.",
  none: "No weather station near there has a reading for that time, so this one is saved without weather.",
  down: "The weather service isn't answering right now. Try again in a few minutes, or save this one without weather.",
};
