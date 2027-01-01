import { ALLERGENS } from "@twiggy/core";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/api";
import { ProfileForm } from "../forms";
import { Stage } from "../stage";

// Long enough for a sleeping API to wake.
export const maxDuration = 120;

export default async function ProfilePage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const ready = !!user.profile.diet && !!user.profile.city;
  return (
    <Stage title="Only food you can eat goes in" initial={{ diet: user.profile.diet ?? "nonveg", allergens: user.profile.allergens }}>
      <section>
        <h2>Your food profile</h2>
        <p className="hint">Genie and the server apply this to every search and order. Dishes that don't fit are never offered.</p>
        <ProfileForm allergens={ALLERGENS} profile={user.profile} />
      </section>
      {ready && <p className="hint"><Link href="/">Back to chat</Link></p>}
    </Stage>
  );
}
