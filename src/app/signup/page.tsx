import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "../_ui/AuthForm";
import { pageUser } from "../_ui/session";

export const metadata: Metadata = { title: "Create an account" };

export default async function Page() {
  if (await pageUser()) redirect("/");
  return <AuthForm mode="signup" />;
}
