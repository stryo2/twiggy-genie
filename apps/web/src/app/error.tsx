"use client";

import { useEffect } from "react";

const RETRY_MS = 5_000;

/** Shown when a page could not load, which is nearly always the API still waking up. Tries again by itself. */
export default function ErrorPage({ error, retry }: { error: Error; retry: () => void }) {
  useEffect(() => {
    const timer = setTimeout(retry, RETRY_MS);
    return () => clearTimeout(timer);
  }, [error, retry]);

  return (
    <main className="waking">
      <span className="wordmark">Twiggy</span>
      <h1>The kitchen is waking up</h1>
      <p className="lead">Our server sleeps when nobody is ordering. This can take a minute, and the page will load by itself.</p>
      <button className="btn" onClick={() => retry()}>Try now</button>
    </main>
  );
}
