import { GoogleAuth } from 'google-auth-library';

const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
}

export type Part = { text: string } | { inlineData: { mimeType: string; data: string } };

/**
 * Κλήση Gemini μέσω Vertex AI (global endpoint — τα νεότερα μοντέλα δεν διατίθενται σε
 * περιφερειακά endpoints) με δομημένη απάντηση JSON. Ταυτοποίηση με τον service account των functions.
 * Στους emulators ορίστε CLOUD_PROJECT στο functions/.env.local.
 */
export async function generateJson<T>(model: string, parts: Part[], schema: object): Promise<{ data: T; usage: Usage }> {
  const project = process.env.CLOUD_PROJECT || process.env.VERTEX_PROJECT || (await auth.getProjectId());
  const token = await auth.getAccessToken();
  const url = `https://aiplatform.googleapis.com/v1/projects/${project}/locations/global/publishers/google/models/${encodeURIComponent(model)}:generateContent`;
  const body = JSON.stringify({
    contents: [{ role: 'user', parts }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0 },
  });

  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body });
    const json = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
      candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
    };
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${json.error?.message ?? res.statusText}`);
    const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!text) throw new Error(`Gemini: κενή απάντηση (${json.candidates?.[0]?.finishReason ?? 'άγνωστο'})`);
    const u = json.usageMetadata ?? {};
    return {
      data: JSON.parse(text) as T,
      usage: { inputTokens: u.promptTokenCount ?? 0, outputTokens: u.candidatesTokenCount ?? 0, thinkingTokens: u.thoughtsTokenCount ?? 0 },
    };
  }
}
