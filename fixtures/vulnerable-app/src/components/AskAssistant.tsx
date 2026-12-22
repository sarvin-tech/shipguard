"use client";

import { useState } from "react";

const OPENAI_KEY = "{{OPENAI}}";

export function AskAssistant() {
  const [answer, setAnswer] = useState("");
  async function ask(question: string) {
    const res = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${OPENAI_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4.1-mini", input: question }),
    });
    setAnswer(JSON.stringify(await res.json()));
  }
  return <button onClick={() => ask("hello")}>{answer || "Ask"}</button>;
}
