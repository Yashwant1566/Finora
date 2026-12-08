import multer from "multer";
import { config } from "../../config/env.js";
import { ApiError } from "../../middleware/error.js";

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "application/x-pdf",
  "application/octet-stream",
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.statement.maxFileBytes,
    files: 1,
    fields: 2,
    fieldSize: 1024,
    parts: 4,
  },
  fileFilter(_req, file, callback) {
    if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
      callback(null, true);
      return;
    }
    callback(
      new ApiError(
        415,
        "STATEMENT_UNSUPPORTED_TYPE",
        "Only PDF bank statements are supported.",
      ),
    );
  },
});

export function uploadStatementFile(req, res, next) {
  upload.single("file")(req, res, (error) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof ApiError) {
      next(error);
      return;
    }
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        next(
          new ApiError(
            413,
            "STATEMENT_FILE_TOO_LARGE",
            `Statements must be ${config.statement.maxFileMb} MB or smaller.`,
          ),
        );
        return;
      }
      next(
        new ApiError(
          422,
          "STATEMENT_UPLOAD_INVALID",
          "The upload must contain exactly one PDF file.",
        ),
      );
      return;
    }
    next(
      new ApiError(
        400,
        "STATEMENT_UPLOAD_FAILED",
        "The statement upload could not be processed.",
      ),
    );
  });
}
