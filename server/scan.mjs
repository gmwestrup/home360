import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createWorker } from 'tesseract.js';
import { fail } from './domain.mjs';

const require = createRequire(import.meta.url);
const language = join(dirname(require.resolve('@tesseract.js-data/eng')), '4.0.0_best_int');
let busy = false;

export async function scan(file) {
  if (busy) throw fail('Another scan is running. Try again when it finishes.', 429);
  const png = file?.buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = file?.buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  if (!png && !jpeg) throw fail('Choose a photo in PNG or JPEG format.');
  let worker;
  busy = true;
  try {
    worker = await createWorker('eng', 1, { langPath: language, cachePath: tmpdir() });
    const result = await worker.recognize(file.buffer);
    const text = result.data.text.slice(0, 12000).trim();
    const label = (pattern) => pattern.exec(text)?.[1]?.trim();
    const values = {
      model: label(/(?:\bmodel(?:\s*(?:no\.?|number))?)\s*[:#-]?\s*([A-Z0-9][A-Z0-9_.\/-]{2,})/i),
      serial: label(/(?:\bserial(?:\s*(?:no\.?|number))?|\bS\/N)\s*[:#-]?\s*([A-Z0-9][A-Z0-9_.\/-]{2,})/i),
      price: label(/^\s*(?:grand\s+)?total\s*[:$]?\s*\$?\s*([\d,]+\.\d{2})/im)?.replaceAll(',', ''),
      purchased: label(/\b(\d{4}-\d{2}-\d{2})\b/),
    };
    return { text, fields: Object.fromEntries(Object.entries(values).filter(([, value]) => value)) };
  } finally {
    try {
      if (worker) await worker.terminate();
    } finally {
      busy = false;
    }
  }
}

