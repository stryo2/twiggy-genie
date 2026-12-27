"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type DynamicToolUIPart, type UIMessage } from "ai";
import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import { Results, withoutId } from "./results";
import { SidePanel } from "./side-panel";
import { speak, stopSpeaking, useVoice, type VoiceLanguage } from "./voice";

const SUGGESTIONS = [
  "Something spicy under ₹300 that arrives in 30 minutes",
  "Biryani for two",
  "Where is my order?",
];

/** Tools whose results change the cart or the order, so the side panel reloads after them. */
const STATE_TOOLS = new Set(["add_to_cart", "preview_order", "place_order", "cancel_order"]);

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Searched restaurants",
  get_menu: "Read a menu",
  add_to_cart: "Changed the cart",
  view_cart: "Checked the cart",
  preview_order: "Previewed the order",
  place_order: "Placed the order",
  track_order: "Tracked the order",
  cancel_order: "Cancelled the order",
};

export function Chat({ ideas }: { ideas: string[] }) {
  const { messages, sendMessage, status, error, stop } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const [input, setInput] = useState("");
  const busy = status === "submitted" || status === "streaming";
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  const [language, setLanguage] = useState<VoiceLanguage>("en-IN");
  // Genie answers aloud only when spoken to.
  const answerAloud = useRef(false);
  const voice = useVoice({ onText: setInput, onDone: (text) => send(text, true) });

  const send = (text: string, spoken = false) => {
    if (!text.trim() || busy) return;
    voice.cancel();
    stopSpeaking();
    answerAloud.current = spoken;
    sendMessage({ text: text.trim() });
    setInput("");
  };

  useEffect(() => {
    const last = messages.at(-1);
    if (status !== "ready" || last?.role !== "assistant" || !answerAloud.current) return;
    answerAloud.current = false;
    speak(last.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n"));
  }, [messages, status]);

  // Every finished cart or order tool call, counted: the panel reloads whenever this changes.
  const stateChanges = messages.flatMap((m) => m.parts)
    .filter((p): p is DynamicToolUIPart => p.type === "dynamic-tool" && STATE_TOOLS.has(p.toolName) && p.state === "output-available")
    .length;

  return (
    <div className="main">
      <section className="chat">
        <div className="log" ref={logRef}>
          <div className="log-inner">
            {messages.length === 0 && (
              <div className="welcome">
                <h1>What would you like to eat?</h1>
                <p>Tell Genie a dish, a cuisine or a budget. It shows you the order and waits for your yes.</p>
                <div className="suggestions">
                  {[...ideas, ...SUGGESTIONS].map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <Message key={m.id} message={m}>
                {/* Only the latest finished reply can be acted on. */}
                {i === messages.length - 1 && m.role === "assistant" && status === "ready" && (
                  <Results
                    calls={m.parts.filter((p): p is DynamicToolUIPart => p.type === "dynamic-tool")}
                    reply={m.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n")}
                    onSend={send}
                    onEdit={() => inputRef.current?.focus()}
                  />
                )}
              </Message>
            ))}
            {status === "submitted" && <p className="typing" role="status"><Steam />Genie is thinking</p>}
            {error && <p className="error">{readError(error)}</p>}
          </div>
        </div>
        <div className="composer">
          {voice.problem && <p className="error voice-problem" role="alert">{voice.problem}</p>}
          <form onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={busy ? "Genie is working…" : voice.listening ? "Listening…" : "Message Genie"}
              aria-label="Message Genie"
              autoFocus
            />
            {voice.supported && (
              <>
                <button type="button" className="btn quiet" disabled={voice.listening}
                  onClick={() => setLanguage(language === "en-IN" ? "hi-IN" : "en-IN")}
                  aria-label={`Speaking ${language === "en-IN" ? "English" : "Hindi"}. Switch to ${language === "en-IN" ? "Hindi" : "English"}`}>
                  {language === "en-IN" ? "EN" : "हिं"}
                </button>
                <button type="button" className="btn secondary mic" data-on={voice.listening} disabled={busy}
                  onClick={() => (voice.listening ? voice.finish() : voice.listen(language))}
                  aria-label={voice.listening ? "Stop and send" : "Speak to Genie"} aria-pressed={voice.listening}>
                  <Mic />
                </button>
              </>
            )}
            {busy
              ? <button type="button" className="btn secondary" onClick={() => stop()}>Stop</button>
              : <button className="btn" disabled={!input.trim()}>Send</button>}
          </form>
        </div>
      </section>
      <SidePanel changes={stateChanges} busy={busy} />
    </div>
  );
}

function Mic() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden>
      <rect x="7" y="2" width="6" height="10" rx="3" />
      <path d="M4 9.5a6 6 0 0 0 12 0M10 15.5V18" />
    </svg>
  );
}

