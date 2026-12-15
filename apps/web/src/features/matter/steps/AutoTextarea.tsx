"use client";
// A textarea that is as tall as its text (at least its `rows`), so a long step title is never clipped behind a scroll area.
import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from "react";

export function AutoTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const { value } = props;

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const fit = () => {
      element.style.height = "auto";
      // scrollHeight excludes the borders; offsetHeight - clientHeight is what they add.
      element.style.height = `${element.scrollHeight + (element.offsetHeight - element.clientHeight)}px`;
    };
    fit();
    // The width decides the line breaks: fit again when it changes (rotation, window resize).
    let width = element.clientWidth;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      if (element.clientWidth !== width) {
        width = element.clientWidth;
        fit();
      }
    });
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [value]);

  return <textarea ref={ref} {...props} />;
}
