import { describe, expect, it } from "vitest";

import { lintOpenapi } from "./openapiLint";
import { normalizeDesignedOpenapi } from "./openapiNormalize";

describe("normalizeDesignedOpenapi", () => {
  it("lifts direct response schemas into application/json content", () => {
    const doc = normalizeDesignedOpenapi({
      openapi: "3.1.0",
      info: { title: "Acceptance", version: "1.0.0" },
      paths: {
        "/acceptance/status": {
          get: {
            operationId: "getAcceptanceStatus",
            summary: "Get acceptance status",
            responses: {
              "200": {
                description: "ok",
                type: "object",
                properties: {
                  ok: { type: "boolean" },
                },
                required: ["ok"],
              },
            },
          },
        },
      },
    });

    const response = doc.paths["/acceptance/status"].get.responses["200"] as Record<string, unknown>;
    expect(response.type).toBeUndefined();
    expect(response.content).toEqual({
      "application/json": {
        schema: {
          type: "object",
          properties: {
            ok: { type: "boolean" },
          },
          required: ["ok"],
        },
      },
    });
  });

  it("adds missing generic 4xx and 5xx response shapes", () => {
    const doc = normalizeDesignedOpenapi({
      openapi: "3.1.0",
      info: { title: "Acceptance", version: "1.0.0" },
      paths: {
        "/acceptance/status": {
          get: {
            operationId: "getAcceptanceStatus",
            summary: "Get acceptance status",
            responses: {
              "200": {
                description: "ok",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: { ok: { type: "boolean" } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    const responses = doc.paths["/acceptance/status"].get.responses;
    expect(responses["400"]).toMatchObject({ description: "Bad request." });
    expect(responses["500"]).toMatchObject({ description: "Internal server error." });
  });

  it("removes stray response-level schema keys when content already exists", () => {
    const doc = normalizeDesignedOpenapi({
      openapi: "3.1.0",
      info: { title: "Acceptance", version: "1.0.0" },
      paths: {
        "/acceptance/status": {
          get: {
            operationId: "getAcceptanceStatus",
            summary: "Get acceptance status",
            responses: {
              "200": {
                description: "ok",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: { ok: { type: "boolean" } },
                    },
                  },
                },
                properties: {
                  summary: { type: "string" },
                },
                required: ["ok", "summary"],
              },
            },
          },
        },
      },
    });

    const response = doc.paths["/acceptance/status"].get.responses["200"] as Record<string, unknown>;
    const schema = (
      response.content as Record<string, { schema: { required?: string[]; properties: Record<string, unknown> } }>
    )["application/json"].schema;
    expect(response.properties).toBeUndefined();
    expect(response.required).toBeUndefined();
    expect(schema.required).toEqual(["ok", "summary"]);
    expect(schema.properties.summary).toEqual({ type: "string" });
  });

  it("normalizes common model output into a passing OpenAPI document", async () => {
    const doc = normalizeDesignedOpenapi({
      openapi: "3.1.0",
      info: { title: "Acceptance", version: "1.0.0" },
      paths: {
        "/acceptance/status": {
          get: {
            operationId: "getAcceptanceStatus",
            summary: "Get acceptance status",
            parameters: [
              {
                name: "runId",
                in: "query",
                required: true,
                schema: { type: "string" },
              },
            ],
            responses: {
              "200": {
                type: "object",
                properties: {
                  ok: { type: "boolean" },
                  summary: { type: "string" },
                },
                required: ["ok", "summary"],
              },
            },
          },
        },
      },
    });

    const lint = await lintOpenapi(doc);
    expect(lint.ok).toBe(true);
    expect(lint.summary).toMatchObject({ errors: 0, operations: 1, version: "3.1" });
  });
});
