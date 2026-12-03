import sntcraftPreview from "@/assets/sntcraft-preview.webp.asset.json";
import kilimanjaroArtwork from "@/assets/kilimanjaro-concept.jpg.asset.json";

export type Service = {
  slug: string;
  title: string;
  short: string;
  description: string;
  includes: string[];
  suitableFor: string;
};

export const SERVICES: Service[] = [
  {
    slug: "business-website",
    title: "Business Website Development",
    short: "A complete, multi-page website that presents your business with clarity and credibility.",
    description:
      "We plan, design and build a professional website around your services, your customers and the actions you want them to take — from first impression to enquiry.",
    includes: ["Custom design direction", "Multiple content pages", "Responsive build for every device", "Contact and enquiry forms", "Basic on-page SEO setup", "Launch support"],
    suitableFor: "Established businesses and growing companies that need a credible, complete online presence.",
  },
  {
    slug: "website-redesign",
    title: "Website Redesign",
    short: "Modernise an outdated website without losing what already works.",
    description:
      "We review your current site, keep the content and structure that serves you, and rebuild the rest with a modern design and a faster, mobile-first experience.",
    includes: ["Review of your existing site", "Refreshed visual design", "Restructured navigation", "Content migration", "Mobile-first rebuild", "Redirects for existing pages"],
    suitableFor: "Businesses whose website looks dated, is hard to update or doesn't work well on phones.",
  },
  {
    slug: "landing-page",
    title: "Landing Page Development",
    short: "A focused, single-purpose page built around one clear action.",
    description:
      "Ideal for launches, campaigns and single offers. We craft a persuasive page structure with a strong headline, clear benefits and a single call to action.",
    includes: ["Conversion-focused layout", "Copy structure guidance", "Lead capture form", "Fast-loading build", "Analytics-ready setup"],
    suitableFor: "Product launches, events, campaigns and businesses testing a new offer.",
  },
  {
    slug: "portfolio-website",
    title: "Portfolio Websites",
    short: "Show your work beautifully — designed to let the work speak.",
    description:
      "Gallery-led layouts for creatives and professionals, with project pages that present your best work in a calm, premium setting.",
    includes: ["Project gallery layouts", "Individual project pages", "About and contact pages", "Image optimisation", "Easy-to-update structure"],
    suitableFor: "Photographers, designers, architects, artists, consultants and freelancers.",
  },
  {
    slug: "small-business-website",
    title: "Small Business Websites",
    short: "A practical, professional website for businesses getting started online.",
    description:
      "Everything a small business needs to be found and contacted: clear services, location and hours, WhatsApp contact and a site that loads quickly on any phone.",
    includes: ["Compact page structure", "WhatsApp and call buttons", "Google Maps integration", "Mobile-first design", "Simple enquiry form"],
    suitableFor: "Local service providers, salons, trades, restaurants and new ventures.",
  },
  {
    slug: "maintenance",
    title: "Website Maintenance and Updates",
    short: "Ongoing care so your website stays current, secure and working.",
    description:
      "We handle content updates, small improvements and routine checks so you can focus on running your business. Scope and response times are agreed in writing.",
    includes: ["Content and image updates", "Routine checks", "Minor design improvements", "Backup coordination", "Agreed monthly hours"],
    suitableFor: "Any business that wants a reliable partner to keep their site up to date.",
  },
];

export type PortfolioProject = {
  slug: string;
  name: string;
  industry: string;
  description: string;
  services: string[];
  tech: string[];
  status: "Concept Project" | "Demo Project" | "Live Website";
  image?: string;
  imageAlt?: string;
  previewLabel?: string;
  externalUrl?: string;
  externalLabel?: string;
  palette: [string, string]; // semantic class names for the mockup
  headline: string;
};

/** Owner-supplied work first; illustrative demo projects remain labelled. */
export const PORTFOLIO: PortfolioProject[] = [
  {
    slug: "sntcraft",
    name: "SNT Bespoke Furniture",
    industry: "Furniture & skills training",
    description: "A website presenting bespoke furniture, workshop training and direct WhatsApp enquiries. A work-led layout connects the furniture gallery with course information and applications.",
    services: ["Business Website", "Work gallery", "WhatsApp enquiries"],
    tech: ["Custom build", "Responsive website"],
    status: "Live Website",
    palette: ["bg-navy", "bg-primary"],
    headline: "Furniture built by hand. Skills built for life.",
    image: sntcraftPreview.url,
    imageAlt: "SNT Bespoke Furniture website showing its headline and workshop introduction",
    previewLabel: "Website preview",
    externalUrl: "https://sntcraft.com",
    externalLabel: "Visit live website",
  },
  {
    slug: "kilimanjaro-herb",
    name: "Kilimanjaro Herb",
    industry: "Local business · independent concept",
    description: "An independent website concept exploring botanical imagery, clear business information and simple visit and contact journeys. This is an unofficial demonstration, not an endorsed business website.",
    services: ["Small Business Website", "Brand presentation"],
    tech: ["React", "TypeScript", "Tailwind CSS"],
    status: "Concept Project",
    palette: ["bg-navy", "bg-electric"],
    headline: "A local business, thoughtfully presented.",
    image: kilimanjaroArtwork.url,
    imageAlt: "Original illustrative botanical artwork used in the Kilimanjaro Herb website concept, not a photograph of the business",
    previewLabel: "Original concept artwork · not venue photography",
  },
  {
    slug: "pulse-physio",
    name: "Pulse Physiotherapy",
    industry: "Healthcare",
    description: "A small-business site concept with services, practitioner profiles, WhatsApp booking and clinic location details.",
    services: ["Small Business Website"],
    tech: ["React", "Maps integration"],
    status: "Demo Project",
    palette: ["bg-primary", "bg-electric"],
    headline: "Move better. Feel better.",
  },
];

export const PROCESS = [
  { title: "Tell us about your project", text: "Share your goals, timeline and requirements through our enquiry form." },
  { title: "Receive your quotation and proposal", text: "We review your needs and prepare a clear, itemised proposal." },
  { title: "Review and sign your agreement", text: "Read the full agreement online and sign electronically when you're ready." },
  { title: "Begin your project", text: "Once the agreed deposit is received, design and development begin." },
  { title: "Review the website", text: "You review progress and request changes within the agreed revisions." },
  { title: "Approve the final delivery", text: "You approve the finished website and we complete the handover." },
];
