import { productTrustBadges, type LayoutLocale } from "@/lib/product-layout";
import styles from "./product-trust-bar.module.css";

const badgePaths = {
  truck: "M3 16V6.5A1.5 1.5 0 0 1 4.5 5H14v11m0-8h3.5L21 12v4h-2m-4 0H9m-4 0H3m6 1a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm10 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  shield: "M12 2.5 20 6v5c0 4.8-3 8.1-8 10.5C7 19.1 4 15.8 4 11V6l8-3.5Zm-3.5 9.2 2.4 2.4 4.6-4.6",
  rotate: "M3 4.5V10h5.5M3.5 9.5a8.5 8.5 0 1 1 .7 8.1M9 12.5l2.1 2.1 4-4",
};

export function ProductTrustBar({ locale }: { locale: LayoutLocale }) {
  return (
    <div className={styles.bar} lang={locale} dir={locale === "ar" ? "rtl" : "ltr"}>
      <ul className={styles.badges} role="list">
        {productTrustBadges.map((badge) => (
          <li className={styles.badge} key={badge.icon}>
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none"
              stroke="#2E6F65" strokeWidth={1.75}
              strokeLinecap="round" strokeLinejoin="round">
              <path d={badgePaths[badge.icon]} />
            </svg>
            <span>{badge[locale]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
