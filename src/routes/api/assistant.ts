import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/assistant")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { assistantStreamResponse } = await import("@/lib/assistant-api.server");
        return assistantStreamResponse(request);
      },
    },
  },
});
