import type { VercelRequest, VercelResponse } from "@vercel/node"
import {
  getAbsoluteProductUrl,
  getProductUrl,
  SITE_URL,
  slugify,
} from "../src/utils/slugify"
import {
  applySeoHead,
  escapeHtml,
  getCleanPathname,
  getSupabaseClient,
  injectRootHtml,
  loadBaseHtml,
  redirectIfNonCanonicalOrigin,
} from "./_seo-html"

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const rawId = String(req.query.id || "").trim()
  const productId = rawId.replace(/\/+$/, "")

  const supabase = getSupabaseClient()
  let product: any = null

  if (supabase && productId) {
    try {
      const isNumeric = /^\d+$/.test(productId)
      const query = supabase.from("products").select("*").eq("is_active", true)

      let { data, error } = isNumeric
        ? await query.eq("id", Number(productId)).maybeSingle()
        : await query.eq("slug", productId).maybeSingle()

      if (!data && !isNumeric) {
        // 1. Try slug prefix match (handles old slugs without -{id} suffix)
        const prefixRes = await supabase
          .from("products")
          .select("*")
          .eq("is_active", true)
          .ilike("slug", `${productId}%`)
          .maybeSingle()

        if (prefixRes.data) {
          data = prefixRes.data
        } else {
          // 2. Fallback: match against slugified product names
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
    const canonicalUrl = getAbsoluteProductUrl(product)
    const rawPathname = (req.url || "").split("?")[0] || `/product/${rawId}`
    const requestedProductPath = `/product/${rawId}`

    // Single 301 redirect if non-www/http, trailing slash, numeric ID, or old slug without ID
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
    const cleanPath = getCleanPathname(req)
    const notFoundHtml = applySeoHead(baseHtml, {
      title: "Product Not Found | Abaz Mart UK",
      description:
        "This product is no longer available in our boutique catalog at Abaz Mart.",
      canonicalUrl: `${SITE_URL}${cleanPath}`,
      robots: "noindex, follow",
    })
    res.setHeader("Content-Type", "text/html; charset=utf-8")
    res.status(404).send(
      injectRootHtml(
        notFoundHtml,
        `<main style="max-width:720px;margin:64px auto;padding:24px;text-align:center;font-family:sans-serif;"><h1>Product Not Found</h1><p>This product is no longer available in our boutique catalog.</p><a href="/shop">Return to Shop</a></main>`,
      ),
    )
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
  const canonicalUrl = getAbsoluteProductUrl(product)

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
  rendered = injectRootHtml(rendered, preRenderedContent)

  res.status(200).send(rendered)
}
