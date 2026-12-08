import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import tesseractData from "@tesseract.js-data/eng";
import { pdf } from "pdf-to-img";
import { createWorker } from "tesseract.js";
import { config } from "../../../config/env.js";
import { PdfPasswordRequiredError } from "./pdf.service.js";

const OCR_SCALE = 2;
const MAX_OCR_PAGES = 70;

let ocrQueue = Promise.resolve();

function withOcrLock(task) {
  const run = ocrQueue.then(task, task);
  ocrQueue = run.catch(() => {});
  return run;
}

export class OcrUnavailableError extends Error {
  constructor() {
    super("The scanned statement could not be read by the OCR engine.");
    this.name = "OcrUnavailableError";
    this.code = "OCR_FAILED";
  }
}

async function renderPages(buffer, password) {
  const document = await pdf(buffer, {
    password,
    scale: OCR_SCALE,
    docInitParams: { verbosity: 0, isEvalSupported: false },
  });
  try {
    if (document.length > MAX_OCR_PAGES) {
      throw new OcrUnavailableError();
    }
    const images = [];
    for await (const image of document) {
      images.push(image);
    }
    return images;
  } finally {
    await document.destroy().catch(() => {});
  }
}

async function recognizeImages(images) {
  const cachePath = join(tmpdir(), "finora-tesseract-cache");
  await mkdir(cachePath, { recursive: true });

  let worker;
  try {
    worker = await createWorker("eng", 1, {
      langPath: tesseractData.langPath,
      gzip: tesseractData.gzip,
      cachePath,
    });
    const pageTexts = [];
    for (const image of images) {
      const result = await worker.recognize(image);
      pageTexts.push(result.data.text ?? "");
    }
    return pageTexts;
  } catch {
    throw new OcrUnavailableError();
  } finally {
    await worker?.terminate().catch(() => {});
  }
}

/**
 * OCR is a fallback only. It runs in a single-flight queue to bound memory use;
 * worker and language data are discarded after each statement.
 */
export async function ocrPdfToText(buffer, { password } = {}) {
  if (!config.statement.ocrEnabled) {
    throw new OcrUnavailableError();
  }

  return withOcrLock(async () => {
    let images;
    try {
      images = await renderPages(buffer, password);
    } catch (error) {
      if (error instanceof OcrUnavailableError) throw error;
      if (error?.name === "PasswordException") {
        throw new PdfPasswordRequiredError(
          error?.code === 2 ? "PASSWORD_INVALID" : "PASSWORD_REQUIRED",
        );
      }
      throw new OcrUnavailableError();
    }
    const pageTexts = await recognizeImages(images);
    return {
      pageCount: images.length,
      text: pageTexts.join("\n\n\f\n\n"),
    };
  });
}
