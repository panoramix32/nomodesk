import styles from "./register.module.css";

/** A person's initials as plain text on the lines of the register; the full name is the title (SPEC §4.11), not a boxed chip. */
export function Initials({ initials, name }: { initials: string; name: string }) {
  return (
    <abbr className={styles.ini} title={name}>
      {initials}
    </abbr>
  );
}
