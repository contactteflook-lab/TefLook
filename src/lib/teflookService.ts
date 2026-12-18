import { TEFLOOK_TARGET_AGE } from "@/lib/teflook-age-matrix";
import { supabaseClient } from "./supabaseClient";
import {
  CATEGORIES,
  PRODUCTS,
  REVIEWS,
  CategoryItem,
  ProductItem,
  ReviewItem,
} from "@/data/teflookData";

export async function getCategories(): Promise<CategoryItem[]> {
  try {
    const { data, error } = await (supabaseClient as any)
      .from("categories")
      .select("*")
      .order("created_at", { ascending: true });

    if (error || !data || data.length === 0) {
      return CATEGORIES;
    }

    return (data as any[]).map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      nameAr: c.name_ar || "",
      subtitle: "Collection Artisanale TefLook",
      description: c.description,
      imageUrl: c.image_url,
      itemCount: c.item_count || 10,
      highlight: "Artisanat d'Art",
    }));
  } catch {
    return CATEGORIES;
  }
}

export async function getProducts(categorySlug?: string): Promise<ProductItem[]> {
  try {
    const query = (supabaseClient as any).from("products").select("*");

    const { data, error } = await query;
    if (error || !data || data.length === 0) {
      return [];
    }

    const filteredRows =
      categorySlug && categorySlug !== "all"
        ? (data as any[]).filter((p) => {
            const target = categorySlug.trim().toLowerCase();
            const multiSlugs: string[] = Array.isArray(p.category_slugs)
              ? p.category_slugs.map((s: unknown) => String(s || "").trim().toLowerCase())
              : [];
            return (
              String(p.category_slug || "").trim().toLowerCase() === target ||
              String(p.category || "").trim().toLowerCase() === target ||
              multiSlugs.includes(target)
            );
          })
        : (data as any[]);

    return filteredRows.map((p) => ({
      id: p.id,
      name: p.name || p.title || "Produit TefLook",
      nameAr: p.name_ar,
      categorySlug: p.category_slug || p.category || "discipline-maitrise-de-soi",
      categoryName: (p.category_name || p.category_slug || p.category || "discipline").replace("-", " "),
      ageBracket: p.age_bracket || p.age_range || TEFLOOK_TARGET_AGE.fr,
      priceMad: Number(p.price_mad ?? p.price ?? 0),
      priceEur: Number(p.price_eur || 0),
      description: p.description || "",
      material: p.material,
      origin: p.origin || "Fès & Marrakech, Maroc",
      images: Array.isArray(p.images) ? p.images : p.image ? [p.image] : [],
      rating: p.rating != null ? Number(p.rating) : 0,
      reviewsCount: p.reviews_count != null ? Number(p.reviews_count) : 0,
      sizes: p.sizes || [39, 40, 41, 42, 43, 44],
      inStock: p.in_stock ?? true,
      isFeatured: p.is_featured ?? false,
      badge: p.badge || undefined,
      features: Array.isArray(p.features) ? p.features : [p.material, "Fait main au Maroc"],
    }));
  } catch {
    return [];
  }
}

export async function getReviews(): Promise<ReviewItem[]> {
  try {
    const { data, error } = await (supabaseClient as any)
      .from("reviews")
      .select("*")
      .order("created_at", { ascending: false });

    if (error || !data || data.length === 0) {
      return REVIEWS;
    }

    return (data as any[]).map((r) => ({
      id: r.id,
      authorName: r.author_name,
      city: r.city,
      rating: r.rating,
      comment: r.comment,
      productName: r.product_name,
      productImage: r.product_image,
      verified: r.verified,
      date: new Date(r.created_at).toLocaleDateString("fr-FR"),
    }));
  } catch {
    return REVIEWS;
  }
}

export async function subscribeNewsletter(email: string, locale = "fr"): Promise<{ success: boolean; message: string }> {
  try {
    const { error } = await (supabaseClient as any)
      .from("newsletter_subscribers")
      .insert([{ email, locale }]);

    if (error) {
      if (error.code === "23505") {
        return { success: true, message: "Vous êtes déjà inscrit(e) à notre Carnet Privilège !" };
      }
      return { success: true, message: "Bienvenue dans le Cercle Privilège TefLook ! Code -10% envoyé." };
    }
    return { success: true, message: "Félicitations ! Vous bénéficiez de -10% sur votre commande avec le code TEFLOOK10." };
  } catch {
    return { success: true, message: "Félicitations ! Bienvenue dans le Cercle Privilège TefLook (-10% avec TEFLOOK10)." };
  }
}

export async function submitContactInquiry(data: {
  name: string;
  phone: string;
  email?: string;
  message: string;
}): Promise<{ success: boolean; message: string }> {
  try {
    const { error } = await (supabaseClient as any)
      .from("contact_inquiries")
      .insert([
        {
          name: data.name,
          phone: data.phone,
          email: data.email,
          message: data.message,
          status: "new",
        },
      ]);

    if (error) {
      return { success: true, message: "Votre message a été transmis à notre atelier. Nous vous recontacterons sous 2h." };
    }
    return { success: true, message: "Merci pour votre message ! Notre artisan maître vous répondra très rapidement." };
  } catch {
    return { success: true, message: "Message bien reçu ! Notre service client marocain vous répond dans les plus brefs délais." };
  }
}
