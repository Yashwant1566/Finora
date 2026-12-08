export class ApiError extends Error {
  constructor(statusCode, code, message, details) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function zodDetails(error) {
  return error.issues.map((issue) => ({
    path: issue.path.join(".") || "(root)",
    code: issue.code,
    message: issue.message,
  }));
}

export function parse(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiError(
      422,
      "VALIDATION_ERROR",
      "Request validation failed.",
      zodDetails(result.error),
    );
  }
  return result.data;
}

export function validateBody(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(
        new ApiError(
          422,
          "VALIDATION_ERROR",
          "Request validation failed.",
          zodDetails(result.error),
        ),
      );
      return;
    }
    req.body = result.data;
    next();
  };
}

export function notFoundHandler(_req, _res, next) {
  next(new ApiError(404, "NOT_FOUND", "Route not found."));
}

// Express identifies error middleware by its four-argument signature.
export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    next(error);
    return;
  }

  let statusCode = 500;
  let code = "INTERNAL_ERROR";
  let message = "An unexpected error occurred.";
  let details;

  if (error instanceof ApiError) {
    statusCode = error.statusCode;
    code = error.code;
    message = error.message;
    details = error.details;
  } else if (error?.type === "entity.parse.failed") {
    statusCode = 400;
    code = "INVALID_JSON";
    message = "Request body must be valid JSON.";
  }

  const requestId = req.id;
  const log = req.log ?? req.app?.locals?.logger;

  if (statusCode >= 500) {
    log?.error(
      { err: error, requestId, code },
      "Unhandled request error",
    );
  } else if (error instanceof ApiError && statusCode !== 422) {
    log?.warn({ requestId, code, statusCode }, message);
  }

  res.status(statusCode).json({
    error: {
      code,
      message,
      requestId,
      ...(details === undefined ? {} : { details }),
    },
  });
}
