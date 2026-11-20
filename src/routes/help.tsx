import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { PageHeading } from "@/components/PageHeading";

/** Plain-language answers for everyone using the radar (admins also have /manage/help). */
const FAQ: {
  group: string;
  items: { q: string; a: string; link?: { to: string; text: string } }[];
}[] = [
  {
    group: "The radar",
    items: [
      {
        q: "What is the Technology Radar?",
        a: "A shared map of the technologies the company uses or is considering, and how strongly each one is recommended. It helps teams choose consistently and avoid technologies the company is moving away from.",
        link: { to: "/", text: "Open the radar" },
      },
      {
        q: "What do the four rings mean?",
        a: "Adopt: the proven default — use it. Trial: use it on real projects while risk is managed. Assess: worth exploring, not yet for production. Hold: avoid for new work; existing use should plan a move.",
      },
      {
        q: "What are the sections (quadrants)?",
        a: "Groups of similar technologies, such as platforms, tools, data and AI, and security. Each technology sits in one section and one ring.",
      },
      {
        q: "How do I find a technology quickly?",
        a: "Press Ctrl K (Cmd K on Mac) anywhere and type a name. You can also ask in plain language, for example “tools for streaming data”, and choose Ask AI.",
        link: { to: "/technologies", text: "Browse all technologies" },
      },
    ],
  },
  {
    group: "Requests and decisions",
    items: [
      {
        q: "How do I propose a new technology or a ring change?",
        a: "Open Requests → New request, choose the type, fill in the details and send. You can check your request with AI before sending so nothing is missing.",
        link: { to: "/requests", text: "Go to Requests" },
      },
      {
        q: "What happens after I send a request?",
        a: "An administrator reviews it. They may approve it, approve it with changes, return it to you with a list of missing information, reject it with a reason, or send it to the governance committee. You are notified at each step.",
      },
      {
        q: "My request was returned — what do I do?",
        a: "Open the request: the missing items are listed at the top. Edit the request or reply in the conversation, and it goes back to review.",
      },
      {
        q: "Where can I see committee decisions?",
        a: "The public decision log lists every decision with its outcome and whether it has reached the radar.",
        link: { to: "/decisions", text: "Open the decision log" },
      },
    ],
  },
  {
    group: "Archy and AI",
    items: [
      {
        q: "What can Archy do?",
        a: "Answer questions about the radar (“which tools are in Adopt?”), and prepare changes when you choose “Change the radar”. Editors confirm and the change is saved under their own permissions; everyone else gets a ready-made request.",
      },
      {
        q: "Does AI change anything on its own?",
        a: "No. Every AI result is a suggestion. Nothing is saved until a person confirms it on the normal screens, and your permissions still apply.",
      },
    ],
  },
  {
    group: "Staying informed",
    items: [
      {
        q: "How do I follow a technology?",
        a: "Press Follow on its page. You are notified when it moves, is reviewed or a decision is made about it, and “What's new for me” summarises the changes.",
        link: { to: "/notifications", text: "Notification settings" },
      },
      {
        q: "What is the “What's new” strip under the menu?",
        a: "Recent additions and moves, committee decisions and reviews due soon. Hide it with ×; it comes back when something new happens.",
      },
    ],
  },
];

export const Route = createFileRoute("/help")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "Questions & answers — Tech Radar" },
      {
        name: "description",
        content:
          "What the radar rings mean, how to request a change, how decisions are made and what Archy can do.",
      },
    ],
  }),
  component: HelpFaq,
});

function HelpFaq() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <PageHeading>Questions & answers</PageHeading>
      <p className="mt-2 text-base text-muted-foreground">
        Short answers about the radar, requests, decisions and Archy.
      </p>
      <div className="mt-8 space-y-8">
        {FAQ.map((g) => (
          <section key={g.group} aria-labelledby={`faq-${g.group}`}>
            <h2 id={`faq-${g.group}`} className="mb-3 font-display text-lg font-semibold">
              {g.group}
            </h2>
            <div className="divide-y divide-border rounded-xl border border-border bg-card">
              {g.items.map((it) => (
                <details key={it.q} className="group px-4 py-3">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-medium text-card-foreground">
                    {it.q}
                    <ChevronDown
                      className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                      aria-hidden
                    />
                  </summary>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{it.a}</p>
                  {it.link && (
                    <Link
                      to={it.link.to as "/"}
                      className="mt-2 inline-block text-sm font-medium text-primary hover:underline"
                    >
                      {it.link.text}
                    </Link>
                  )}
                </details>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
