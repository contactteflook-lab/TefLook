import { defaultTrustBadges, type LayoutLocale } from "@/lib/product-layout";
import styles from "./product-trust-bar.module.css";

const badgePaths = [
  "M9 3l1.7 5.3L16 10l-5.3 1.7L9 17l-1.7-5.3L2 10l5.3-1.7L9 3ZM18 13.5l1 3 3 1-3 1-1 3-1-3-3-1 3-1 1-3ZM19 3v5m-2.5-2.5h5",
  "M4 7h10v10h2m-9 0h3m4-8h4l3 4v4h-1M14 13h7M2 10h5m-6 3h5M7 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm13 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  "M12 2.5 20 6v5c0 4.8-3 8.1-8 10.5C7 19.1 4 15.8 4 11V6l8-3.5Zm-3.5 9.2 2.4 2.4 4.6-4.6",
  "M3 4.5V10h5.5M3.5 9.5a8.5 8.5 0 1 1 .7 8.1M9 12.5l2.1 2.1 4-4",
];
const checkPath = "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12l2.5 2.5 5-5";

export function ProductTrustBar({ locale, labels = defaultTrustBadges[locale] }: {
  locale: LayoutLocale;
  labels?: readonly string[];
}) {
  return (
    <div className={styles.bar} dir={locale === "ar" ? "rtl" : "ltr"}>
      <ul className={styles.badges} role="list">
        {labels.map((label, index) => (
          <li className={styles.badge} key={index}>
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none"
              stroke={index === 0 ? "#E7B84B" : "#2E6F65"} strokeWidth={1.75}
              strokeLinecap="round" strokeLinejoin="round">
              <path d={badgePaths[index] ?? checkPath} />
            </svg>
            <span>{label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
