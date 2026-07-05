const HTTP_METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"] as const;

type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);

const SCHEMA_KEYS = [
  "$ref",
  "type",
  "properties",
  "items",
  "required",
  "additionalProperties",
  "enum",
  "format",
  "nullable",
  "oneOf",
  "anyOf",
  "allOf",
] as const;

function jsonSchema(response: Obj) {
  return obj(obj(obj(response.content)?.["application/json"])?.schema);
}

function normalizeResponseShape(response: Obj) {
  if (typeof response.description !== "string" || !response.description.trim()) {
    response.description = "Response.";
  }

  const directSchema = obj(response.schema);
  const liftedSchema: Obj = directSchema ? { ...directSchema } : {};

  for (const key of SCHEMA_KEYS) {
    if (key in response) {
      liftedSchema[key] = response[key];
      delete response[key];
    }
  }
  delete response.schema;

  if (Object.keys(liftedSchema).length === 0) return;
  const existingSchema = jsonSchema(response);
  if (existingSchema) {
    for (const [key, value] of Object.entries(liftedSchema)) {
      if (key === "properties") {
        const existingProperties = obj(existingSchema.properties);
        const liftedProperties = obj(value);
        if (existingProperties && liftedProperties) {
          for (const [prop, propSchema] of Object.entries(liftedProperties)) {
            if (!(prop in existingProperties)) existingProperties[prop] = propSchema;
          }
          continue;
        }
      }
      if (key === "required" && Array.isArray(existingSchema.required) && Array.isArray(value)) {
        existingSchema.required = [...new Set([...existingSchema.required, ...value])];
        continue;
      }
      if (!(key in existingSchema)) existingSchema[key] = value;
    }
    return;
  }

  response.content = {
    "application/json": {
      schema: liftedSchema,
    },
  };
}

function errorResponse(description: string) {
  return {
    description,
    content: {
      "application/json": {
        schema: {
          type: "object",
          properties: {
            error: { type: "string" },
          },
          required: ["error"],
        },
      },
    },
  };
}

/**
 * The local model is allowed to draft, but the app owns the contract shape.
 * Normalize common model omissions before the official OpenAPI gate runs:
 * direct response schemas become application/json content, and the required
 * failure shapes are filled with generic errors when absent.
 */
export function normalizeDesignedOpenapi<T extends Obj>(doc: T): T {
  const paths = obj(doc.paths);
  if (!paths) return doc;

  for (const rawPathItem of Object.values(paths)) {
    const pathItem = obj(rawPathItem);
    if (!pathItem) continue;

    for (const method of HTTP_METHODS) {
      const op = obj(pathItem[method]);
      if (!op) continue;

      const responses = obj(op.responses);
      if (!responses) continue;

      for (const response of Object.values(responses)) {
        const responseObj = obj(response);
        if (responseObj) normalizeResponseShape(responseObj);
      }

      const codes = Object.keys(responses);
      if (!codes.some((code) => /^4(\d\d|XX)$/i.test(code))) {
        responses["400"] = errorResponse("Bad request.");
      }
      if (!codes.some((code) => /^5(\d\d|XX)$/i.test(code) || code === "default")) {
        responses["500"] = errorResponse("Internal server error.");
      }
    }
  }

  return doc;
}
