import { ALLERGENS } from "@twiggy/core";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/api";
import { ProfileForm } from "../forms";

export default async function ProfilePage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const ready = !!user.profile.diet && !!user.profile.city;
  return (
    <main className="narrow">
      <Link href="/" className="wordmark">Twig<span>gy</span></Link>
      <section className="card">
        <h2>Your food profile</h2>
        <p className="hint">Genie and the server apply this to every search and order. Dishes that don't fit are never offered.</p>
        <ProfileForm allergens={ALLERGENS} profile={user.profile} />
      </section>
      {ready && <p className="hint"><Link href="/">Back to chat</Link></p>}
    </main>
  );
}
