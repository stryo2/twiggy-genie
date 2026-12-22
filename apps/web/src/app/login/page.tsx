import { ALLERGENS } from "@twiggy/core";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/api";
import { AuthForm, DemoForm } from "../forms";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  return (
    <main className="narrow">
      <span className="wordmark">Twig<span>gy</span></span>
      <p className="hint">Order food by chatting with Genie. Your diet and allergies are checked by the server on every order.</p>
      <section className="card">
        <h2>Log in or create an account</h2>
        <p className="hint">New accounts set their diet, allergies and city next.</p>
        <AuthForm />
      </section>
      <section className="card">
        <h2>Just looking?</h2>
        <p className="hint">Start with a throwaway test account. Pick a profile to try.</p>
        <DemoForm allergens={ALLERGENS} />
      </section>
    </main>
  );
}
