"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, messageOf } from "./api";
import { CUISINE_NAMES, CuisineTile, Mark } from "./icons";
import { ProfileFields, profileFrom } from "./ProfileFields";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const signingUp = mode === "signup";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setProblem("");
    try {
      const account = { email: form.get("email"), password: form.get("password") };
      await api("POST", `/api/auth/${mode}`, signingUp ? { ...account, name: form.get("name"), ...profileFrom(form) } : account);
      router.replace("/");
      router.refresh();
    } catch (error) {
      setProblem(messageOf(error));
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-lg px-4 py-8 sm:py-14">
      <p className="flex items-center gap-2.5 text-xl font-bold tracking-tight"><Mark /> twiggy</p>
      <ul aria-hidden="true" className="no-bar mt-8 flex gap-2 overflow-hidden">
        {CUISINE_NAMES.map((cuisine) => <li key={cuisine}><CuisineTile cuisine={cuisine} className="size-13" /></li>)}
      </ul>
      <h1 className="mt-6 text-balance text-3xl font-bold tracking-tight">{signingUp ? "Tell us how you eat, once" : "Welcome back"}</h1>
      <p className="mt-2 text-soft">
        {signingUp ? "Genie applies this to every order, so you never have to repeat it." : "Log in and tell Genie what you feel like."}
      </p>
      <form onSubmit={submit} className="card mt-6 grid gap-5 p-5 sm:p-6">
        {signingUp && (
          <div>
            <label htmlFor="name" className="label">Name</label>
            <input id="name" name="name" required autoComplete="name" className="field" />
          </div>
        )}
        <div>
          <label htmlFor="email" className="label">Email</label>
          <input id="email" name="email" type="email" required autoComplete="email" className="field" />
        </div>
        <div>
          <label htmlFor="password" className="label">Password</label>
          <input id="password" name="password" type="password" required minLength={signingUp ? 8 : undefined} autoComplete={signingUp ? "new-password" : "current-password"} className="field" />
          {signingUp && <p className="mt-1 text-sm text-soft">At least 8 characters.</p>}
        </div>
        {signingUp && <ProfileFields />}
        {problem && <p role="alert" className="rounded-xl bg-chilli-tint px-4 py-3 text-chilli">{problem}</p>}
        <button type="submit" disabled={busy} className="btn btn-main">{signingUp ? (busy ? "Creating your account" : "Create account") : busy ? "Logging in" : "Log in"}</button>
      </form>
      <p className="mt-6 text-soft">
        {signingUp ? "Already have an account?" : "New to Twiggy?"}{" "}
        <Link href={signingUp ? "/login" : "/signup"} className="link">{signingUp ? "Log in" : "Create an account"}</Link>
      </p>
    </main>
  );
}
