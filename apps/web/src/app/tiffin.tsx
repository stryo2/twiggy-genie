import type { CSSProperties } from "react";

export type VegType = "veg" | "egg" | "nonveg";
const VEG_LABELS: Record<VegType, string> = { veg: "Vegetarian", egg: "Contains egg", nonveg: "Non-vegetarian" };

/** The mark printed on every food packet in India: a green dot for veg, a brown triangle for non-veg. */
export function VegMark({ type }: { type: VegType }) {
  return (
    <svg className={`veg-mark ${type}`} viewBox="0 0 16 16" role="img" aria-label={VEG_LABELS[type]}>
      <rect x="1" y="1" width="14" height="14" rx="2" />
      {type === "nonveg" ? <path d="M8 4.2 12 11.4H4z" /> : <circle cx="8" cy="8" r="3.6" />}
    </svg>
  );
}

export interface Tier {
  id: string;
  name: string;
  detail?: string;
  vegType?: VegType;
  /** Slides out of the stack, but stays mounted so that it can slide back in. */
  out?: boolean;
}

/** A steel lunch carrier with one tier per dish. The newest dish lands on top; the lid shuts when `closed`. */
export function Tiffin({ tiers, closed = false, label }: { tiers: Tier[]; closed?: boolean; label: string }) {
  return (
    <div className="tiffin" data-closed={closed}>
      <div className="tiffin-frame" aria-hidden />
      <div className="tiffin-lid" aria-hidden />
      <ul className="tiers" aria-label={label}>
        {tiers.map((tier, i) => ({ tier, i })).reverse().map(({ tier, i }) => (
          <li key={tier.id} className="tier" data-out={!!tier.out} aria-hidden={tier.out || undefined}
            style={{ "--i": Math.min(i, 6) } as CSSProperties}>
            <div className="tier-body">
              {tier.vegType && <VegMark type={tier.vegType} />}
              <span className="tier-name">{tier.name}</span>
              {tier.detail && <span className="tier-detail">{tier.detail}</span>}
            </div>
          </li>
        ))}
      </ul>
      <div className="tiffin-base" aria-hidden />
    </div>
  );
}
