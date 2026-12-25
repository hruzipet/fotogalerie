"use client";

import React, { useState } from "react";
import type { geminiStatus } from "@/lib/gemini";

export type GeminiStatus = ReturnType<typeof geminiStatus>;

export function GeminiSettings({ status, onChange }: {
  status: GeminiStatus;
  onChange: (status: GeminiStatus) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [model, setModel] = useState(status.model);
  const [key, setKey] = useState("");
  const dirty = model !== status.model || Boolean(key);
  const limitReached = status.requests >= status.limit;
  const input = "mt-1 block w-full rounded-xl border border-zinc-700 bg-black/60 p-2.5 text-base text-white";
  const button = "rounded-xl bg-white/10 px-3 py-2 font-medium disabled:opacity-40";

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ?? "save";
    if (busy) return;
    if (action === "enable" && !confirm(`Send queued and new photo previews to Google using ${status.model}? API charges may apply.`)) return;
    if (action === "remove" && !confirm("Remove the saved key and stop Gemini processing?")) return;
    const code = String(new FormData(form).get("admin") ?? "").trim();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/ai/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Gallery-Admin": code },
        body: JSON.stringify(action === "save" ? { action, model, key } : { action, model: status.model }),
      });
      const result = await response.json();
      if (!response.ok) {
        setFailed(true);
        setMessage(result.error || "Settings could not be saved.");
        return;
      }
      setKey("");
      setModel(result.model);
      form.reset();
      onChange(result);
      setFailed(false);
      setMessage(action === "save" ? "Model access verified. Saved and paused until you enable processing." :
        action === "remove" ? "Saved key removed." : result.enabled ? "Processing enabled." : "Processing paused.");
    } catch {
      setFailed(true);
      setMessage("No confirmation received. Refresh Settings to check the current status.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl bg-zinc-950/60 p-3 text-sm">
      <strong>Gemini · {limitReached ? "Pilot limit reached" : status.enabled ? "Enabled" : "Disabled"}</strong>
      <p>{status.pending} queued · {status.completed} ready · {status.failed} failed<br />
        Pilot requests: {status.requests} / {status.limit}</p>
      {!status.editable ? <p>Administrator setup required on the server.</p> : (
        <form onSubmit={submit} autoComplete="off">
          <fieldset disabled={busy} className="space-y-3">
            <label className="block">Gemini API key {status.hasKey && "· saved"}
              <input className={input} type="password" autoComplete="new-password" maxLength={512}
                value={key} onChange={e => setKey(e.target.value)}
                placeholder={status.hasKey ? "Leave blank to keep current key" : "Paste API key"} />
            </label>
            <label className="block">Model ID
              <input className={input} value={model} onChange={e => setModel(e.target.value)}
                autoCapitalize="none" spellCheck={false} placeholder="gemini-…" maxLength={104} />
            </label>
            <p className="text-xs text-zinc-400">Choose an image-capable model. Saving checks model access with Google without sending photos and pauses processing.</p>
            <label className="block">Administrator code
              <input className={input} name="admin" type="password" autoComplete="off" required />
            </label>
            <div className="flex flex-wrap gap-2">
              <button className={button} value="save" disabled={!model.trim() || (!key && !status.hasKey)}>Verify & save</button>
              {status.hasKey && <>
                <button className={button} value={status.enabled ? "pause" : "enable"}
                  disabled={!status.enabled && (dirty || limitReached)}>{status.enabled ? "Pause" : "Enable"}</button>
                <button className={`${button} text-rose-300`} value="remove">Remove key</button>
              </>}
            </div>
          </fieldset>
        </form>
      )}
      <p role="status" className={failed ? "text-rose-300" : "text-emerald-300"}>{busy ? "Please wait…" : message}</p>
    </div>
  );
}
