import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DIRECTORY_COPY } from "../../../shared/directoryText";
import CountyResourceDirectory from "./CountyResourceDirectory";

describe("CountyResourceDirectory heading", () => {
  for (const language of ["en", "es"] as const) {
    it(`renders the ${language} title, never a literal {copy placeholder`, () => {
      const html = renderToStaticMarkup(<CountyResourceDirectory onBack={() => undefined} language={language} />);
      expect(html).not.toContain("{copy");
      expect(html).not.toMatch(/\{\s*copy\./);
      const heading = html.match(/<h1[^>]*>(.*?)<\/h1>/)?.[1];
      expect(heading).toBe(DIRECTORY_COPY[language].title);
    });
  }
});
