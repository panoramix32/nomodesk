import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ComponentProps, ReactNode } from "react";
import { cx } from "./cx";

export type ButtonVariant = "secondary" | "primary" | "link" | "compact";
export type ButtonSize = "md" | "sm" | "lg";

function classes(variant: ButtonVariant, size: ButtonSize, className?: string): string {
  return cx(
    "btn",
    variant === "primary" && "btn-primary",
    variant === "link" && "btn-link",
    variant === "compact" && "btn-compact",
    size === "sm" && "btn-sm",
    size === "lg" && "btn-lg",
    className,
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

/** A button. `type` defaults to "button" so a Button inside a form never submits by accident. */
export function Button({ variant = "secondary", size = "md", type = "button", className, ...rest }: ButtonProps) {
  return <button type={type} className={classes(variant, size, className)} {...rest} />;
}

export interface LinkButtonProps extends Omit<ComponentProps<typeof Link>, "className"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  children?: ReactNode;
}

/** A link that looks like a Button (navigation, not an action). */
export function LinkButton({ variant = "secondary", size = "md", className, ...rest }: LinkButtonProps) {
  return <Link className={classes(variant, size, className)} {...rest} />;
}

export type AnchorButtonProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

/** A plain anchor styled as a Button, for downloads and external links. */
export function AnchorButton({ variant = "secondary", size = "md", className, ...rest }: AnchorButtonProps) {
  // eslint-disable-next-line jsx-a11y/anchor-has-content -- content arrives through the rest props
  return <a className={classes(variant, size, className)} {...rest} />;
}
