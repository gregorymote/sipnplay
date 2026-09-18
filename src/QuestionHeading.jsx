import React, { useLayoutEffect, useRef } from "react";

export default function QuestionHeading({ children }) {
  const heading = useRef(null);

  useLayoutEffect(() => {
    const element = heading.current;
    let active = true;
    let frame;
    let lastWidth = element.parentElement.getBoundingClientRect().width;
    const fit = () => {
      if (!active) return;
      // Measure actual wrapping, including the loaded font, at each readable size.
      for (const size of ["default", "compact", "tight", "small"]) {
        element.dataset.size = size;
        const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
        if (element.getBoundingClientRect().height <= lineHeight * 3 + 1) break;
      }
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    fit();
    const observer = new ResizeObserver(([entry]) => {
      if (Math.abs(entry.contentRect.width - lastWidth) < 1) return;
      lastWidth = entry.contentRect.width;
      schedule();
    });
    observer.observe(element.parentElement);
    document.fonts.ready.then(() => active && schedule());
    document.fonts.addEventListener("loadingdone", schedule);
    return () => {
      active = false;
      observer.disconnect();
      cancelAnimationFrame(frame);
      document.fonts.removeEventListener("loadingdone", schedule);
    };
  }, [children]);

  return (
    <h1 ref={heading} tabIndex={-1}>
      {children}
    </h1>
  );
}
