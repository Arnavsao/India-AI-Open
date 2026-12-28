import type { Metadata } from "next";
import { Header } from "../_ui/Header";
import { requirePageUser, somethingWaiting } from "../_ui/session";
import { SettingsForm } from "./SettingsForm";

export const metadata: Metadata = { title: "Settings" };

export default async function Page() {
  const user = await requirePageUser();
  return (
    <>
      <Header waiting={await somethingWaiting(user)} />
      <main className="mx-auto w-full max-w-lg px-4 py-10">
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <p className="mt-2 text-soft">Only you can change these. Genie and connected assistants can read them, never edit them.</p>
        <SettingsForm profile={user} />
      </main>
    </>
  );
}
