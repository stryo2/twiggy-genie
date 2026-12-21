import { z } from "zod";

/** MCP fields are snake_case, like the tool names. These helpers derive them, so each shape is defined only once. */
const snake = (key: string) => key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
const camel = (key: string) => key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

function renameKeys(value: unknown, rename: (key: string) => string): unknown {
  if (Array.isArray(value)) return value.map((item) => renameKeys(item, rename));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [rename(key), renameKeys(item, rename)]));
}
export const toSnake = (value: unknown) => renameKeys(value, snake);
export const toCamel = (value: unknown) => renameKeys(value, camel);

const renameField = (schema: z.ZodType): z.ZodType => {
  let renamed: z.ZodType;
  if (schema instanceof z.ZodObject) renamed = snakeSchema(schema);
  else if (schema instanceof z.ZodArray) renamed = z.array(renameField(schema.element as z.ZodType));
  else if (schema instanceof z.ZodNullable) renamed = renameField(schema.unwrap() as z.ZodType).nullable();
  else return schema;
  return schema.description ? renamed.describe(schema.description) : renamed;
};

/** The same object with snake_case keys. Object-level refinements are not carried over; check the original for those. */
export function snakeSchema(schema: z.ZodObject): z.ZodObject {
  return z.strictObject(Object.fromEntries(
    Object.entries(schema.shape).map(([key, field]) => [snake(key), renameField(field as z.ZodType)]),
  ));
}
