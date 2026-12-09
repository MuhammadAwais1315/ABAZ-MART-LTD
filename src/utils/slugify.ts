/**
 * Utility functions for generating and handling canonical SEO-friendly product URLs.
 */

export const SITE_URL = "https://www.abazmart.co.uk"

/**
 * Converts a string (such as a product name) into a URL-safe slug.
 * Example: "Hydrating Vitamin C Serum" -> "hydrating-vitamin-c-serum"
 */
export function slugify(text: string): string {
  if (!text) return ""
  return (
    text
      .toString()
      .toLowerCase()
      .trim()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "") // Remove accents/diacritics
      .replace(/&+/g, "and") // Replace '&' with 'and'
      .replace(/[^a-z0-9]+/g, "-") // Replace non-alphanumeric chars with hyphen
      .replace(/^-+|-+$/g, "")
  ) // Trim hyphens from start and end
}

/**
 * Resolves the canonical slug-id for a product.
 * Preserves existing `product.slug` when it already includes a numeric ID suffix (e.g. "...-326536");
 * otherwise appends `-${product.id}` when `product.id` is available.
 */
export function getProductSlug(product: {
  id?: number | string
  slug?: string | null
  name: string
}): string {
  const existing = product.slug?.trim()
  if (existing) {
    if (/-\d+$/.test(existing)) {
      return existing
    }
    return product.id !== undefined && product.id !== null && String(product.id) !== ""
      ? `${existing}-${product.id}`
      : existing
  }
  const base = slugify(product.name)
  if (base && product.id !== undefined && product.id !== null && String(product.id) !== "") {
    return `${base}-${product.id}`
  }
  return base || String(product.id ?? "")
}

/**
 * Returns the canonical storefront path for a given product: `/product/{slug}-{id}`.
 */
export function getProductUrl(product: {
  id?: number | string
  slug?: string | null
  name: string
}): string {
  const slug = getProductSlug(product)
  return `/product/${slug}`
}

/**
 * Returns the absolute canonical URL for a given product on https://www.abazmart.co.uk.
 */
export function getAbsoluteProductUrl(product: {
  id?: number | string
  slug?: string | null
  name: string
}): string {
  return `${SITE_URL}${getProductUrl(product)}`
}
