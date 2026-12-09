import type { VercelRequest, VercelResponse } from "@vercel/node"
import { createClient } from "@supabase/supabase-js"
import fs from "fs"
import path from "path"
import { SITE_URL } from "../src/utils/slugify"

export function escapeHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;")
}

export function getSupabaseClient() {
  const supabaseUrl =
    process.env.VITE_SUPABASE_URL || "https://twstiotnaaglptizaxkm.supabase.co"
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ""

  if (!supabaseKey || supabaseKey.includes("placeholder")) {
    return null
  }

  return createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false },
  })
}

let cachedBaseHtml: string | null = null

export async function loadBaseHtml(req: VercelRequest): Promise<string> {
  if (cachedBaseHtml) return cachedBaseHtml

  const distPath = path.join(process.cwd(), "dist", "index.html")
  const rootPath = path.join(process.cwd(), "index.html")

  for (const filePath of [distPath, rootPath]) {
    if (fs.existsSync(filePath)) {
      try {
        const content = fs.readFileSync(filePath, "utf-8")
        if (content) {
          cachedBaseHtml = content
          return content
        }
      } catch {}
    }
  }

  if (req.headers.host) {
    try {
      const protocol = req.headers["x-forwarded-proto"] || "https"
      const resp = await fetch(`${protocol}://${req.headers.host}/index.html`)
      if (resp.ok) {
        const text = await resp.text()
        if (text) {
          cachedBaseHtml = text
          return text
        }
      }
    } catch {}
  }

  return `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Abaz Mart</title><link rel="canonical" href="${SITE_URL}/" /></head><body><div id="root"></div></body></html>`
}

export interface SeoHeadOptions {
  title: string
  description: string
  canonicalUrl: string
  robots?: string
  ogType?: string
  ogImage?: string
  extraHead?: string
}

export function applySeoHead(baseHtml: string, opts: SeoHeadOptions): string {
  const {
    title,
    description,
    canonicalUrl,
    robots = "index, follow, max-image-preview:large",
    ogType = "website",
    ogImage = "https://images.unsplash.com/photo-1694742971702-3887ed069538?auto=format&fit=crop&w=1200&q=88",
    extraHead = "",
  } = opts

  let rendered = baseHtml

  rendered = rendered.replace(
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtml(title)}</title>`,
  )

  if (/<link[^>]+rel=["']canonical["'][^>]*>/i.test(rendered)) {
    rendered = rendered.replace(
      /<link[^>]+rel=["']canonical["'][^>]*>/i,
      `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
    )
  } else {
    rendered = rendered.replace(
      "</head>",
      `  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />\n  </head>`,
    )
  }

  // Strip existing SEO meta tags that we are replacing per-route
  rendered = rendered.replace(/<meta\s+name=["']description["'][^>]*>/gi, "")
  rendered = rendered.replace(/<meta\s+name=["']robots["'][^>]*>/gi, "")
  rendered = rendered.replace(/<meta\s+property=["']og:type["'][^>]*>/gi, "")
  rendered = rendered.replace(/<meta\s+property=["']og:url["'][^>]*>/gi, "")
  rendered = rendered.replace(/<meta\s+property=["']og:title["'][^>]*>/gi, "")
  rendered = rendered.replace(/<meta\s+property=["']og:description["'][^>]*>/gi, "")
  rendered = rendered.replace(/<meta\s+property=["']og:image["'][^>]*>/gi, "")
  rendered = rendered.replace(/<meta\s+name=["']twitter:title["'][^>]*>/gi, "")
  rendered = rendered.replace(/<meta\s+name=["']twitter:description["'][^>]*>/gi, "")
  rendered = rendered.replace(/<meta\s+name=["']twitter:image["'][^>]*>/gi, "")

  const metaBlock = `
    <meta name="description" content="${escapeHtml(description)}" />
    <meta name="robots" content="${escapeHtml(robots)}" />
    <meta property="og:type" content="${escapeHtml(ogType)}" />
    <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:image" content="${escapeHtml(ogImage)}" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />
    <meta name="twitter:image" content="${escapeHtml(ogImage)}" />
    ${extraHead}
  `

  rendered = rendered.replace("</head>", `${metaBlock}\n  </head>`)
  return rendered
}

export function injectRootHtml(html: string, innerHtml: string): string {
  return html.replace(
    /<div id="root"><\/div>/i,
    `<div id="root">${innerHtml}</div>`,
  )
}

/**
 * Normalizes request pathname (stripping query string and trailing slash except `/`).
 */
export function getCleanPathname(req: VercelRequest): string {
  const rawUrl = req.url || "/"
  const pathname = rawUrl.split("?")[0] || "/"
  if (pathname !== "/" && pathname.endsWith("/")) {
    return pathname.replace(/\/+$/, "") || "/"
  }
  return pathname
}

/**
 * If the request arrived on non-www (`abazmart.co.uk`) or plain HTTP (on non-local hosts),
 * issues a single 301 redirect to https://www.abazmart.co.uk + targetPath.
 */
export function redirectIfNonCanonicalOrigin(
  req: VercelRequest,
  res: VercelResponse,
  targetPath: string,
): boolean {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").toLowerCase()
  const proto = String(req.headers["x-forwarded-proto"] || "https").toLowerCase()
  const isLocal = host.startsWith("localhost") || host.startsWith("127.0.0.1")

  if (!isLocal && (host === "abazmart.co.uk" || proto === "http")) {
    res.setHeader("Location", `${SITE_URL}${targetPath}`)
    res.status(301).end()
    return true
  }
  return false
}
