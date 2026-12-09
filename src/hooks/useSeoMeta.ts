import { useEffect } from "react"
import { SITE_URL } from "../utils/slugify"

export interface SeoMetaOptions {
  title: string
  description: string
  canonicalPath: string
  robots?: string
  ogType?: string
  ogImage?: string
  jsonLd?: Record<string, unknown> | null
}

function upsertMeta(attr: "name" | "property", key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement("meta")
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute("content", content)
}

function upsertCanonical(href: string) {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (!link) {
    link = document.createElement("link")
    link.setAttribute("rel", "canonical")
    document.head.appendChild(link)
  }
  link.setAttribute("href", href)
}

/**
 * Updates document title, meta description, robots, canonical link, Open Graph tags,
 * and optional page-level JSON-LD structured data on client-side navigation.
 */
export function useSeoMeta({
  title,
  description,
  canonicalPath,
  robots = "index, follow, max-image-preview:large",
  ogType = "website",
  ogImage,
  jsonLd,
}: SeoMetaOptions) {
  const serializedJsonLd = jsonLd ? JSON.stringify(jsonLd) : ""

  useEffect(() => {
    const normalizedPath =
      canonicalPath === "/"
        ? "/"
        : canonicalPath.startsWith("/")
          ? canonicalPath.replace(/\/+$/, "")
          : `/${canonicalPath.replace(/\/+$/, "")}`
    const canonicalUrl = `${SITE_URL}${normalizedPath}`

    document.title = title
    upsertMeta("name", "description", description)
    upsertMeta("name", "robots", robots)
    upsertCanonical(canonicalUrl)

    upsertMeta("property", "og:type", ogType)
    upsertMeta("property", "og:url", canonicalUrl)
    upsertMeta("property", "og:title", title)
    upsertMeta("property", "og:description", description)
    if (ogImage) {
      upsertMeta("property", "og:image", ogImage)
      upsertMeta("name", "twitter:image", ogImage)
    }
    upsertMeta("name", "twitter:title", title)
    upsertMeta("name", "twitter:description", description)

    const scriptId = "abaz-page-jsonld"
    const existingScript = document.getElementById(scriptId)
    if (serializedJsonLd) {
      const script = existingScript || document.createElement("script")
      script.id = scriptId
      script.setAttribute("type", "application/ld+json")
      script.textContent = serializedJsonLd
      if (!existingScript) {
        document.head.appendChild(script)
      }
    } else if (existingScript) {
      existingScript.remove()
    }

    return () => {
      const s = document.getElementById(scriptId)
      if (s && serializedJsonLd) {
        s.remove()
      }
    }
  }, [title, description, canonicalPath, robots, ogType, ogImage, serializedJsonLd])
}
