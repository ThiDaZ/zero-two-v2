import "server-only";
import { isValidTimeZone } from "@zt/core";

/** Days on the Usage page are counted in this zone (Gemini's daily quota resets at midnight Pacific). */
export const USAGE_TIME_ZONE =
  process.env.ADMIN_TIMEZONE && isValidTimeZone(process.env.ADMIN_TIMEZONE) ? process.env.ADMIN_TIMEZONE : "Asia/Colombo";
