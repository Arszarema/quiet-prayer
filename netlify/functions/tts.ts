import { GoogleGenAI, Modality } from "@google/genai";

export default async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405 });
  }
  if (!process.env.GEMINI_API_KEY) {
    return new Response(JSON.stringify({ error: "Сервер не настроен: отсутствует GEMINI_API_KEY" }), { status: 500 });
  }
  try {
    const body = await req.json();
    const cleanText = String(body?.text || "").replace(/\s+/g, " ").trim().slice(0, 12000);
    if (!cleanText) {
      return new Response(JSON.stringify({ error: "Текст пуст" }), { status: 400 });
    }
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-tts-preview",
      contents: [{ parts: [{ text: `Прочитай этот текст спокойным, размеренным и искренним голосом: ${cleanText}` }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Aoede" } } }
      }
    });
    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      return new Response(JSON.stringify({ error: "Не удалось получить аудио" }), { status: 502 });
    }
    return new Response(JSON.stringify({ audio: base64Audio }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message || "Ошибка сервера" }), { status: 500 });
  }
};

export const config = {
  path: "/api/tts"
};
