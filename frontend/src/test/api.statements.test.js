import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, clearAuthState } from "../lib/api.js";

const originalFetch = globalThis.fetch;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fileResponse() {
  return new Response("%PDF-1.7 fixture", {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": 'attachment; filename="january-statement.pdf"',
    },
  });
}

beforeEach(() => {
  globalThis.fetch = vi.fn();
  clearAuthState();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearAuthState();
  vi.restoreAllMocks();
});

describe("statement API", () => {
  it("uploads a PDF as multipart without setting a content-type header", async () => {
    globalThis.fetch.mockResolvedValue(
      jsonResponse({ statement: { id: "statement-1" } }, 201),
    );
    const file = new File(["%PDF-1.7"], "statement.pdf", {
      type: "application/pdf",
    });

    const result = await api.uploadStatement(file, "pdf-secret");

    expect(result.statement.id).toBe("statement-1");
    const [url, init] = globalThis.fetch.mock.calls[0];
    expect(url).toBe("/api/v1/statements");
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(FormData);
    const sentFile = init.body.get("file");
    expect(sentFile.name).toBe("statement.pdf");
    expect(sentFile.type).toBe("application/pdf");
    expect(sentFile.size).toBe(file.size);
    expect(init.body.get("password")).toBe("pdf-secret");
    expect(init.headers["content-type"]).toBeUndefined();
    expect(init.headers.accept).toBe("application/json");
  });

  it("omits the password field when no password is supplied", async () => {
    globalThis.fetch.mockResolvedValue(
      jsonResponse({ statement: { id: "statement-2" } }, 201),
    );
    const file = new File(["%PDF-1.7"], "statement.pdf", {
      type: "application/pdf",
    });

    await api.uploadStatement(file);

    const [, init] = globalThis.fetch.mock.calls[0];
    expect(init.body.has("password")).toBe(false);
  });

  it("downloads the owner's original PDF with the access token", async () => {
    globalThis.fetch
      .mockResolvedValueOnce(
        jsonResponse({
          accessToken: "access-token-1",
          csrfToken: "csrf-token-1",
          user: { id: "user-1" },
        }),
      )
      .mockResolvedValueOnce(fileResponse());

    await api.login({ email: "user@example.com", password: "password" });
    const downloaded = await api.downloadStatement("statement-1");

    const [url, init] = globalThis.fetch.mock.calls[1];
    expect(url).toBe("/api/v1/statements/statement-1/file");
    expect(init.headers.authorization).toBe("Bearer access-token-1");
    expect(init.headers.accept).toBe("application/pdf");
    expect(downloaded.fileName).toBe("january-statement.pdf");
    expect(downloaded.blob).toBeInstanceOf(Blob);
  });

  it("surfaces the backend error when the file has expired", async () => {
    globalThis.fetch.mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: "STATEMENT_FILE_EXPIRED",
            message: "The original PDF has been deleted.",
          },
        },
        410,
      ),
    );

    await expect(api.downloadStatement("statement-1")).rejects.toMatchObject({
      status: 410,
      code: "STATEMENT_FILE_EXPIRED",
      message: "The original PDF has been deleted.",
    });
  });
});
