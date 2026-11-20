const response = (description: string, schema: object = { type: "object" }) => ({
  description,
  content: { "application/json": { schema } },
});
const parameter = (name: string, schema: object, description: string) => ({
  name,
  in: "query",
  description,
  schema,
});
const security = [{}, { apiKey: [] }];
const errors = {
  "400": response("Invalid query"),
  "401": response("Invalid, expired, revoked, or insufficient-scope API key"),
  "503": response("Service unavailable"),
};
export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "Technology Radar Read API",
    version: "1.0.0",
    description:
      "Public sanitized radar data. Optional read-scoped rk_ bearer keys raise per_page from 100 to 500. Keys are shown once and managed by administrators. English only: since 2026-11-18 records no longer include the Arabic fields nameAr, descriptionAr or rationaleAr.",
  },
  components: {
    securitySchemes: { apiKey: { type: "http", scheme: "bearer", bearerFormat: "rk_ API key" } },
  },
  paths: {
    "/api/public/v1/technologies": {
      get: {
        summary: "List and search technologies",
        security,
        parameters: [
          parameter(
            "ring",
            { type: "string", enum: ["adopt", "trial", "assess", "hold"] },
            "Filter by ring",
          ),
          parameter("quadrant", { type: "string" }, "Filter by quadrant"),
          parameter(
            "q",
            { type: "string", maxLength: 200 },
            "Case-insensitive technology name search",
          ),
          parameter("page", { type: "integer", minimum: 1, default: 1 }, "Page number"),
          parameter(
            "per_page",
            { type: "integer", minimum: 1, maximum: 500, default: 25 },
            "Maximum 100 anonymously; 500 with a read key",
          ),
        ],
        responses: {
          "200": response("Paginated public technologies", {
            type: "object",
            required: ["data", "page", "per_page", "total"],
            properties: {
              data: { type: "array", items: { type: "object" } },
              page: { type: "integer" },
              per_page: { type: "integer" },
              total: { type: "integer" },
            },
          }),
          ...errors,
        },
      },
    },
    "/api/public/v1/technologies/{id}": {
      get: {
        summary: "Get a public technology",
        security,
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": response("Public technology in data"),
          "404": response("Technology not found"),
          ...errors,
        },
      },
    },
    "/api/public/v1/openapi.json": {
      get: {
        summary: "Download OpenAPI 3.1 specification",
        security,
        responses: { "200": response("OpenAPI document"), ...errors },
      },
    },
  },
};
