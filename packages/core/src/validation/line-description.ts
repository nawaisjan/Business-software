import { z } from "zod";

/** The longest note a bill line takes (the screens' box stops there too). */
export const LINE_DESCRIPTION_MAX = 200;

/** A note on one line of a sale or purchase ("Red, 1 year warranty"). */
export const lineDescriptionSchema = z
  .string()
  .trim()
  .max(LINE_DESCRIPTION_MAX, `Keep the description under ${LINE_DESCRIPTION_MAX} characters`)
  .optional();
