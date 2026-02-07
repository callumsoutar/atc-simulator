import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

const readRequestBody = async (req: import("http").IncomingMessage) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
};

const redactSecrets = (text: string) =>
  text.replace(/sk-[A-Za-z0-9_-]{12,}/g, "sk-***redacted***");

const parseUpstreamError = (payload: string, status: number) => {
  try {
    const parsed = JSON.parse(payload) as { message?: unknown; error?: unknown };
    if (typeof parsed.error === "string") return redactSecrets(parsed.error);
    if (parsed.error && typeof parsed.error === "object") {
      const nested = parsed.error as { message?: unknown };
      if (typeof nested.message === "string") return redactSecrets(nested.message);
    }
    if (typeof parsed.message === "string") return redactSecrets(parsed.message);
  } catch {
    // Ignore parse failures and fall back below.
  }
  return redactSecrets(payload || `OpenAI transcription failed (${status}).`);
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const openAiApiKey = env.OPENAI_API_KEY ?? "";
  const sttModel = env.OPENAI_STT_MODEL ?? "whisper-1";

  return {
    plugins: [
      react(),
      {
        name: "openai-stt-proxy",
        configureServer(server) {
          server.middlewares.use("/api/transcribe", async (req, res, next) => {
            if (req.method !== "POST") {
              next();
              return;
            }

            if (!openAiApiKey) {
              res.statusCode = 500;
              res.setHeader("Content-Type", "application/json");
              res.end(
                JSON.stringify({
                  error: "OPENAI_API_KEY is missing. Add it to .env.local and restart npm run dev.",
                })
              );
              return;
            }

            try {
              const body = await readRequestBody(req);
              if (!body.length) {
                res.statusCode = 400;
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ error: "No audio payload received." }));
                return;
              }

              const contentType = req.headers["content-type"] ?? "audio/wav";
              const formData = new FormData();
              formData.append("model", sttModel);
              formData.append(
                "file",
                new Blob([body], { type: contentType }),
                contentType.includes("mp4") ? "speech.m4a" : "speech.wav"
              );

              const openAiResponse = await fetch("https://api.openai.com/v1/audio/transcriptions", {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${openAiApiKey}`,
                },
                body: formData,
              });

              const payload = await openAiResponse.text();
              if (!openAiResponse.ok) {
                res.statusCode = openAiResponse.status;
                res.setHeader("Content-Type", "application/json");
                res.end(
                  JSON.stringify({
                    error: parseUpstreamError(payload, openAiResponse.status),
                  })
                );
                return;
              }

              let parsed: { text?: string } = {};
              try {
                parsed = JSON.parse(payload) as { text?: string };
              } catch {
                // Fallback if response is not JSON for any reason.
              }

              res.statusCode = 200;
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ text: parsed.text ?? "" }));
            } catch (error) {
              res.statusCode = 500;
              res.setHeader("Content-Type", "application/json");
              res.end(
                JSON.stringify({
                  error: error instanceof Error ? error.message : "Unexpected STT proxy failure.",
                })
              );
            }
          });
        },
      },
    ],
    server: {
      port: 5173,
      strictPort: false,
    },
  };
});
