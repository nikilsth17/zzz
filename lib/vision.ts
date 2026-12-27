import fs from "node:fs";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { createCanvas } from "@napi-rs/canvas";
import { GoogleGenAI } from "@google/genai";
import sharp from "sharp";
import { z } from "zod";

const sourceSchema = z.enum(["VISION", "OCR", "CALCULATED"]);

/** Models often return a bare value or omit confidence; one such field must not reject the whole bill. */
function fieldSchema<T extends z.ZodType>(
  value: T,
  clean: (raw: unknown) => unknown,
) {
  return z.preprocess(
    (raw) => {
      const field =
        raw && typeof raw === "object"
          ? (raw as Record<string, unknown>)
          : { value: raw };
      return { ...field, value: clean(field.value) };
    },
    z.object({
      value,
      confidence: z.number().min(0).max(1).catch(0.5),
      source: sourceSchema.catch("VISION"),
    }),
  );
}

const latinDigits = (text: string) =>
  text.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));

function textFieldSchema() {
  return fieldSchema(z.string().nullable(), (raw) =>
    raw === undefined || raw === null || raw === "" ? null : String(raw),
  );
}

/** Accepts handwritten forms such as "600/-", "Rs. 1,530" or Nepali digits. */
function numberFieldSchema() {
  return fieldSchema(z.number().nullable(), (raw) => {
    if (typeof raw === "number") return raw;
    if (typeof raw !== "string") return null;
    const match = latinDigits(raw)
      .replace(/,/g, "")
      .match(/\d+(?:\.\d+)?/);
    return match ? Number(match[0]) : null;
  });
}

export const extractionSchema = z.object({
  documentType: z.enum([
    "PRINTED",
    "HANDWRITTEN",
    "MIXED",
    "DIGITAL_PDF",
    "SCANNED_PDF",
    "UNKNOWN",
  ]),
  supplier: z.object({
    name: textFieldSchema().nullable().optional(),
    panNumber: textFieldSchema().nullable().optional(),
    address: textFieldSchema().nullable().optional(),
  }),
  invoice: z.object({
    invoiceNumber: textFieldSchema().nullable().optional(),
    date: textFieldSchema().nullable().optional(),
  }),
  buyer: z
    .object({
      name: textFieldSchema().nullable().optional(),
    })
    .optional(),
  currency: textFieldSchema().nullable().optional(),
  items: z
    .array(
      z.object({
        description: textFieldSchema().nullable().optional(),
        quantity: numberFieldSchema().nullable().optional(),
        unit: textFieldSchema().nullable().optional(),
        unitPrice: numberFieldSchema().nullable().optional(),
        discount: numberFieldSchema().nullable().optional(),
        taxRate: numberFieldSchema().nullable().optional(),
        taxAmount: numberFieldSchema().nullable().optional(),
        amount: numberFieldSchema().nullable().optional(),
      }),
    )
    .max(200),
  totals: z.object({
    subtotal: numberFieldSchema().nullable().optional(),
    discountTotal: numberFieldSchema().nullable().optional(),
    taxableAmount: numberFieldSchema().nullable().optional(),
    nonTaxableAmount: numberFieldSchema().nullable().optional(),
    vatAmount: numberFieldSchema().nullable().optional(),
    otherCharges: numberFieldSchema().nullable().optional(),
    grandTotal: numberFieldSchema().nullable().optional(),
    amountInWords: textFieldSchema().nullable().optional(),
  }),
  warnings: z.array(z.string()).optional().default([]),
});

export type GeminiExtraction = z.infer<typeof extractionSchema>;

export type DocumentClassification = GeminiExtraction["documentType"];

export interface GeminiFailure {
  code:
    | "NOT_CONFIGURED"
    | "QUOTA"
    | "RATE_LIMIT"
    | "NETWORK"
    | "MODEL"
    | "INVALID_RESPONSE"
    | "UNKNOWN";
  message: string;
  retryable: boolean;
}

export type GeminiResult =
  | { ok: true; data: GeminiExtraction; model: string; durationMs: number }
  | { ok: false; error: GeminiFailure; model: string; durationMs: number };

