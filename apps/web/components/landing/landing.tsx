"use client"

import * as React from "react"

import { ScrollEngineProvider } from "@/lib/scroll-engine"
import { useReveals } from "@/components/ui/reveal"
import { Decides } from "@/components/landing/decides"
import { Faq } from "@/components/landing/faq"
import { Hero } from "@/components/landing/hero"
import { Intro } from "@/components/landing/intro"
import { Problem } from "@/components/landing/problem"
import { SiteFooter } from "@/components/landing/site-footer"
import { SiteNav } from "@/components/landing/site-nav"

/**
 * The centred column the page sits in. It is a size container, so the
 * sections inside measure themselves against it (`cqw`) and not against the
 * viewport.
 */
function Page({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-slot="page"
      className="mx-auto max-w-(--page-max) [container-type:inline-size]"
    >
      {children}
    </div>
  )
}

function Landing() {
  useReveals()

  return (
    <ScrollEngineProvider>
      <SiteNav />
      <Page>
        <Hero />
        <Intro />
        <Problem />
        <Decides />
        <Faq />
        <SiteFooter />
      </Page>
    </ScrollEngineProvider>
  )
}

export { Landing }
