export type SttResult = {
  text: string;
};

const DEFAULT_STT_URL =
  (import.meta.env.VITE_STT_ENDPOINT as string | undefined)?.trim() ||
  "/api/transcribe";

const redactSecrets = (text: string) =>
  text.replace(/sk-[A-Za-z0-9_-]{12,}/g, "sk-***redacted***");

const parseErrorMessage = (raw: string, status: number) => {
  try {
    const parsed = JSON.parse(raw) as {
      message?: unknown;
      error?: unknown;
    };
    if (typeof parsed.error === "string") return redactSecrets(parsed.error);
    if (parsed.error && typeof parsed.error === "object") {
      const nested = parsed.error as { message?: unknown };
      if (typeof nested.message === "string") return redactSecrets(nested.message);
      return redactSecrets(JSON.stringify(parsed.error));
    }
    if (typeof parsed.message === "string") return redactSecrets(parsed.message);
  } catch {
    // Keep raw text when response is not JSON.
  }
  return redactSecrets(raw || `STT service error (${status})`);
};

export const transcribeWav = async (wav: Blob, endpoint = DEFAULT_STT_URL): Promise<SttResult> => {
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "audio/wav",
      },
      body: wav,
    });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error(
        `Could not reach STT endpoint at ${endpoint}. If using Vite proxy, check OPENAI_API_KEY and restart npm run dev.`
      );
    }
    throw error;
  }

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(parseErrorMessage(detail, response.status));
  }

  const data = (await response.json()) as SttResult;
  return { text: typeof data.text === "string" ? data.text : "" };
};
