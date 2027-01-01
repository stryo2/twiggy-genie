"use server";

import { redirect } from "next/navigation";
import { api, ApiError, clearToken, setToken, wakeApi } from "@/lib/api";

export interface FormState { error?: string }

const message = (error: unknown) => (error instanceof ApiError ? error.message : "Could not reach Twiggy. Try again in a moment.");

/** Log in or sign up, depending on the button pressed. */
export async function authenticate(_: FormState, form: FormData): Promise<FormState> {
  const mode = form.get("mode") === "signup" ? "signup" : "login";
  try {
    await wakeApi();
    const { token } = await api<{ token: string }>(`/api/auth/${mode}`, {
      method: "POST",
      body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
    }, "");
    await setToken(token);
  } catch (error) {
    return { error: message(error) };
  }
  redirect(mode === "signup" ? "/profile" : "/");
}

/** A throwaway account with a ready profile, for trying Genie in one click. */
export async function tryDemo(_: FormState, form: FormData): Promise<FormState> {
  try {
    await wakeApi();
    const { token } = await api<{ token: string }>("/api/eval/token", {
      method: "POST",
      body: JSON.stringify({ diet: form.get("diet"), allergens: form.getAll("allergens"), city: form.get("city"), budget: 500 }),
    }, "");
    await setToken(token);
  } catch (error) {
    return { error: message(error) };
  }
  redirect("/");
}

export async function saveProfile(_: FormState, form: FormData): Promise<FormState> {
  const budget = String(form.get("budget") ?? "").trim();
  const address = String(form.get("address") ?? "").trim();
  try {
    await api("/api/me/profile", {
      method: "PATCH",
      body: JSON.stringify({
        diet: form.get("diet"),
        allergens: form.getAll("allergens"),
        city: form.get("city"),
        // Orders need an address; until the user gives one, deliver to the city centre like test accounts do.
        address: address || `${form.get("city")} city centre`,
        defaultBudget: budget ? Number(budget) : null,
      }),
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/login");
    return { error: message(error) };
  }
  redirect("/");
}

export async function logOut() {
  await clearToken();
  redirect("/login");
}
