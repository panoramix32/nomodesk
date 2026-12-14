import { cx } from "./cx";

export interface WhoBadgeProps {
  /** Initials of the owner of a step or entry (two letters). */
  initials: string;
  /** Full name, announced to screen readers and shown as a tooltip. */
  name: string;
  /** External associate: dashed border. */
  external?: boolean;
  className?: string;
}

/** The initials badge of a person. The full name is its accessible name, so the initials alone never have to be read. */
export function WhoBadge({ initials, name, external = false, className }: WhoBadgeProps) {
  return (
    <span role="img" aria-label={name} title={name} className={cx("who", external && "who-ext", className)}>
      <span aria-hidden="true">{initials}</span>
    </span>
  );
}
