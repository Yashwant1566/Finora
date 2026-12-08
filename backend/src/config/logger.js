import pino from "pino";
import { config, serviceName } from "./env.js";

const transport =
  config.nodeEnv === "development"
    ? pino.transport({
        target: "pino-pretty",
        options: {
          colorize: true,
          translateTime: "SYS:standard",
          ignore: "pid,hostname",
        },
      })
    : undefined;

export const logger = pino(
  {
    level: config.logLevel || "info",
    base: {
      service: serviceName,
      env: config.nodeEnv,
      version: config.version,
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "req.headers['x-internal-service-token']",
        "res.headers['set-cookie']",
      ],
      censor: "[REDACTED]",
    },
  },
  transport,
);
