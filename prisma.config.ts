import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma", // Ensure this points to your schema file
  datasource: {
    url: env("DATABASE_URL"), // Direct URL property, no 'db' object
  },
});