const prompt = `You extract purchase invoice data for an accounting application.
Read Nepali and English text, handwritten text, printed text, and mixed layouts.
Do not invent missing values. Use null for missing or unreadable values.
Never confuse the supplier with a buyer; text under "Sold to", "Buyer", or the Nepali equivalent is the buyer.
Understand M/S, Bill No., Date, Particulars, Qty., Rate, Amount, PAN/VAT, and Bikram Sambat dates.
Preserve uncertain handwritten descriptions verbatim. Empty rate columns stay null unless mathematically calculable.
Extract every line item separately. For totals, read handwritten grand totals independently; never calculate them and present the result as extracted.
For each value include confidence from 0 to 1 and source exactly VISION.
Return only valid JSON matching this shape:
{
  "documentType":"PRINTED|HANDWRITTEN|MIXED|DIGITAL_PDF|SCANNED_PDF|UNKNOWN",
  "supplier":{"name":{"value":null,"confidence":0,"source":"VISION"},"panNumber":null,"address":null},
  "invoice":{"invoiceNumber":null,"date":null},
  "buyer":{"name":null},
  "currency":null,
  "items":[{"description":null,"quantity":null,"unit":null,"unitPrice":null,"discount":null,"taxRate":null,"taxAmount":null,"amount":null}],
  "totals":{"subtotal":null,"discountTotal":null,"taxableAmount":null,"nonTaxableAmount":null,"vatAmount":null,"otherCharges":null,"grandTotal":null,"amountInWords":null},
  "warnings":[]
}
The examples of null show missing fields; genuinely present values must be strings or numbers.
Supporting OCR text may contain errors, so use the document image and OCR only as evidence.`;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function prepareImage(buffer: Buffer): Promise<Buffer> {
  const image = sharp(buffer, { failOn: "none" }).rotate();
  const metadata = await image.metadata();
  const width = metadata.width ?? 0;
  let pipeline = image.normalize().median(1).sharpen({ sigma: 1.1 });
  if (width > 1800) pipeline = pipeline.resize({ width: 1800 });
  return pipeline.jpeg({ quality: 88, mozjpeg: true }).toBuffer();
}

async function renderPdfPages(buffer: Buffer, maxPages = 3): Promise<Buffer[]> {
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true,
  });
  try {
    const pdf = await loadingTask.promise;
    const pages: Buffer[] = [];
    for (
      let pageNumber = 1;
      pageNumber <= Math.min(pdf.numPages, maxPages);
      pageNumber += 1
    ) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1.8 });
      const canvas = createCanvas(
        Math.ceil(viewport.width),
        Math.ceil(viewport.height),
      );
      const context = canvas.getContext("2d");
      await page.render({
        canvas: canvas as unknown as HTMLCanvasElement,
        canvasContext: context as unknown as CanvasRenderingContext2D,
        viewport,
      }).promise;
      pages.push(await prepareImage(canvas.toBuffer("image/png")));
      page.cleanup();
    }
    return pages;
  } finally {
    await loadingTask.destroy();
  }
}

