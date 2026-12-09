"use server";

import { login as doLogin, clearSession } from "@/lib/auth";
import { redirect } from "next/navigation";

export async function loginAction(prev: { error?: string } | null, formData: FormData) {
  const email = String(formData.get("email") || "");
  const password = String(formData.get("password") || "");
  const res = await doLogin(email, password);
  if ("error" in res && res.error) return { error: res.error };
  redirect("/");
}

export async function logoutAction() {
  await clearSession();
  redirect("/login");
}
