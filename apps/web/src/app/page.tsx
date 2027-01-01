import { type Meal, mealAt } from "@twiggy/core";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser, usualOrder } from "@/lib/api";
import { allergenLabel, dietLabel, dietMark } from "@/lib/options";
import { logOut } from "./actions";
import { Chat } from "./chat";
import { VegMark } from "./tiffin";

const MEAL_IDEAS: Record<Meal, string> = {
  breakfast: "A light South Indian breakfast",
  lunch: "A light lunch, nothing fried",
  "evening snacks": "Chaat or snacks for the evening",
  dinner: "A filling dinner under ₹400",
  "a late-night bite": "A light late-night bite",
};

// Long enough for a sleeping API to wake.
export const maxDuration = 120;

export default async function Home() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { profile } = user;
  if (!profile.diet || !profile.city) redirect("/profile");

  // First what they always have, then what suits the hour.
  const ideas = [await usualOrder(), MEAL_IDEAS[mealAt(new Date())]].filter((idea) => idea !== null);

  return (
    <div className="shell">
      <header className="topbar">
        <span className="wordmark">Twiggy</span>
        <div className="chips" aria-label="Your profile">
          <span className="chip"><VegMark type={dietMark(profile.diet)} />{dietLabel(profile.diet)}</span>
          {profile.allergens.map((a) => <span key={a} className="chip avoid">No {allergenLabel(a)}</span>)}
          <span className="chip">{profile.city}</span>
          {profile.defaultBudget && <span className="chip">₹{profile.defaultBudget} budget</span>}
        </div>
        <div className="who">
          <span className="email">{user.email ?? "Test account"}</span>
          <Link href="/profile">Profile</Link>
          <form action={logOut}><button className="btn quiet">Log out</button></form>
        </div>
      </header>
      <Chat ideas={ideas} />
    </div>
  );
}
