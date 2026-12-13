// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ClientProfile, { PROFILE_COPY } from "./ClientProfile";
import { OAUTH_ERROR_CODES } from "../../../server/oauth";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function settle() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

describe("client sign-in with Google and Microsoft (profile screen)", () => {
  let container: HTMLDivElement;
  let root: Root;
  let providers: string[] = [];

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/auth/me") return Promise.resolve(jsonResponse({ error: "Not signed in." }, 401));
      if (url === "/api/auth/oauth/providers") return Promise.resolve(jsonResponse({ providers }));
      return Promise.resolve(jsonResponse({ error: `Unexpected request: ${url}` }, 500));
    }));
    window.history.replaceState(null, "", "/?screen=client-profile");
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const render = async (language: "en" | "es" = "en") => {
    await act(async () => root.render(<ClientProfile providers={[]} onBack={() => undefined} onSessionChange={() => undefined} language={language} />));
    await settle();
    await settle();
  };
  const oauthLinks = () => Array.from(container.querySelectorAll<HTMLAnchorElement>("a[data-oauth-provider]")).map((link) => ({ href: link.getAttribute("href"), text: link.textContent?.trim() }));

  it("shows a button only for each configured provider", async () => {
    providers = ["google"];
    await render();
    expect(oauthLinks()).toEqual([{ href: "/api/auth/oauth/google/start", text: "Continue with Google" }]);
    expect(container.querySelector('[role="group"][aria-label="Other ways to sign in"]')).not.toBeNull();
  });

  it("shows both buttons in the create-account view too, in Spanish", async () => {
    providers = ["microsoft", "google"];
    await render("es");
    const create = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === PROFILE_COPY.es.create)!;
    await act(async () => create.click());
    expect(oauthLinks()).toEqual([
      { href: "/api/auth/oauth/google/start", text: "Continuar con Google" },
      { href: "/api/auth/oauth/microsoft/start", text: "Continuar con Microsoft" },
    ]);
  });

  it("shows no buttons when no provider is configured", async () => {
    providers = [];
    await render();
    expect(oauthLinks()).toEqual([]);
    expect(container.textContent).not.toContain(PROFILE_COPY.en.orEmail);
  });

  it("explains a sign-in error in plain language and removes it from the address bar", async () => {
    providers = ["google"];
    window.history.replaceState(null, "", "/?screen=client-profile&oauth_error=staff_account");
    await render();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(PROFILE_COPY.en.oauthErrors.staff_account);
    expect(window.location.search).toBe("?screen=client-profile");
  });

  it("never shows an unknown error code as text", async () => {
    window.history.replaceState(null, "", "/?screen=client-profile&oauth_error=%3Cscript%3E");
    await render();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(PROFILE_COPY.en.oauthErrors.provider_error);
  });

  it("has English and Spanish text for every error code the server sends", () => {
    for (const language of ["en", "es"] as const) expect(Object.keys(PROFILE_COPY[language].oauthErrors).sort()).toEqual([...OAUTH_ERROR_CODES].sort());
  });
});
