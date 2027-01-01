import { ALLERGENS } from "@twiggy/core";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { currentUser, wakeApi } from "@/lib/api";
import { AuthForm, DemoForm } from "../forms";
import { Stage } from "../stage";

const DEMO_PROFILE = { diet: "veg" as const, allergens: ["peanut"], city: "Bengaluru" };

// Long enough for a sleeping API to wake.
export const maxDuration = 120;

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  // Starts waking the API while the visitor is still choosing a profile.
  after(() => wakeApi().catch(() => {}));
  return (
    <Stage title="Only food you can eat goes in" initial={{ diet: DEMO_PROFILE.diet, allergens: DEMO_PROFILE.allergens }}>
      <p className="lead">Order food by chatting with Genie. The server checks your diet and allergies on every order.</p>
      <section>
        <h2>Try it now</h2>
        <p className="hint">Pick a profile and start with a throwaway test account.</p>
        <DemoForm allergens={ALLERGENS} profile={DEMO_PROFILE} />
      </section>
      <section>
        <h2>Use your own account</h2>
        <p className="hint">New accounts set their diet, allergies and city next.</p>
        <AuthForm />
      </section>
    </Stage>
  );
}