/** Steam off a hot plate, while waiting for the first words. */
function Steam() {
  return (
    <svg className="steam" viewBox="0 0 30 24" aria-hidden>
      {[5, 15, 25].map((x) => <path key={x} d={`M${x} 22c-4-4 4-6 0-10s4-6 0-10`} pathLength={1} />)}
    </svg>
  );
}

function readError(error: Error) {
  try {
    return (JSON.parse(error.message) as { error?: string }).error ?? error.message;
  } catch {
    return error.message;
  }
}

/** Text in bubbles; tool calls between them folded into one trace each. */
function Message({ message, children }: { message: UIMessage; children?: React.ReactNode }) {
  if (message.role === "user") {
    const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
    return <div className="msg user"><div className="bubble">{withoutId(text)}</div></div>;
  }
  const blocks: ({ kind: "text"; text: string } | { kind: "tools"; calls: DynamicToolUIPart[] })[] = [];
  for (const part of message.parts) {
    if (part.type === "text" && part.text.trim()) blocks.push({ kind: "text", text: part.text });
    if (part.type === "dynamic-tool") {
      const last = blocks.at(-1);
      if (last?.kind === "tools") last.calls.push(part);
      else blocks.push({ kind: "tools", calls: [part] });
    }
  }
  return (
    <div className="msg assistant">
      {blocks.map((block, i) => block.kind === "text"
        ? <div key={i} className="bubble"><Markdown>{block.text}</Markdown></div>
        : <Trace key={i} calls={block.calls} />)}
      {children}
    </div>
  );
}

function callStatus(call: DynamicToolUIPart): { label: string; className: string } {
  if (call.state === "output-error" || call.state === "output-denied") return { label: "refused", className: "refused" };
  if (call.state === "output-available") {
    const failed = !!call.output && typeof call.output === "object" && "error" in call.output;
    return failed ? { label: "refused", className: "refused" } : { label: "done", className: "done" };
  }
  return { label: "running", className: "running" };
}

function Trace({ calls }: { calls: DynamicToolUIPart[] }) {
  const running = calls.some((c) => callStatus(c).className === "running");
  return (
    <details className="trace" open={running}>
      <summary>{running ? "Working" : "Used"} {calls.length} tool{calls.length > 1 ? "s" : ""}: {calls.map((c) => TOOL_LABELS[c.toolName] ?? c.toolName).join(", ")}</summary>
      <div className="calls">
        {calls.map((call) => {
          const { label, className } = callStatus(call);
          const output = call.state === "output-available" ? call.output
            : call.state === "output-error" ? { error: call.errorText }
            : call.state === "output-denied" ? { denied: call.approval?.reason ?? "Not allowed yet." }
            : undefined;
          return (
            <details key={call.toolCallId} className="call">
              <summary>{call.toolName}<span className={`status ${className}`}>{label}</span></summary>
              <pre>{`input  ${JSON.stringify(call.input ?? {}, null, 2)}`}</pre>
              {output !== undefined && <pre>{`output ${JSON.stringify(output, null, 2)}`}</pre>}
            </details>
          );
        })}
      </div>
    </details>
  );
}