export function classifyGeminiError(error: unknown): GeminiFailure {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  if (lower.includes("api key") || lower.includes("not configured")) {
    return {
      code: "NOT_CONFIGURED",
      message: "Gemini API key is missing or invalid.",
      retryable: false,
    };
  }
  if (lower.includes("quota") || lower.includes("429")) {
    return {
      code: "QUOTA",
      message: "Gemini free-tier quota or rate limit has been exceeded.",
      retryable: false,
    };
  }
  if (/\brate[\s_-]?limit|resource_exhausted/.test(lower)) {
    return {
      code: "RATE_LIMIT",
      message: "Gemini rate limit has been reached.",
      retryable: false,
    };
  }
  if (
    lower.includes("network") ||
    lower.includes("fetch") ||
    lower.includes("timed out")
  ) {
    return {
      code: "NETWORK",
      message: "Gemini could not be reached.",
      retryable: true,
    };
  }
  // Keep the provider's reason (without any key) so the cause shows up on the bill.
  const detail = message
    .replace(/AIza[\w-]+|key=[^&\s"]+/g, "[key]")
    .replace(/\s+/g, " ")
    .slice(0, 250);
  return {
    code: "MODEL",
    message: `Gemini returned a model or provider error: ${detail}`,
    retryable: false,
  };
}

export function classifyDocument(
  mime: string,
  ocrText: string,
  ocrConfidence: number | null,
  pdfMethods: string[] = [],
): DocumentClassification {
  if (mime === "application/pdf") {
    return pdfMethods.includes("pdf-text") ? "DIGITAL_PDF" : "SCANNED_PDF";
  }
  const compact = ocrText.replace(/\s+/g, "");
  if (compact.length >= 180 && (ocrConfidence ?? 0) >= 70) return "PRINTED";
  if (compact.length < 80 && (ocrConfidence ?? 0) < 65) return "HANDWRITTEN";
  if (compact.length < 160) return "MIXED";
  return "UNKNOWN";
}

export async function extractWithGemini(
  filePath: string,
  mime: string,
  ocrText: string,
): Promise<GeminiResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim();
  const started = Date.now();
  if (!apiKey) {
    return {
      ok: false,
      model: model || "not-configured",
      durationMs: Date.now() - started,
      error: {
        code: "NOT_CONFIGURED",
        message: "GEMINI_API_KEY is not configured.",
        retryable: false,
      },
    };
  }
  if (!model) {
    return {
      ok: false,
      model: "not-configured",
      durationMs: Date.now() - started,
      error: {
        code: "NOT_CONFIGURED",
        message: "GEMINI_MODEL is not configured.",
        retryable: false,
      },
    };
  }

  try {
    const source = fs.readFileSync(filePath);
    const images =
      mime === "application/pdf"
        ? await renderPdfPages(source)
        : [await prepareImage(source)];
    const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: 90_000 } });
    let lastError: unknown;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const parts: Array<
          | { text: string }
          | { inlineData: { mimeType: "image/jpeg"; data: string } }
        > = [
          {
            text: `${prompt}\n\nSupporting OCR text (may be incomplete):\n${ocrText.slice(0, 12000)}`,
          },
        ];
        for (const image of images) {
          parts.push({
            inlineData: {
              mimeType: "image/jpeg",
              data: image.toString("base64"),
            },
          });
        }
        const response = await ai.models.generateContent({
          model,
          contents: [{ role: "user", parts }],
          config: { responseMimeType: "application/json" },
        });
        const text = response.text?.trim();
        if (!text) throw new Error("Gemini returned an empty response.");
        const jsonStart = text.indexOf("{");
        const jsonEnd = text.lastIndexOf("}");
        if (jsonStart < 0 || jsonEnd < jsonStart)
          throw new Error("Gemini returned invalid JSON.");
        const parsed = extractionSchema.parse(
          JSON.parse(text.slice(jsonStart, jsonEnd + 1)),
        );
        return {
          ok: true,
          data: parsed,
          model,
          durationMs: Date.now() - started,
        };
      } catch (error) {
        lastError = error;
        if (
          error instanceof z.ZodError ||
          (error instanceof Error && error.message.includes("invalid JSON"))
        ) {
          if (attempt === 0) await sleep(500);
          continue;
        }
        const failure = classifyGeminiError(error);
        if (failure.retryable && attempt === 0) {
          await sleep(750);
          continue;
        }
        return {
          ok: false,
          error: failure,
          model,
          durationMs: Date.now() - started,
        };
      }
    }

    const failure: GeminiFailure = {
      code: "INVALID_RESPONSE",
      message:
        lastError instanceof Error
          ? `Gemini response validation failed: ${lastError.message}`
          : "Gemini response validation failed.",
      retryable: false,
    };
    return {
      ok: false,
      error: failure,
      model,
      durationMs: Date.now() - started,
    };
  } catch (error) {
    return {
      ok: false,
      error: classifyGeminiError(error),
      model,
      durationMs: Date.now() - started,
    };
  }
}
