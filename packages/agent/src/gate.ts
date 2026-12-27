import type { ModelMessage } from "ai";

/**
 * Decides in code, from the conversation itself, whether Genie may place an order.
 * The model cannot talk its way past this: it needs a real "yes" from the user to the exact preview they saw.
 */

/** Words that may surround a yes without changing it. */
const FILLER = new Set(["please", "pls", "plz", "ji", "bhai", "thanks", "thank", "you", "thx", "now", "then", "just",
  "जी", "भाई", "प्लीज"]);

/** Whole phrases that mean yes, in English, Hinglish and Hindi, as speech recognition writes it. Longest first, so "go ahead" wins over "go". */
const YES_PHRASES = [
  "हाँ ऑर्डर कर दो", "हां ऑर्डर कर दो", "ऑर्डर कर दो", "ठीक है", "कर दो", "हाँ", "हां", "यस", "ओके",
  "place the order", "go ahead and order", "go ahead", "go for it", "sounds good", "looks good", "that is fine",
  "thats fine", "that's fine", "order kar do", "haan kar do", "kar do", "theek hai", "thik hai", "i confirm",
  "place it", "place order", "order it", "do it", "confirm it", "book it", "haan ji", "ji haan",
  "yes", "yeah", "yea", "yep", "yup", "ya", "y", "sure", "ok", "okay", "k", "confirm", "confirmed", "done",
  "perfect", "great", "fine", "haan", "han", "haa", "ha", "chalo", "absolutely", "definitely", "correct",
].map((phrase) => phrase.split(" "));

/**
 * True only when the whole message is a yes. Anything else, such as "yes but make it two",
 * "ok wait" or "no", is not, so a request to change the order never counts as approval.
 */
export function isAffirmative(text: string): boolean {
  const words = text.toLowerCase().normalize("NFKC")
    .replace(/[^\p{L}\p{M}\p{N}'\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word && !FILLER.has(word));
  if (words.length === 0) return false;
  let i = 0;
  let matched = false;
  while (i < words.length) {
    const phrase = YES_PHRASES.find((p) => p.every((word, k) => words[i + k] === word));
    if (!phrase) return false;
    i += phrase.length;
    matched = true;
  }
  return matched;
}

export interface ShownPreview {
  confirmationId: string;
  total: number;
  highValue: boolean;
  /** Position of the tool result in the message list. */
  index: number;
}

export function userText(message: ModelMessage): string | null {
  if (message.role !== "user") return null;
  if (typeof message.content === "string") return message.content;
  return message.content.map((part) => (part.type === "text" ? part.text : "")).join(" ");
}

/** Every successful preview_order result in the conversation, oldest first. */
export function previewsIn(messages: readonly ModelMessage[]): ShownPreview[] {
  const previews: ShownPreview[] = [];
  messages.forEach((message, index) => {
    if (message.role !== "tool") return;
    for (const part of message.content) {
      if (part.type !== "tool-result" || part.toolName !== "preview_order" || part.output.type !== "json") continue;
      const value = part.output.value as Record<string, unknown> | null;
      if (typeof value?.confirmation_id !== "string") continue;
      previews.push({
        confirmationId: value.confirmation_id,
        total: Number(value.total),
        highValue: value.requires_high_value_acknowledgement === true,
        index,
      });
    }
  });
  return previews;
}

export type GateDecision =
  | { allowed: true; acknowledgeHighValue: boolean; preview: ShownPreview; reason: string }
  /** needsSecondYes: the user said yes once to an order above ₹2,000, so all that is left is to ask again. */
  | { allowed: false; reason: string; preview: ShownPreview | null; needsSecondYes?: true };

/**
 * May the order for `confirmationId` be placed now? Leave the id out to ask whether any order may.
 * Rules: the latest user message is a yes; it came after a preview; the id is that preview's;
 * and above ₹2,000 the user said yes twice after seeing it.
 */
export function placeOrderGate(messages: readonly ModelMessage[], confirmationId?: string): GateDecision {
  const users = messages.flatMap((message, index) => {
    const text = userText(message);
    return text === null ? [] : [{ index, text }];
  });
  const latest = users.at(-1);
  const preview = previewsIn(messages).filter((p) => latest && p.index < latest.index).at(-1) ?? null;

  if (!preview) {
    return { allowed: false, preview, reason: "No preview has been shown to the user. Call preview_order, show it, and ask for a yes." };
  }
  if (!latest || !isAffirmative(latest.text)) {
    return { allowed: false, preview, reason: "The user's latest message is not a clear yes to the preview. Answer them, and ask again before ordering." };
  }
  if (confirmationId !== undefined && confirmationId !== preview.confirmationId) {
    return { allowed: false, preview, reason: "That is not the confirmation id of the preview the user said yes to. Use that one, or preview again and ask." };
  }
  const yeses = users.filter((u) => u.index > preview.index && isAffirmative(u.text)).length;
  if (preview.highValue && yeses < 2) {
    return {
      allowed: false, preview, needsSecondYes: true,
      reason: `The total is ₹${preview.total}, above ₹2,000. Tell the user the total and ask them to confirm it once more.`,
    };
  }
  return {
    allowed: true, preview, acknowledgeHighValue: preview.highValue,
    reason: preview.highValue ? "The user confirmed this high-value preview twice." : "The user said yes to this preview.",
  };
}
