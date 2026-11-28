import * as React from "react";
import type { FontSpec } from "@/lib/types";

/**
 * Loads every catalog font into the Studio UI once, so font pickers and style
 * previews can show each font in its own typeface. Bundled TikTok fonts come
 * from the local daemon, the rest from Google Fonts.
 */
export function useStudioFonts(fonts: FontSpec[]) {
  React.useEffect(() => {
    if (fonts.length === 0 || document.getElementById("viraliz-font-faces")) return;

    const rules: string[] = [];
    for (const font of fonts) {
      for (const face of font.localFontFaces ?? []) {
        rules.push(
          `@font-face { font-family: '${face.family}'; src: url("/api/fonts/file/${encodeURIComponent(face.file)}"); font-weight: ${face.weight}; font-style: ${face.style ?? "normal"}; font-display: swap; }`,
        );
      }
    }
    const style = document.createElement("style");
    style.id = "viraliz-font-faces";
    style.textContent = rules.join("\n");
    document.head.appendChild(style);

    const google = fonts.filter((f) => f.googleFamily).map((f) => `family=${f.googleFamily}`);
    if (google.length > 0) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = `https://fonts.googleapis.com/css2?${google.join("&")}&display=swap`;
      document.head.appendChild(link);
    }
  }, [fonts]);
}
