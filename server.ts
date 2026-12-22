import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, Modality } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_TTS_TEXT_LENGTH = 12000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

const app = express();
app.use(express.json({ limit: "1mb" }));

app.post("/api/tts", async (req, res) => {
  if (!process.env.GEMINI_API_KEY) {
    res.status(500).json({ error: "Серверная конфигурация озвучки недоступна." });
    return;
  }

  const rawText = req.body?.text;
  if (typeof rawText !== "string") {
    res.status(400).json({ error: "Неверный формат текста." });
    return;
  }

  const cleanText = rawText.replace(/\s+/g, " ").trim();
  if (!cleanText) {
    res.status(400).json({ error: "Текст для озвучки пуст." });
    return;
  }

  if (cleanText.length > MAX_TTS_TEXT_LENGTH) {
    res.status(400).json({ error: "Текст слишком длинный для озвучки." });
    return;
  }

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-tts-preview",
      contents: [
        {
          parts: [
            {
              text: `Прочитай этот текст с глубокой грустью, тихим и нежным женским голосом, медленным темпом, выражая искреннюю любовь и смирение: ${cleanText}`,
            },
          ],
        },
      ],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: "Kore" },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      res.status(502).json({ error: "Не удалось получить аудиоответ." });
      return;
    }

    res.json({ audio: base64Audio });
  } catch (error) {
    console.error("TTS API error:", error instanceof Error ? error.message : "Unknown error");
    res.status(500).json({ error: "Не удалось озвучить текст. Попробуйте позже." });
  }
});

// Return JSON 404 for unknown API routes instead of falling through to SPA HTML
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}

export default app;

