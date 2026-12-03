import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { btnPrimary, container } from "./ui";

export function FinalCta() {
  return (
    <section className="bg-background py-24 sm:py-32">
      <div className={container}>
        <div className="relative overflow-hidden rounded-3xl bg-hero px-6 py-16 text-center text-navy-foreground sm:px-16 sm:py-24">
          <div className="grid-lines absolute inset-0" aria-hidden />
          <h2 className="relative mx-auto max-w-3xl text-4xl font-semibold leading-tight sm:text-6xl">Your Next Website Starts Here.</h2>
          <p className="relative mx-auto mt-5 max-w-xl text-navy-foreground/70">Tell us about your project and we'll come back to you with a personalised proposal.</p>
          <Link to="/start" search={{}} className={`${btnPrimary} relative mt-10`}>Let's Build Something Great <ArrowRight className="h-4 w-4" /></Link>
        </div>
      </div>
    </section>
  );
}
