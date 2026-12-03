import 'dotenv/config';
import express from 'express';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// speechMetadata and speechConfig require v1beta on @google/genai
const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || '';
const ttsAi = geminiApiKey
  ? new GoogleGenAI({
      apiKey: geminiApiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

const ALLOWED_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/tts', async (req, res) => {
    try {
      if (!ttsAi) {
        res.status(503).json({
          error: 'GEMINI_API_KEY_NOT_CONFIGURED',
          message:
            'Ключ Gemini API не задан в настройках. Выберите «Голос браузера» или «Только титры».',
        });
        return;
      }

      const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!rawText) {
        res.status(400).json({ error: 'INVALID_TEXT', message: 'Пустой текст для озвучки.' });
        return;
      }
      const text = rawText.slice(0, 600);

      const requestedVoice =
        typeof req.body?.voiceName === 'string' ? req.body.voiceName.trim() : 'Kore';
      const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Kore';

      const style =
        typeof req.body?.style === 'string' && req.body.style.trim()
          ? req.body.style.trim().slice(0, 180)
          : 'Clear, calm, friendly Russian interior design & CAD instructor';

      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text,
                speechMetadata: {
                  style,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({
          error: 'EMPTY_AUDIO_RESPONSE',
          message: 'Не удалось получить аудио от сервиса озвучки.',
        });
        return;
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: 'audio/wav',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'TTS generation failed';
      const status =
        /PERMISSION_DENIED|API_KEY_INVALID|403|401/i.test(msg)
          ? 403
          : /RESOURCE_EXHAUSTED|429/i.test(msg)
            ? 429
            : 500;
      res.status(status).json({
        error: 'TTS_FAILED',
        message: msg,
      });
    }
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
