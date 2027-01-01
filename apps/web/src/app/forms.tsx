"use client";

import { useActionState } from "react";
import { authenticate, type FormState, saveProfile, tryDemo } from "./actions";
import { allergenLabel, CITIES, DIETS } from "@/lib/options";
import { VegMark } from "./tiffin";

const initial: FormState = {};

export function AuthForm() {
  const [state, action, pending] = useActionState(authenticate, initial);
  return (
    <form action={action}>
      <div className="field-pair">
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" minLength={8} required />
        </div>
      </div>
      {state.error && <p className="error">{state.error}</p>}
      <div className="row">
        <button className="btn" name="mode" value="login" disabled={pending}>Log in</button>
        <button className="btn secondary" name="mode" value="signup" disabled={pending}>Create account</button>
      </div>
    </form>
  );
}

export function DemoForm({ allergens, profile }: { allergens: string[]; profile: ProfileValues }) {
  const [state, action, pending] = useActionState(tryDemo, initial);
  return (
    <form action={action}>
      <ProfileFields allergens={allergens} profile={profile} />
      {state.error && <p className="error">{state.error}</p>}
      <button className="btn" disabled={pending}>{pending ? "Setting up, this can take a minute…" : "Try it with a test account"}</button>
    </form>
  );
}

interface ProfileValues { diet?: string | null; allergens?: string[]; city?: string | null; address?: string | null; defaultBudget?: number | null }

export function ProfileForm({ allergens, profile }: { allergens: string[]; profile: ProfileValues }) {
  const [state, action, pending] = useActionState(saveProfile, initial);
  return (
    <form action={action}>
      <ProfileFields allergens={allergens} profile={profile} full />
      {state.error && <p className="error">{state.error}</p>}
      <button className="btn" disabled={pending}>{pending ? "Saving…" : "Save and start ordering"}</button>
    </form>
  );
}

function ProfileFields({ allergens, profile, full = false }: { allergens: string[]; profile: ProfileValues; full?: boolean }) {
  return (
    <>
      <fieldset className="field">
        <legend>Diet</legend>
        <div className="picks">
          {DIETS.map((d) => (
            <label key={d.value} className="pick">
              <input type="radio" name="diet" value={d.value} defaultChecked={profile.diet === d.value} required />
              <VegMark type={d.mark} />
              {d.label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="field">
        <legend>Allergies</legend>
        <div className="picks">
          {allergens.map((name) => (
            <label key={name} className="pick avoid">
              <input type="checkbox" name="allergens" value={name} defaultChecked={profile.allergens?.includes(name)} />
              <span>{allergenLabel(name)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="field">
        <label htmlFor="city">City</label>
        <select id="city" name="city" defaultValue={profile.city ?? ""} required>
          <option value="" disabled>Choose…</option>
          {CITIES.map((city) => <option key={city}>{city}</option>)}
        </select>
      </div>
      {full && (
        <>
          <div className="field">
            <label htmlFor="address">Delivery address</label>
            <input id="address" name="address" defaultValue={profile.address ?? ""} placeholder="Leave empty for the city centre" maxLength={300} />
          </div>
          <div className="field">
            <label htmlFor="budget">Usual budget per order (₹)</label>
            <input id="budget" name="budget" type="number" min={1} step={1} defaultValue={profile.defaultBudget ?? ""} placeholder="Optional" />
          </div>
        </>
      )}
    </>
  );
}
