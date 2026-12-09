import type { VercelRequest, VercelResponse } from "@vercel/node"
import { createClient } from "@supabase/supabase-js"

const SITE_URL = "https://www.abazmart.co.uk"

function slugify(text: string): string {
  if (!text) return ""
  return text
    .toString()
    .toLowerCase()
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&+/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

function getProductUrl(product: {
  id?: number | string
  slug?: string | null
  name: string
}): string {
  const existing = product.slug?.trim()
  if (existing) {
    if (/-\d+$/.test(existing)) {
      return `/product/${existing}`
    }
    if (
      product.id !== undefined &&
      product.id !== null &&
      String(product.id) !== ""
    ) {
      return `/product/${existing}-${product.id}`
    }
    return `/product/${existing}`
  }
  const base = slugify(product.name)
  if (
    base &&
    product.id !== undefined &&
    product.id !== null &&
    String(product.id) !== ""
  ) {
    return `/product/${base}-${product.id}`
  }
  return `/product/${base || String(product.id ?? "")}`
}

function escapeXml(unsafe: string): string {
  return (unsafe || "").replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case "<":
        return "&lt;"
      case ">":
        return "&gt;"
      case "&":
        return "&amp;"
      case "'":
        return "&apos;"
      case '"':
        return "&quot;"
      default:
        return c
    }
  })
}

export default async function handler(_req: VercelRequest, res: VercelResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*")
  res.setHeader("Content-Type", "application/xml; charset=utf-8")
  res.setHeader(
    "Cache-Control",
    "public, s-maxage=3600, stale-while-revalidate=86400",
  )

  const supabaseUrl =
    process.env.VITE_SUPABASE_URL || "https://twstiotnaaglptizaxkm.supabase.co"
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ""

  let products: Array<{
    id: number
    name: string
    slug?: string | null
    image?: string | null
    updated_at?: string | null
    created_at?: string | null
  }> = []

  if (supabaseKey && !supabaseKey.includes("placeholder")) {
    try {
      const supabase = createClient(supabaseUrl, supabaseKey, {
        auth: { persistSession: false },
      })
      const { data, error } = await supabase
        .from("products")
        .select("id, name, slug, image, updated_at, created_at")
        .eq("is_active", true)
        .order("id", { ascending: false })

      if (!error && data) {
        products = data
      }
    } catch (err) {
      console.warn("Could not fetch products for sitemap:", err)
    }
  }

  const now = new Date().toISOString().split("T")[0]

  const staticUrls = [
    { loc: `${SITE_URL}/`, priority: "1.0", changefreq: "daily" },
    { loc: `${SITE_URL}/shop`, priority: "0.9", changefreq: "daily" },
    { loc: `${SITE_URL}/shipping`, priority: "0.5", changefreq: "monthly" },
    { loc: `${SITE_URL}/returns`, priority: "0.5", changefreq: "monthly" },
    { loc: `${SITE_URL}/privacy`, priority: "0.4", changefreq: "monthly" },
    { loc: `${SITE_URL}/terms`, priority: "0.4", changefreq: "monthly" },
  ]

  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`
  xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n`

  for (const item of staticUrls) {
    xml += `  <url>\n`
    xml += `    <loc>${item.loc}</loc>\n`
    xml += `    <lastmod>${now}</lastmod>\n`
    xml += `    <changefreq>${item.changefreq}</changefreq>\n`
    xml += `    <priority>${item.priority}</priority>\n`
    xml += `  </url>\n`
  }

  for (const prod of products) {
    const productUrl = `${SITE_URL}${getProductUrl(prod)}`
    const lastMod = prod.updated_at
      ? new Date(prod.updated_at).toISOString().split("T")[0]
      : prod.created_at
        ? new Date(prod.created_at).toISOString().split("T")[0]
        : now

    xml += `  <url>\n`
    xml += `    <loc>${escapeXml(productUrl)}</loc>\n`
    xml += `    <lastmod>${lastMod}</lastmod>\n`
    xml += `    <changefreq>daily</changefreq>\n`
    xml += `    <priority>0.8</priority>\n`
    if (prod.image) {
      xml += `    <image:image>\n`
      xml += `      <image:loc>${escapeXml(prod.image)}</image:loc>\n`
      xml += `      <image:title>${escapeXml(prod.name)}</image:title>\n`
      xml += `    </image:image>\n`
    }
    xml += `  </url>\n`
  }

  xml += `</urlset>`

  res.status(200).send(xml)
}
