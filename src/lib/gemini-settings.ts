import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";
import { getSetting, setSetting } from "./db";

const storageKey = "gemini_config";
export const modelPattern = /^gemini-[a-z0-9][a-z0-9.-]{0,95}$/;

export function canConfigureGemini() {
  return /^[a-f0-9]{64}$/.test(process.env.GEMINI_SETTINGS_KEY ?? "") &&
    (process.env.GEMINI_ADMIN_CODE?.length ?? 0) >= 24;
}

export function authorizeGeminiAdmin(code: string) {
  if (!canConfigureGemini()) return false;
  const expected = Buffer.from(process.env.GEMINI_ADMIN_CODE!);
  const supplied = Buffer.from(code);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function encryptionKey() {
  if (!canConfigureGemini()) throw new Error("Gemini settings protection is not configured");
  return Buffer.from(process.env.GEMINI_SETTINGS_KEY!, "hex");
}

interface GeminiConfig {
  key: string;
  model: string;
  enabled: boolean;
}

export function readGeminiConfig(): GeminiConfig {
  const stored = getSetting(storageKey);
  if (!stored) {
    return {
      key: process.env.GEMINI_API_KEY || "",
      model: process.env.GEMINI_MODEL || "",
      enabled: process.env.GEMINI_ENABLED === "true",
    };
  }
  const bytes = Buffer.from(stored, "base64");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
}

export function saveGeminiConfig(config: GeminiConfig) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(config)), cipher.final()]);
  setSetting(storageKey, Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64"));
}
