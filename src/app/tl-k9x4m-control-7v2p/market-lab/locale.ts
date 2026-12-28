import type { SectionId } from "./sections";

export type Translate = (fr: string, ar: string) => string;

export const arabicSection: Record<SectionId, [string, string]> = {
  china: ["الصين والإشارات المبكرة", "تابع المنتجات والأفكار الإعلانية ومؤشرات الإقبال المبكرة في الصين."],
  spy: ["رصد الأسواق والحملات", "قارن نتائج البحث والحملات الإعلانية حسب السوق وسجّل الأدلة المتاحة."],
  temu: ["تيمو والتجارة السريعة", "تابع أسعار الكتالوج ومؤشرات الإقبال وإمكانات التجميع والدفع عند الاستلام."],
  traffic: ["الزيارات وتداخل الجمهور", "قارن تقديرات الزيارات والقنوات وتداخل الجمهور ضمن فترات متماثلة."],
  verifier: ["التحقق من البيع دون مخزون", "وثّق إمكان البيع دون مخزون والدفع عند الاستلام في المغرب وآجال التوصيل."],
  persona: ["رصد منافسي إنستغرام", "تابع الحسابات والوسوم والريلز ووتيرة النشر والتفاعل، واستخرج فرضيات عن شرائح الجمهور."],
  sourcing: ["البحث عن مورّدي علي بابا", "قارن عروض الموردين والحد الأدنى للطلب وتكاليف الوحدة بالدرهم المغربي."],
};

const fieldNames: Record<string, string> = {
  subject: "الموضوع", niche: "المجال", customNiche: "مجال مخصص", traction: "الإقبال والفترة", format: "الصيغة أو الزاوية",
  signal: "إشارة مبكرة", market: "السوق", country: "بلد الرصد", pixels: "إشارات التتبع", redirects: "إشارات إعادة التوجيه",
  clones: "إشارات النسخ", evidence: "الأدلة", price: "السعر", velocity: "سرعة المبيعات والفترة", bundleFit: "إمكان التجميع",
  codFit: "الدفع عند الاستلام", saturation: "التشبع", period: "الفترة", visits: "الزيارات المقدرة", trend: "اتجاه الزيارات",
  channels: "القنوات وحصصها", comparedDomain: "النطاق المقارن", overlap: "تداخل الجمهور (%)", stack: "التقنيات",
  kind: "نوع الرابط", url: "الرابط", status: "الحالة", stock: "إمكان البيع دون مخزون", delivery: "الآجال والشروط",
  profile: "الملف والاحتياجات", accounts: "الحسابات والوسوم", hooks: "الافتتاحيات المرصودة", objections: "الاعتراضات والتعليقات",
  gaps: "فجوات المحتوى", supplier: "المورّد", moq: "الحد الأدنى للطلب (وحدة)", weight: "الوزن (غ/وحدة)",
  sale: "سعر البيع المستهدف (درهم)", buffer: "احتياطي المرتجعات (درهم/وحدة)", costs: "تكاليف أخرى (درهم/وحدة)",
  frequency: "وتيرة النشر المرصودة (منشور/أسبوع)", metrics: "التفاعل المرصود", publishedAt: "تاريخ النشر",
};

const optionNames: Record<string, string> = {
  "Beauty & Skincare": "الجمال والعناية بالبشرة", "General E-comm": "التجارة الإلكترونية العامة", Custom: "مخصص",
  Observé: "مرصود", "Absent dans le relevé": "غائب في الرصد", Indéterminé: "غير محدد", Faible: "ضعيف", Moyen: "متوسط", Fort: "قوي",
  "Image URL": "رابط صورة", "Product URL": "رابط منتج", Nouveau: "جديد", "En hausse": "في ارتفاع", Brûlé: "مستنفد", Saturé: "مشبع",
};

export function fieldLabel(t: Translate, key: string, label: string) {
  return t(label, fieldNames[key] ?? label);
}

export function optionLabel(t: Translate, value: string) {
  return t(value, optionNames[value] ?? value);
}

export function message(t: Translate, code?: string, detail?: string) {
  switch (code) {
    case "research_config": return t("Connexion Supabase Research absente ou non isolée.", "اتصال قاعدة بيانات الأبحاث غير مهيأ أو غير مستقل.");
    case "migration_required": return t("Appliquez la migration Module 2 sur Supabase Research.", "طبّق ترحيل الوحدة الثانية على قاعدة بيانات الأبحاث.");
    case "invalid_record": return t(detail ?? "Relevé invalide.", "تحقق من الحقول المطلوبة وقيمها.");
    case "invalid_payload": return t("Données invalides. Vérifiez leur format et leur taille.", "البيانات غير صالحة. تحقق من صياغتها وحجمها.");
    case "payload_too_large": return t("Fichier trop volumineux.", "الملف كبير جدًا.");
    case "conflict": return t("Relevé modifié, supprimé ou déjà enregistré. Actualisez la liste.", "تم تعديل السجل أو حذفه أو حفظه مسبقًا. حدّث القائمة.");
    case "forbidden": return t("Droits insuffisants ou session expirée.", "الصلاحيات غير كافية أو انتهت جلسة الدخول.");
    case "run_conflict": return t("Un scan est déjà en cours ou a déjà été lancé pour ce créneau.", "جارٍ مسح آخر أو سبق تشغيل المسح في هذه الفترة.");
    case "expired": return t("Le scan a expiré.", "انتهت مهلة المسح.");
    case "no_adapter": return t("Aucun connecteur de scan configuré pour cet onglet.", "لا يوجد موصّل مسح مهيّأ لهذا القسم.");
    case "quota":
    case "rate_limit": return t("Limite de requêtes atteinte. Réessayez dans un instant.", "تم بلوغ حد الطلبات. أعد المحاولة بعد قليل.");
    case "provider_error": return t("La source a refusé la requête ou n’a pas répondu.", "رفض المصدر الطلب أو لم يستجب.");
    case "invalid_provider_data": return t("La source a renvoyé des relevés invalides.", "أعاد المصدر سجلات غير صالحة.");
    case "partial_markets": return t("Certains pays n’ont pas répondu.", "لم تصل نتائج من بعض البلدان.");
    case "ai_unconfigured": return t("Clé Gemini manquante.", "مفتاح Gemini غير مهيّأ.");
    case "ai_failed": return t("Gemini n’a pas fourni de fiche exploitable.", "لم يُرجع Gemini بطاقة صالحة.");
    default: return t(detail && detail !== code ? detail : "Opération indisponible. Réessayez.", "تعذّر تنفيذ العملية. أعد المحاولة.");
  }
}
