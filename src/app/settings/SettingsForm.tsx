"use client";

import { useState, type FormEvent } from "react";
import type { Profile } from "@/domain/types";
import { api, messageOf } from "../_ui/api";
import { ProfileFields, profileFrom } from "../_ui/ProfileFields";

export function SettingsForm({ profile }: { profile: Profile }) {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setSaved(false);
    setProblem("");
    try {
      await api("PATCH", "/api/me", { name: form.get("name"), ...profileFrom(form) });
      setSaved(true);
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} onChange={() => setSaved(false)} className="card mt-6 grid gap-5 p-5 sm:p-6">
      <div>
        <label htmlFor="name" className="label">Name</label>
        <input id="name" name="name" required defaultValue={profile.name} className="field" />
      </div>
      <ProfileFields profile={profile} />
      {problem && <p role="alert" className="rounded-xl bg-chilli-tint px-4 py-3 text-chilli">{problem}</p>}
      <div className="flex items-center gap-4">
        <button type="submit" disabled={busy} className="btn btn-main">{busy ? "Saving" : "Save settings"}</button>
        <p role="status" className="text-veg font-semibold">{saved ? "Saved" : ""}</p>
      </div>
    </form>
  );
}
