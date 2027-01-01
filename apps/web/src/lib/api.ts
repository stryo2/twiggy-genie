// Server only: reads the token cookie. Imported by server components, actions and route handlers.
import { cookies } from "next/headers";

/** The Twiggy API. Genie reaches its tools through this server's /mcp, like any MCP client. */
export const API_URL = (process.env.TWIGGY_API_URL ?? "http://localhost:8787").replace(/\/$/, "");

const COOKIE = "twiggy_token";
const WEEK = 7 * 24 * 60 * 60;

export async function getToken(): Promise<string | undefined> {
  return (await cookies()).get(COOKIE)?.value;
}

/** Only ever in an httpOnly cookie: page scripts never see the token. */
export async function setToken(token: string) {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: WEEK,
  });
}

export async function clearToken() {
  (await cookies()).delete(COOKIE);
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

/** Calls the API as the signed-in user. Throws ApiError with the API's own message. */
export async function api<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const bearer = token ?? (await getToken());
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      ...init.headers,
    },
    cache: "no-store",
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const error = body?.error ?? {};
    throw new ApiError(response.status, error.code ?? "error", error.message ?? `The API answered ${response.status}.`);
  }
  return body as T;
}

const WAKE_LIMIT_MS = 60_000;

/** The free host puts the API to sleep: until it is up, calls fail to connect or get a 502, 503 or 504. Only for calls that are safe to repeat. */
async function untilAwake<T>(call: (init: RequestInit) => Promise<T>): Promise<T> {
  const giveUpAt = Date.now() + WAKE_LIMIT_MS;
  while (true) {
    try {
      // React answers a repeated fetch in one render from memory, unless it has its own signal.
      return await call({ signal: new AbortController().signal });
    } catch (error) {
      const asleep = !(error instanceof ApiError) || [502, 503, 504].includes(error.status);
      if (!asleep || Date.now() >= giveUpAt) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
  }
}

/** Resolves once the API answers, so that a sign-up or log-in is only sent once. */
export async function wakeApi(): Promise<void> {
  await untilAwake((init) => api("/health", init, ""));
}

export interface Profile {
  diet: "veg" | "jain" | "eggetarian" | "nonveg" | null;
  allergens: string[];
  defaultBudget: number | null;
  address: string | null;
  city: string | null;
}
export interface Me { id: string; email: string | null; profile: Profile }

/** The open restaurant's dish this user orders most, or null. Only a shortcut, so a failure just hides it. */
export async function usualOrder(): Promise<string | null> {
  try {
    const { usual } = await api<{ usual: { name: string; restaurant: { name: string; isOpen: boolean } }[] }>("/api/usual");
    const dish = usual.find((d) => d.restaurant.isOpen);
    return dish ? `My usual ${dish.name} from ${dish.restaurant.name}` : null;
  } catch {
    return null;
  }
}

/** The signed-in user, or null when there is no valid token. */
export async function currentUser(): Promise<Me | null> {
  if (!(await getToken())) return null;
  try {
    return await untilAwake((init) => api<Me>("/api/me", init));
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}
