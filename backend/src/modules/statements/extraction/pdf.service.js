import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

const require = createRequire(import.meta.url);
const pdfjsRoot = dirname(require.resolve("pdfjs-dist/package.json"));
const directoryUrl = (name) => `${pathToFileURL(join(pdfjsRoot, name)).href}/`;
const standardFontDataUrl = directoryUrl("standard_fonts");
const cMapUrl = directoryUrl("cmaps");
const wasmUrl = directoryUrl("wasm");

const LOAD_TIMEOUT_MS = 20_000;
const EXTRACT_TIMEOUT_MS = 60_000;
export const MAX_PDF_PAGES = 70;

export class PdfPasswordRequiredError extends Error {
  constructor(code = "PASSWORD_REQUIRED") {
    super(
      code === "PASSWORD_INVALID"
        ? "The statement password is incorrect."
        : "This statement is password protected.",
    );
    this.name = "PdfPasswordRequiredError";
    this.code = code;
  }
}

export class InvalidPdfError extends Error {
  constructor(message = "The file is not a readable PDF statement.", code = "INVALID_PDF") {
    super(message);
    this.name = "InvalidPdfError";
    this.code = code;
  }
}

function withTimeout(promise, timeoutMs, onTimeout) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_resolve, reject) => {
      timer = setTimeout(() => {
        onTimeout?.();
        reject(new InvalidPdfError("PDF processing timed out.", "PDF_TIMEOUT"));
      }, timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
}

function documentOptions(data, password) {
  return {
    data: new Uint8Array(data),
    ...(password ? { password } : {}),
    standardFontDataUrl,
    cMapUrl,
    cMapPacked: true,
    wasmUrl,
    useSystemFonts: false,
    isEvalSupported: false,
    disableFontFace: true,
    useWorkerFetch: false,
    verbosity: 0,
  };
}

function mapPdfError(error) {
  if (error instanceof PdfPasswordRequiredError || error instanceof InvalidPdfError) {
    return error;
  }
  if (error?.name === "PasswordException") {
    return new PdfPasswordRequiredError(
      error?.code === 2 ? "PASSWORD_INVALID" : "PASSWORD_REQUIRED",
    );
  }
  if (error?.name === "InvalidPDFException") {
    return new InvalidPdfError("The PDF structure is invalid or damaged.");
  }
  // Deliberately avoid surfacing parser internals: they can include statement
  // text or file paths.
  return new InvalidPdfError("The PDF could not be read.");
}

function destroyDocument(document) {
  const task = document?.loadingTask ?? document;
  return task?.destroy?.().catch?.(() => {}) ?? Promise.resolve();
}

async function openDocument(buffer, password) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new InvalidPdfError("The uploaded file is empty.");
  }

  const loadingTask = pdfjs.getDocument(documentOptions(buffer, password));
  try {
    const document = await withTimeout(
      loadingTask.promise,
      LOAD_TIMEOUT_MS,
      () => {
        void loadingTask.destroy();
      },
    );
    if (document.numPages < 1) {
      await destroyDocument(document);
      throw new InvalidPdfError("The PDF has no pages.");
    }
    if (document.numPages > MAX_PDF_PAGES) {
      await destroyDocument(document);
      throw new InvalidPdfError(
        `Statements above ${MAX_PDF_PAGES} pages are not supported.`,
        "PDF_TOO_MANY_PAGES",
      );
    }
    return document;
  } catch (error) {
    await loadingTask.destroy().catch(() => {});
    throw mapPdfError(error);
  }
}

/**
 * Cheap validation and encryption check used before a file is persisted.
 * Password matching is validated only when a password is supplied.
 */
export async function inspectPdf(buffer) {
  const { encrypted, pageCount } = await detectPdfEncryption(buffer);
  return { encrypted, pageCount };
}

export async function verifyPdfPassword(buffer, password) {
  const document = await openDocument(buffer, password);
  try {
    return { pageCount: document.numPages };
  } finally {
    await destroyDocument(document);
  }
}

export async function detectPdfEncryption(buffer) {
  try {
    const document = await openDocument(buffer);
    const pageCount = document.numPages;
    await destroyDocument(document);
    return { encrypted: false, pageCount };
  } catch (error) {
    if (error instanceof PdfPasswordRequiredError) {
      return { encrypted: true, pageCount: null };
    }
    throw error;
  }
}

function buildLines(items) {
  const positioned = items
    .filter((item) => typeof item?.str === "string" && item.str.length > 0)
    .map((item) => {
      const transform = item.transform ?? [];
      return {
        str: item.str,
        x: Number(transform[4] ?? 0),
        y: Number(transform[5] ?? 0),
        width: Number(item.width ?? item.str.length * 5),
      };
    })
    .filter((item) => Number.isFinite(item.x) && Number.isFinite(item.y));

  positioned.sort((left, right) => right.y - left.y || left.x - right.x);

  const lines = [];
  for (const item of positioned) {
    const last = lines.at(-1);
    if (last && Math.abs(last.y - item.y) <= 2.5) {
      last.items.push(item);
    } else {
      lines.push({ y: item.y, items: [item] });
    }
  }

  return lines
    .map((line) => {
      line.items.sort((left, right) => left.x - right.x);
      return {
        y: line.y,
        text: line.items
          .map((item) => item.str)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim(),
        items: line.items,
      };
    })
    .filter((line) => line.text.length > 0);
}

/**
 * Extracts a positioned text layout. Digital statements preserve x positions so
 * the parser can map amounts to debit/credit/balance columns. Scanned pages
 * produce almost no characters and trigger the OCR fallback.
 */
export async function extractPdfLayout(buffer, { password } = {}) {
  const document = await openDocument(buffer, password);
  try {
    const pages = [];
    let characters = 0;

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await withTimeout(
        page.getTextContent(),
        EXTRACT_TIMEOUT_MS,
        () => {
          void destroyDocument(document);
        },
      );
      const lines = buildLines(content.items);
      const pageCharacters = lines.reduce((sum, line) => sum + line.text.length, 0);
      characters += pageCharacters;
      pages.push({
        pageNumber,
        width: page.view?.[2] ?? null,
        height: page.view?.[3] ?? null,
        lines,
        characters: pageCharacters,
      });
    }

    return {
      pageCount: document.numPages,
      pages,
      characters,
      hasTextLayer: characters >= 40,
    };
  } catch (error) {
    throw mapPdfError(error);
  } finally {
    await destroyDocument(document).catch(() => {});
  }
}
