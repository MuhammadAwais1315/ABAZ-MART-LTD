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
    extraHead?: string
  },
): string {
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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const rawId = String(req.query.id || "").trim()
  const productId = rawId.replace(/\/+$/, "")

  const supabaseUrl =
    process.env.VITE_SUPABASE_URL || "https://twstiotnaaglptizaxkm.supabase.co"
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ""

  let product: any = null

  if (supabaseKey && !supabaseKey.includes("placeholder") && productId) {
    try {
      const supabase = createClient(supabaseUrl, supabaseKey, {
        auth: { persistSession: false },
      })

      const isNumeric = /^\d+$/.test(productId)
      const query = supabase.from("products").select("*").eq("is_active", true)

      let { data, error } = isNumeric
        ? await query.eq("id", Number(productId)).maybeSingle()
        : await query.eq("slug", productId).maybeSingle()

      if (!data && !isNumeric) {
        const prefixRes = await supabase
          .from("products")
          .select("*")
          .eq("is_active", true)
          .ilike("slug", `${productId}%`)
          .maybeSingle()

        if (prefixRes.data) {
          data = prefixRes.data
        } else {
          const { data: allActive } = await supabase
            .from("products")
            .select("id, name, slug")
            .eq("is_active", true)

          if (allActive && allActive.length > 0) {
            const cleanTarget = productId.toLowerCase().trim()
            const matched = allActive.find((p: any) => {
              if (p.slug && p.slug.toLowerCase() === cleanTarget) return true
              const genSlug = slugify(p.name)
              if (genSlug === cleanTarget) return true
              if (
                cleanTarget.startsWith(genSlug) ||
                genSlug.startsWith(cleanTarget)
              )
                return true

              const targetWords = cleanTarget
                .split("-")
                .filter((w: string) => w.length > 2)
              const nameWords = genSlug
                .split("-")
                .filter((w: string) => w.length > 2)
              const common = targetWords.filter((w: string) =>
                nameWords.includes(w),
              )
              return common.length >= Math.min(3, nameWords.length)
            })

            if (matched) {
              const fullMatch = await supabase
                .from("products")
                .select("*")
                .eq("id", matched.id)
                .maybeSingle()
              if (fullMatch.data) {
                data = fullMatch.data
              }
            }
          }
        }
      }

      if (!error && data) {
        product = data
      }
    } catch (dbErr) {
      console.warn("Could not load product from database:", dbErr)
    }
  }

  if (product) {
    const canonicalPath = getProductUrl(product)
    const canonicalUrl = `${SITE_URL}${canonicalPath}`
    const rawPathname = (req.url || "").split("?")[0] || `/product/${rawId}`
    const requestedProductPath = `/product/${rawId}`

    if (redirectIfNonCanonicalOrigin(req, res, canonicalPath)) {
      return
    }
    if (
      rawPathname.endsWith("/") ||
      requestedProductPath !== canonicalPath
    ) {
      res.setHeader("Location", canonicalUrl)
      res.setHeader(
        "Cache-Control",
        "public, s-maxage=3600, stale-while-revalidate=86400",
      )
      res.status(301).end()
      return
    }
  }

  const baseHtml = await loadBaseHtml(req)

  if (!product) {
    const cleanPath = `/product/${productId}`
    const notFoundHtml = applySeoHead(baseHtml, {
      title: "Product Not Found | Abaz Mart UK",
      description:
        "This product is no longer available in our boutique catalog at Abaz Mart.",
      canonicalUrl: `${SITE_URL}${cleanPath}`,
      robots: "noindex, follow",
    }).replace(
      /<div id="root"><\/div>/i,
      `<div id="root"><main style="max-width:720px;margin:64px auto;padding:24px;text-align:center;font-family:sans-serif;"><h1>Product Not Found</h1><p>This product is no longer available in our boutique catalog.</p><a href="/shop">Return to Shop</a></main></div>`,
    )
    res.setHeader("Content-Type", "text/html; charset=utf-8")
    res.status(404).send(notFoundHtml)
    return
  }

  res.setHeader("Access-Control-Allow-Origin", "*")
  res.setHeader("Content-Type", "text/html; charset=utf-8")
  res.setHeader(
    "Cache-Control",
    "public, s-maxage=60, stale-while-revalidate=300",
  )

  const productName = product.name || "Luxury Skincare Product"
  const productBrand = product.brand || "Abaz Mart"
  const productPrice = Number(product.price) || 0
  const productStock = Number(product.stock) || 0
  const isAvailable = productStock > 0
  const productCategory = product.category_name || "Skincare"
  const productSku = product.sku || String(product.id)
  const productImg =
    product.image ||
    "https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?auto=format&fit=crop&w=800&q=80"
  const productDesc =
    product.description ||
    `Discover ${productName} by ${productBrand} at Abaz Mart. Premium luxury skincare delivered with tracked UK shipping.`
  const howToUse = product.how_to_use || ""
  const ingredients = product.ingredients || ""

  const pageTitle = `${productName} · £${productPrice.toFixed(2)} | Abaz Mart UK`
  const canonicalUrl = `${SITE_URL}${getProductUrl(product)}`

  const schemaLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: productName,
    image: [productImg],
    description: productDesc,
    sku: productSku,
    brand: {
      "@type": "Brand",
      name: productBrand,
    },
    category: productCategory,
    offers: {
      "@type": "Offer",
      url: canonicalUrl,
      priceCurrency: "GBP",
      price: productPrice.toFixed(2),
      priceValidUntil: "2027-12-31",
      availability: isAvailable
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
      seller: {
        "@type": "Organization",
        name: "Abaz Mart Ltd",
        url: SITE_URL,
      },
    },
  }

  const productExtraHead = `
    <meta property="product:price:amount" content="${productPrice.toFixed(2)}" />
    <meta property="product:price:currency" content="GBP" />
    <meta property="product:availability" content="${isAvailable ? "in stock" : "out of stock"}" />
    <meta property="product:brand" content="${escapeHtml(productBrand)}" />
    <script type="application/ld+json">
${JSON.stringify(schemaLd, null, 2)}
    </script>
  `

  const preRenderedContent = `
    <main class="product-server-render" style="max-width: 1200px; margin: 0 auto; padding: 40px 20px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #2b2024;">
      <header style="margin-bottom: 24px; padding-bottom: 16px; border-bottom: 1px solid #efe4e7;">
        <a href="/" style="display: inline-block; text-decoration: none;" aria-label="Abaz Mart">
          <img src="${SITE_URL}/logo-horizontal.png" alt="Abaz Mart" style="height: 38px; width: auto; max-width: 180px; display: block;" />
        </a>
      </header>
      <nav aria-label="Breadcrumb" style="font-size: 13px; color: #7a686f; margin-bottom: 16px;">
        <a href="/" style="color: #7a686f; text-decoration: none;">Home</a> /
        <a href="/shop" style="color: #7a686f; text-decoration: none;">Shop</a> /
        <a href="/shop?category=${encodeURIComponent(productCategory)}" style="color: #7a686f; text-decoration: none;">${escapeHtml(productCategory)}</a> /
        <span style="color: #2b2024; font-weight: 500;">${escapeHtml(productName)}</span>
      </nav>

      <article style="display: flex; flex-wrap: wrap; gap: 48px; align-items: flex-start;">
        <div style="flex: 1 1 420px; max-width: 520px; display: flex; align-items: center; justify-content: center; background: #ffffff; border-radius: 16px; border: 1px solid #efe4e7; box-shadow: 0 4px 24px rgba(43,32,36,0.04); min-height: 480px; padding: 24px;">
          <img
            src="${escapeHtml(productImg)}"
            alt="${escapeHtml(productName)}"
            style="max-width: 100%; max-height: 480px; width: auto; height: auto; object-fit: contain;"
          />
        </div>

        <div style="flex: 1 1 440px;">
          <div style="font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.5px; color: #b83b5e; margin: 0 0 8px 0;">
            ${escapeHtml(productBrand)}
          </div>

          <h1 style="font-size: 26px; font-weight: 700; line-height: 1.35; margin: 0 0 16px 0; color: #2b2024; font-family: 'Playfair Display', Georgia, serif;">
            ${escapeHtml(productName)}
          </h1>

          <div style="font-size: 26px; font-weight: 700; color: #2b2024; margin-bottom: 12px;">
            £${productPrice.toFixed(2)}
          </div>

          <div style="display: inline-block; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 600; margin-bottom: 24px; ${
            isAvailable
              ? "background-color: #ecfdf5; color: #047857; border: 1px solid #a7f3d0;"
              : "background-color: #fff1f2; color: #be123c; border: 1px solid #fecdd3;"
          }">
            ${
              isAvailable
                ? `In Stock (${productStock} units available)`
                : "Currently Out of Stock"
            }
          </div>

          <div style="font-size: 14.5px; line-height: 1.7; color: #5a4b51; margin-bottom: 28px;">
            <h2 style="font-size: 15px; font-weight: 700; color: #2b2024; margin: 0 0 8px 0;">Product Description</h2>
            <div style="margin: 0; white-space: pre-wrap;">${escapeHtml(productDesc)}</div>
          </div>

          ${
            howToUse
              ? `<div style="background-color: #faf6f7; border: 1px solid #eadfe2; border-radius: 12px; padding: 18px 20px; margin-bottom: 20px;">
                  <h3 style="margin: 0 0 6px 0; font-size: 13.5px; font-weight: 700; color: #b83b5e; text-transform: uppercase; letter-spacing: 0.5px;">
                    How to Use &amp; Key Claims
                  </h3>
                  <p style="margin: 0; font-size: 13px; line-height: 1.6; color: #4a3a40;">${escapeHtml(howToUse)}</p>
                </div>`
              : ""
          }

          ${
            ingredients
              ? `<div style="background-color: #faf6f7; border: 1px solid #eadfe2; border-radius: 12px; padding: 18px 20px; margin-bottom: 24px;">
                  <h3 style="margin: 0 0 6px 0; font-size: 13.5px; font-weight: 700; color: #b83b5e; text-transform: uppercase; letter-spacing: 0.5px;">
                    Key Ingredients
                  </h3>
                  <p style="margin: 0; font-size: 12px; line-height: 1.6; color: #615056;">${escapeHtml(ingredients)}</p>
                </div>`
              : ""
          }

          <div style="border-top: 1px solid #efe4e7; padding-top: 18px; font-size: 12px; color: #7a686f; line-height: 1.6;">
            <p style="margin: 0 0 4px 0;"><strong>ABAZ MART LTD</strong> · Registered in England &amp; Wales (Company No. 17094173)</p>
            <p style="margin: 0 0 4px 0;">Office 951, 60 Tottenham Court Road, London W1T 2EW, United Kingdom</p>
            <p style="margin: 0;">Contact: <a href="mailto:care@abazmart.co.uk" style="color: #b83b5e;">care@abazmart.co.uk</a> · +4402034322415 · Tracked UK Delivery</p>
          </div>
        </div>
      </article>
    </main>
  `

  let rendered = applySeoHead(baseHtml, {
    title: pageTitle,
    description: productDesc,
    canonicalUrl,
    robots: "index, follow, max-image-preview:large",
    ogType: "product",
    ogImage: productImg,
    extraHead: productExtraHead,
  })
  rendered = rendered.replace(
    /<div id="root"><\/div>/i,
    `<div id="root">${preRenderedContent}</div>`,
  )

  res.status(200).send(rendered)
}
