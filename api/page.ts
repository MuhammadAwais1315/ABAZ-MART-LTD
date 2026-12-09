import type { VercelRequest, VercelResponse } from "@vercel/node"
import { createClient } from "@supabase/supabase-js"
import fs from "fs"
import path from "path"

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

function escapeHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;")
}

let cachedBaseHtml: string | null = null

async function loadBaseHtml(req: VercelRequest): Promise<string> {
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

function applySeoHead(
  baseHtml: string,
  opts: {
    title: string
    description: string
    canonicalUrl: string
    robots?: string
    ogType?: string
    ogImage?: string
  },
): string {
  const {
    title,
    description,
    canonicalUrl,
    robots = "index, follow, max-image-preview:large",
    ogType = "website",
    ogImage = "https://images.unsplash.com/photo-1694742971702-3887ed069538?auto=format&fit=crop&w=1200&q=88",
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
  `

  return rendered.replace("</head>", `${metaBlock}\n  </head>`)
}

function redirectIfNonCanonicalOrigin(
  req: VercelRequest,
  res: VercelResponse,
  targetPath: string,
): boolean {
  const host = String(
    req.headers["x-forwarded-host"] || req.headers.host || "",
  ).toLowerCase()
  const proto = String(req.headers["x-forwarded-proto"] || "https").toLowerCase()
  const isLocal = host.startsWith("localhost") || host.startsWith("127.0.0.1")

  if (!isLocal && (host === "abazmart.co.uk" || proto === "http")) {
    res.setHeader("Location", `${SITE_URL}${targetPath}`)
    res.status(301).end()
    return true
  }
  return false
}

interface StaticPageMeta {
  title: string
  description: string
  robots: string
  heading: string
  intro: string
}

const STATIC_PAGE_META: Record<string, StaticPageMeta> = {
  "/": {
    title: "Abaz Mart · Luxury Skincare, Fragrance & Beauty UK",
    description:
      "Shop authentic luxury skincare, Korean beauty, and signature fragrances at Abaz Mart Ltd. Free UK tracked shipping on orders over £50.",
    robots: "index, follow, max-image-preview:large",
    heading: "Glow Naturally, Every Day",
    intro:
      "Discover authentic luxury skincare, K-beauty essentials, and signature fragrances delivered across the UK.",
  },
  "/shop": {
    title: "Shop All Skincare, Fragrance & Beauty | Abaz Mart UK",
    description:
      "Browse our full collection of authentic skincare, fragrances, and beauty essentials at Abaz Mart UK. Tracked UK delivery.",
    robots: "index, follow, max-image-preview:large",
    heading: "Shop All Products",
    intro:
      "Explore our complete curated catalog of authentic skincare, fragrances, and beauty essentials.",
  },
  "/shipping": {
    title: "Shipping & Delivery Policy | Abaz Mart UK",
    description:
      "UK tracked shipping rates, dispatch times, and free delivery over £50 at Abaz Mart Ltd.",
    robots: "index, follow, max-image-preview:large",
    heading: "Shipping & Delivery Policy",
    intro:
      "Fast, tracked UK delivery via Royal Mail and Evri. Free shipping on qualifying orders over £50.",
  },
  "/returns": {
    title: "Refund & Returns Policy | Abaz Mart UK",
    description:
      "30-day return window and hassle-free refunds compliant with UK Consumer Rights at Abaz Mart Ltd.",
    robots: "index, follow, max-image-preview:large",
    heading: "Refund & Returns Policy",
    intro:
      "30-day return window for eligible items, compliant with UK Consumer Rights.",
  },
  "/privacy": {
    title: "Privacy Policy | Abaz Mart UK",
    description:
      "Read how Abaz Mart Ltd protects your personal data under UK GDPR and the Data Protection Act 2018.",
    robots: "index, follow, max-image-preview:large",
    heading: "Privacy Policy",
    intro:
      "How Abaz Mart Ltd collects, uses, and protects your personal information under UK GDPR.",
  },
  "/terms": {
    title: "Terms & Conditions | Abaz Mart UK",
    description:
      "Terms and conditions governing purchases from Abaz Mart Ltd under the laws of England and Wales.",
    robots: "index, follow, max-image-preview:large",
    heading: "Terms & Conditions",
    intro:
      "Terms and conditions for shopping with Abaz Mart Ltd, registered in England & Wales.",
  },
  "/cart": {
    title: "Shopping Bag | Abaz Mart UK",
    description: "Review items in your Abaz Mart shopping bag.",
    robots: "noindex, follow",
    heading: "Your Shopping Bag",
    intro: "Review your selected items and proceed to secure UK checkout.",
  },
  "/login": {
    title: "Sign In | Abaz Mart UK",
    description: "Sign in to your Abaz Mart account.",
    robots: "noindex, follow",
    heading: "Sign In",
    intro: "Access your Abaz Mart orders, wishlist, and saved addresses.",
  },
  "/register": {
    title: "Create Account | Abaz Mart UK",
    description: "Create an Abaz Mart customer account.",
    robots: "noindex, follow",
    heading: "Create Your Account",
    intro: "Join Abaz Mart for faster checkout and order tracking.",
  },
  "/forgot-password": {
    title: "Reset Password | Abaz Mart UK",
    description: "Reset your Abaz Mart account password.",
    robots: "noindex, follow",
    heading: "Reset Password",
    intro: "Enter your email address to receive password reset instructions.",
  },
  "/checkout": {
    title: "Checkout | Abaz Mart UK",
    description: "Complete your order securely at Abaz Mart UK.",
    robots: "noindex, follow",
    heading: "Secure Checkout",
    intro: "Complete your Abaz Mart order with encrypted Stripe payment.",
  },
  "/account": {
    title: "My Account | Abaz Mart UK",
    description: "Manage your Abaz Mart account, orders, and wishlist.",
    robots: "noindex, follow",
    heading: "My Account",
    intro: "Manage your profile, orders, and wishlist.",
  },
}

function renderProductLinksHtml(
  products: Array<{
    id: number
    name: string
    slug?: string | null
    brand?: string | null
    price?: number | null
    image?: string | null
  }>,
): string {
  if (!products.length) return ""
  return `<ul style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:20px;list-style:none;padding:0;margin:24px 0;">
    ${products
      .map((p) => {
        const href = getProductUrl(p)
        const price = Number(p.price || 0).toFixed(2)
        return `<li style="border:1px solid #efe4e7;border-radius:12px;padding:16px;background:#fff;">
          <a href="${escapeHtml(href)}" style="text-decoration:none;color:#2b2024;display:block;">
            ${p.image ? `<img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" style="width:100%;height:180px;object-fit:contain;margin-bottom:10px;" />` : ""}
            ${p.brand ? `<div style="font-size:11px;text-transform:uppercase;color:#b83b5e;font-weight:700;">${escapeHtml(p.brand)}</div>` : ""}
            <div style="font-weight:600;margin:4px 0;">${escapeHtml(p.name)}</div>
            <div style="font-weight:700;">£${price}</div>
          </a>
        </li>`
      })
      .join("\n")}
  </ul>`
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const rawPathname = (req.url || "/").split("?")[0] || "/"
  const cleanPath =
    rawPathname !== "/" && rawPathname.endsWith("/")
      ? rawPathname.replace(/\/+$/, "") || "/"
      : rawPathname

  if (redirectIfNonCanonicalOrigin(req, res, cleanPath)) {
    return
  }

  if (rawPathname !== "/" && rawPathname.endsWith("/")) {
    res.setHeader("Location", `${SITE_URL}${cleanPath}`)
    res.setHeader(
      "Cache-Control",
      "public, s-maxage=3600, stale-while-revalidate=86400",
    )
    res.status(301).end()
    return
  }

  const meta = STATIC_PAGE_META[cleanPath]
  const isKnownRoute = Boolean(meta)
  const pageMeta: StaticPageMeta = meta || {
    title: "Page Not Found | Abaz Mart UK",
    description: "The requested page could not be found at Abaz Mart UK.",
    robots: "noindex, follow",
    heading: "Page Not Found",
    intro: "We could not find the page you were looking for.",
  }

  let catalog: Array<{
    id: number
    name: string
    slug?: string | null
    brand?: string | null
    price?: number | null
    image?: string | null
  }> = []

  if (cleanPath === "/" || cleanPath === "/shop") {
    const supabaseUrl =
      process.env.VITE_SUPABASE_URL || "https://twstiotnaaglptizaxkm.supabase.co"
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ""
    if (supabaseKey && !supabaseKey.includes("placeholder")) {
      try {
        const supabase = createClient(supabaseUrl, supabaseKey, {
          auth: { persistSession: false },
        })
        const { data } = await supabase
          .from("products")
          .select("id, name, slug, brand, price, image")
          .eq("is_active", true)
          .order("id", { ascending: false })
        if (data) {
          catalog = data
        }
      } catch (err) {
        console.warn("Could not fetch products for SSR page:", err)
      }
    }
  }

  const baseHtml = await loadBaseHtml(req)
  const canonicalUrl = `${SITE_URL}${cleanPath}`

  let rendered = applySeoHead(baseHtml, {
    title: pageMeta.title,
    description: pageMeta.description,
    canonicalUrl,
    robots: pageMeta.robots,
  })

  const navHtml = `
    <header style="margin-bottom:24px;padding-bottom:16px;border-bottom:1px solid #efe4e7;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
      <a href="/" style="font-weight:700;font-size:20px;color:#2b2024;text-decoration:none;">Abaz Mart</a>
      <nav aria-label="Main navigation" style="display:flex;gap:16px;font-size:14px;">
        <a href="/" style="color:#2b2024;text-decoration:none;">Home</a>
        <a href="/shop" style="color:#2b2024;text-decoration:none;">Shop</a>
        <a href="/shipping" style="color:#2b2024;text-decoration:none;">Shipping</a>
        <a href="/returns" style="color:#2b2024;text-decoration:none;">Returns</a>
      </nav>
    </header>
  `

  let bodyInner = ""
  if (cleanPath === "/") {
    const featured = catalog.slice(0, 8)
    bodyInner = `
      <main style="max-width:1200px;margin:0 auto;padding:32px 20px;font-family:sans-serif;color:#2b2024;">
        ${navHtml}
        <section>
          <h1>${escapeHtml(pageMeta.heading)}</h1>
          <p>${escapeHtml(pageMeta.intro)}</p>
          <p><a href="/shop" style="display:inline-block;padding:10px 18px;background:#b83b5e;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;">Shop All Products</a></p>
        </section>
        <section>
          <h2>Featured Products</h2>
          ${renderProductLinksHtml(featured)}
        </section>
      </main>
    `
  } else if (cleanPath === "/shop") {
    bodyInner = `
      <main style="max-width:1200px;margin:0 auto;padding:32px 20px;font-family:sans-serif;color:#2b2024;">
        ${navHtml}
        <h1>${escapeHtml(pageMeta.heading)}</h1>
        <p>${escapeHtml(pageMeta.intro)}</p>
        ${renderProductLinksHtml(catalog)}
      </main>
    `
  } else {
    bodyInner = `
      <main style="max-width:960px;margin:0 auto;padding:32px 20px;font-family:sans-serif;color:#2b2024;">
        ${navHtml}
        <h1>${escapeHtml(pageMeta.heading)}</h1>
        <p>${escapeHtml(pageMeta.intro)}</p>
        <p><a href="/shop" style="color:#b83b5e;">Browse all products in our Shop</a></p>
      </main>
    `
  }

  rendered = rendered.replace(
    /<div id="root"><\/div>/i,
    `<div id="root">${bodyInner}</div>`,
  )

  res.setHeader("Content-Type", "text/html; charset=utf-8")
  res.setHeader(
    "Cache-Control",
    cleanPath === "/" || cleanPath === "/shop"
      ? "public, s-maxage=60, stale-while-revalidate=300"
      : "public, s-maxage=300, stale-while-revalidate=3600",
  )
  res.status(isKnownRoute ? 200 : 404).send(rendered)
}
