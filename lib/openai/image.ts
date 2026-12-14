// lib/openai/image.ts — OpenAI 이미지 생성 (서버 전용)
import OpenAI from 'openai';

let _client: OpenAI | null = null;
function getClient(): OpenAI {
  if (_client) return _client;
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('OPENAI_API_KEY 환경변수 미설정');
  _client = new OpenAI({ apiKey: key });
  return _client;
}

const IMAGE_COST_KRW = 100;

export function calcImageKrw(): number {
  return IMAGE_COST_KRW;
}

function getImageModel(): string {
  return process.env.OPENAI_IMAGE_MODEL || 'dall-e-3';
}

function isGptImageModel(model: string): boolean {
  return model.startsWith('gpt-image');
}

export type ImagesClient = Pick<OpenAI, 'images'>;
export class ImageModelUnsupportedError extends Error { name = 'ImageModelUnsupportedError'; }
export class ImageCallError extends Error {
  name = 'ImageCallError';
  constructor(public errorType: string, public status?: number) { super(); }
}
export class ImageResponseError extends Error { name = 'ImageResponseError'; }

export function assertSquareIconModel(): string {
  const model = getImageModel();
  if (!isGptImageModel(model)) throw new ImageModelUnsupportedError();
  return model;
}

export async function generateSquareIcon(prompt: string, client?: ImagesClient): Promise<{ b64: string; model: string }> {
  const model = assertSquareIconModel();
  let response;
  try {
    response = await (client ?? getClient()).images.generate({
      model, prompt, n: 1, size: '1024x1024', quality: 'medium', output_format: 'png', background: 'opaque',
    }, { timeout: 120_000, maxRetries: 0 });
  } catch (error) {
    const type = error instanceof Error ? error.name : 'UnknownError';
    const status = typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
    throw new ImageCallError(type, status);
  }
  const b64 = response.data?.[0]?.b64_json;
  if (!b64) throw new ImageResponseError();
  return { b64, model };
}
