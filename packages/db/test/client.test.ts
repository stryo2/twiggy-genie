import { expect, it } from "vitest";
import { directUrl } from "../src/client.ts";

it("turns a pooled Neon URL into the direct one, and leaves others alone", () => {
  expect(directUrl("postgresql://u:p%40ss@ep-cool-1-pooler.ap-southeast-1.aws.neon.tech/db?sslmode=require"))
    .toBe("postgresql://u:p%40ss@ep-cool-1.ap-southeast-1.aws.neon.tech/db?sslmode=require");
  expect(directUrl("postgres://u:p@localhost:5432/my-pooler")).toBe("postgres://u:p@localhost:5432/my-pooler");
});
