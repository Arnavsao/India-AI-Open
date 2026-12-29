export type ReplyLanguage = "English" | "Hinglish" | "Hindi";

// Common Hindi words written in Latin letters that are not English words too. "do", "to", "main" and "mat" are
// left out because they are. One of these is enough to call a message Hinglish.
const HINDI_WORDS = new Set([
  "hai", "hain", "nahi", "nahin", "haan", "kya", "kuch", "mujhe", "mera", "meri", "mere", "aap", "tum", "aur", "lekin",
  "ka", "ki", "ke", "ko", "se", "mein", "bhi", "toh", "ek", "sirf", "bas", "kam", "zyada", "thoda", "jaldi", "abhi",
  "kar", "karo", "kardo", "dikhao", "khilao", "bhejo", "mangao", "lao", "dena", "dedo", "hatao", "badlo", "rakho",
  "chahiye", "chalega", "andar", "wala", "wali", "khana", "teekha", "tikha", "meetha", "sasta", "accha", "achha",
  "theek", "kitna", "kitne", "yaar", "bhai",
]);

// The language to answer in, read from the user's latest message. It is decided here and not left to the model:
// a small model copies the language of earlier turns, or takes Hinglish with a few English words for English.
export function languageOf(message: string): ReplyLanguage {
  if (/[\u0900-\u097F]/.test(message)) return "Hindi";
  const words = message.toLowerCase().match(/[a-z]+/g) ?? [];
  return words.some((word) => HINDI_WORDS.has(word)) ? "Hinglish" : "English";
}
