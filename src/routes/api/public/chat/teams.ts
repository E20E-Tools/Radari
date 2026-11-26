import { createFileRoute } from "@tanstack/react-router";

// Microsoft Teams outgoing webhook (@Radar <name>): signed requests only, answers from radar_items_public, rate limited.
// Off unless the `chat_bot` service and the signing secret are set (docs/CHAT-BOT.md).
export const Route = createFileRoute("/api/public/chat/teams")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleChat } = await import("@/lib/chat-bot.server");
        return handleChat("teams", request);
      },
    },
  },
});
