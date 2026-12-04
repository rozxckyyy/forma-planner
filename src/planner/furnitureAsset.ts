import type { FurnitureAsset } from './types';

export const MAX_MODEL_BYTES = 5 * 1024 * 1024;
export const MAX_PROJECT_BYTES = 35 * 1024 * 1024;
const MAX_BASE64_LENGTH = Math.ceil(MAX_MODEL_BYTES / 3) * 4;

export function validateGlb(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  if (buffer.byteLength < 20 || buffer.byteLength > MAX_MODEL_BYTES || view.getUint32(0, true) !== 0x46546c67 ||
      view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== buffer.byteLength || view.getUint32(16, true) !== 0x4e4f534a) {
    throw new Error('Выберите модель в формате GLB 2.0 размером до 5 МБ.');
  }
  const length = view.getUint32(12, true);
  if (!length || length % 4 || length > buffer.byteLength - 20) throw new Error('Файл GLB повреждён.');

  const manifest = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, length)));
  if (manifest?.asset?.version !== '2.0' || !Array.isArray(manifest.meshes) || !manifest.meshes.length) {
    throw new Error('В файле GLB нет модели мебели.');
  }
  if ([...(manifest.buffers ?? []), ...(manifest.images ?? [])].some(entry => entry?.uri !== undefined)) {
    throw new Error('Экспортируйте GLB со встроенными геометрией и текстурами.');
  }
}

export function decodeFurnitureAsset(data: string): ArrayBuffer {
  if (data.length > MAX_BASE64_LENGTH) throw new Error('Размер модели превышает 5 МБ.');
  const decoded = atob(data);
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = decoded.charCodeAt(i);
  validateGlb(bytes.buffer);
  return bytes.buffer;
}

export function encodeFurnitureAsset(name: string, buffer: ArrayBuffer): FurnitureAsset {
  const bytes = new Uint8Array(buffer);
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 16384)));
  }
  return { name: name.slice(0, 160), data: btoa(chunks.join('')) };
}

export function normalizeFurnitureAsset(value: unknown): FurnitureAsset | undefined {
  if (!value || typeof value !== 'object' || !('name' in value) || !('data' in value)) return;
  const { name, data } = value;
  if (typeof name !== 'string' || typeof data !== 'string' || data.length > MAX_BASE64_LENGTH) return;
  try {
    decodeFurnitureAsset(data);
    return { name: name.slice(0, 160) || 'Модель.glb', data };
  } catch {
    return;
  }
}
