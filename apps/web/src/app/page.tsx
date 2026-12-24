import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/api";
import { allergenLabel, dietLabel, dietMark } from "@/lib/options";
import { logOut } from "./actions";
import { Chat } from "./chat";
import { VegMark } from "./tiffin";

export default async function Home() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { profile } = user;
  if (!profile.diet || !profile.city) redirect("/profile");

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
      <Chat />
    </div>
  );
}
