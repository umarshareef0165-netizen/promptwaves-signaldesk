// IncidentForge — live Gemini client (server-side only).
// Calls Gemini 3.8 Flash with a JSON response schema per agent. Any failure
// — missing key, 429 rate limit, 5xx, timeout, bad JSON — is reported as a
// typed failure so the orchestrator can fall back to the deterministic
// engine for that agent instead of failing the run.

const MODEL = "gemini-3.8-flash";
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const TIMEOUT_MS = 25000;

export interface GeminiResult {
  ok: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

export function hasGeminiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

async function callOnce(prompt: string, apiKey: string): Promise<GeminiResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.2,
          maxOutputTokens: 2048,
        },
      }),
      signal: controller.signal,
    });
    if (res.status === 429) return { ok: false, error: "Gemini rate limit (429)" };
    if (!res.ok) return { ok: false, error: `Gemini HTTP ${res.status}` };
    const json = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return { ok: false, error: "Gemini returned no text" };
    try {
      return { ok: true, data: JSON.parse(text) as Record<string, unknown> };
    } catch {
      return { ok: false, error: "Gemini returned invalid JSON" };
    }
  } catch (e) {
    if ((e as Error).name === "AbortError") return { ok: false, error: "Gemini timed out (25s)" };
    return { ok: false, error: `Gemini request failed: ${(e as Error).message}` };
  } finally {
    clearTimeout(timer);
  }
}

/** Run one agent prompt through Gemini with a single retry on failure. */
export async function runGeminiAgent(prompt: string): Promise<GeminiResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { ok: false, error: "No GEMINI_API_KEY configured" };
  const first = await callOnce(prompt, apiKey);
  if (first.ok) return first;
  // One retry — transient 429/5xx errors are the common case.
  await new Promise((r) => setTimeout(r, 1500));
  return callOnce(prompt, apiKey);
}
