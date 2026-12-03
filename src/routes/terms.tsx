import { createFileRoute } from "@tanstack/react-router";
import { PageHero } from "@/components/site/SiteChrome";
import { Prose } from "@/components/site/Prose";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Website Terms — WisdomCorp" },
      { name: "description", content: "Terms governing the use of the WisdomCorp website." },
      { property: "og:title", content: "Website Terms — WisdomCorp" },
      { property: "og:description", content: "The terms for using this website." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <>
      <PageHero eyebrow="Legal" title="Website terms" />
      <Prose
        sections={[
          { h: "Using this website", p: ["By using this website you agree to these terms. The website provides general information about WisdomCorp's services. It does not form an offer; project terms are only binding once set out in a signed project agreement."] },
          { h: "Portfolio content", p: ["Projects marked \"Concept Project\" or \"Demo Project\" are demonstrations created by WisdomCorp and do not represent paid client work."] },
          { h: "Intellectual property", p: ["The design, text and code of this website belong to WisdomCorp unless stated otherwise. Please don't copy or reuse them without permission."] },
          { h: "Electronic communications", p: ["Communications through this website are electronic communications in terms of the Electronic Communications and Transactions Act 25 of 2002."] },
          { h: "Liability", p: ["We take care to keep information accurate but cannot guarantee it is always complete or current. To the extent permitted by law, we are not liable for loss arising from reliance on general website information."] },
          { h: "Governing law", p: ["These terms are governed by the laws of the Republic of South Africa."] },
        ]}
      />
    </>
  ),
});
