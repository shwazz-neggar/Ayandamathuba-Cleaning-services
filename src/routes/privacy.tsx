import { createFileRoute } from "@tanstack/react-router";
import { PageHero } from "@/components/site/SiteChrome";
import { Prose } from "@/components/site/Prose";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Notice — WisdomCorp" },
      { name: "description", content: "How WisdomCorp collects, uses and protects personal information, with POPIA in mind." },
      { property: "og:title", content: "Privacy Notice — WisdomCorp" },
      { property: "og:description", content: "How we handle your personal information." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <>
      <PageHero eyebrow="Legal" title="Privacy notice" intro="This notice explains how WisdomCorp handles personal information, designed with the Protection of Personal Information Act 4 of 2013 (POPIA) in mind." />
      <Prose
        sections={[
          { h: "Who we are", p: ["WisdomCorp is a web development agency operating in South Africa. You can reach us at Wisdommab12@gmail.com. Our registered business details will be published here once confirmed."] },
          { h: "What we collect", p: ["When you submit a project enquiry we collect your name, business name (if any), email address, WhatsApp number, project details and any information you choose to include. When you sign an agreement we record your declared legal name, signature and signing events."] },
          { h: "Why we collect it", p: ["We use this information only to respond to your enquiry, prepare proposals and agreements, deliver your project and keep records required for our agreement with you. We don't sell your personal information or use it for unrelated marketing without your consent."] },
          { h: "How we protect it", p: ["Information is stored with an access-controlled backend. Only authorised WisdomCorp administrators can view enquiry and contract records. No system is perfectly secure, but we take reasonable technical and organisational measures to protect your information."] },
          { h: "How long we keep it", p: ["We keep enquiry information for as long as needed to respond and follow up, and contract records for as long as reasonably required for legal, tax and dispute-resolution purposes."] },
          { h: "Your rights", p: ["You may ask to access, correct or delete your personal information, or object to its processing, by using our personal information request form. You also have the right to lodge a complaint with the Information Regulator of South Africa."] },
          { h: "Changes", p: ["We may update this notice from time to time. The latest version will always be available on this page. This notice does not by itself guarantee legal compliance and will be reviewed by a qualified professional."] },
        ]}
      />
    </>
  ),
});
