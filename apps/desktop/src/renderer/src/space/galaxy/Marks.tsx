import type { CSSProperties } from "react";
import styles from "./Marks.module.css";

const stars = ["blue", "ivory", "copper", "cloud", "silver", "peach", "white", "sand"];
const planets = ["ocean", "sand", "clay", "slate", "ochre", "ash"];
export function StarMark({ index, large = false }: { index: number; large?: boolean }) {
  const tone = stars[index !== 3 && index % 8 === 3 ? 6 : index % 8];
  return (
    <i
      aria-hidden="true"
      className={index === 3 ? styles.cloud : styles.star}
      data-large={large ? "" : undefined}
      style={
        {
          "--hot": `var(--galaxy-star-${tone}-light)`,
          "--rim": `var(--galaxy-star-${tone}-rim)`,
        } as CSSProperties
      }
    />
  );
}
export function WorldMark({ index }: { index: number | null }) {
  if (index === null) return <i className={styles.belt} aria-hidden="true" />;
  const tone = planets[index % planets.length];
  return (
    <i
      className={styles.world}
      aria-hidden="true"
      style={{
        background: `radial-gradient(circle at 30% 27%,var(--galaxy-surface-${tone}-light),var(--galaxy-surface-${tone}-mid) 44%,var(--galaxy-surface-${tone}-dark) 80%)`,
      }}
    />
  );
}
