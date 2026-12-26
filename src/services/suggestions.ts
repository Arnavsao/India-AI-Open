import type { City, Profile } from "@/domain/types";
import { CITY_CENTRES } from "@/domain/vocab";
import { usuals } from "./profile";

// Starter ideas for an empty chat, from the time of day, the weather and past orders. Each is only a sentence sent
// to Genie, so diet and allergens are applied as for any other request.
export interface Suggestion {
  label: string;
  text: string;
}

export interface Weather {
  temperature: number; // °C
  raining: boolean;
}

const WEATHER_TTL_MS = 30 * 60 * 1000;
const WEATHER_TIMEOUT_MS = 1500;
const weatherCache = new Map<City, { weather: Weather; expiresAt: number }>();

// The current weather at the city centre, from Open-Meteo (free, no key; only the city is sent). null when it cannot be had in time.
export async function weatherIn(city: City): Promise<Weather | null> {
  const cached = weatherCache.get(city);
  if (cached && cached.expiresAt > Date.now()) return cached.weather;
  const { lat, lng } = CITY_CENTRES[city];
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation`;
    const res = await fetch(url, { signal: AbortSignal.timeout(WEATHER_TIMEOUT_MS) });
    const { current } = (await res.json()) as { current: { temperature_2m: number; precipitation: number } };
    const weather = { temperature: Math.round(current.temperature_2m), raining: current.precipitation > 0 };
    weatherCache.set(city, { weather, expiresAt: Date.now() + WEATHER_TTL_MS });
    return weather;
  } catch {
    // Weather is a nicety: without it the other suggestions still show.
    return null;
  }
}

function forHour(hour: number): Suggestion {
  if (hour >= 5 && hour < 11) return { label: "Breakfast", text: "A South Indian breakfast that arrives quickly" };
  if (hour >= 11 && hour < 16) return { label: "Lunch", text: "A filling lunch under ₹300" };
  if (hour >= 16 && hour < 19) return { label: "Evening snack", text: "Something from a street food place for the evening" };
  if (hour >= 19 && hour < 23) return { label: "Dinner", text: "A good dinner from the best rated place near me" };
  return { label: "Late night", text: "Something light, it is late" };
}

function forWeather(city: City, { temperature, raining }: Weather): Suggestion | null {
  if (raining) return { label: `Raining in ${city}`, text: "It is raining, get me something hot and spicy" };
  if (temperature >= 33) return { label: `${temperature}° in ${city}`, text: "It is hot outside, get me something light and not spicy" };
  if (temperature <= 18) return { label: `${temperature}° in ${city}`, text: "It is cold outside, get me something warm and spicy" };
  return null;
}

// Pure, so every hour and weather can be tested.
export function buildSuggestions(city: City, hour: number, weather: Weather | null, usual: string | null): Suggestion[] {
  const ideas: (Suggestion | null)[] = [
    usual ? { label: "The usual", text: `My usual ${usual}` } : null,
    weather && forWeather(city, weather),
    forHour(hour),
    { label: "Something sweet", text: "A dessert under ₹150" },
    { label: "In Hinglish", text: "Kuch teekha khilao, 300 ke andar" },
    { label: "Something healthy", text: "A healthy bowl or salad" },
  ];
  return ideas.filter((idea) => idea !== null).slice(0, 4);
}

export async function suggestionsFor(profile: Profile): Promise<Suggestion[]> {
  const [weather, favourites] = await Promise.all([weatherIn(profile.city), usuals(profile)]);
  const hour = Number(new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }));
  const usual = favourites[0] ? `${favourites[0].name} from ${favourites[0].restaurant_name}` : null;
  return buildSuggestions(profile.city, hour, weather, usual);
}
