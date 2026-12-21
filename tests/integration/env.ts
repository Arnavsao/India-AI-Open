import { existsSync } from "node:fs";

// Vitest does not read .env.local; CI sets DATABASE_URL directly. Runs before setup.ts imports the client.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
