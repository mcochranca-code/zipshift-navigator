// @vitest-environment jsdom

/**
 * Owner decision 2026-12-10: the menu stays ZipShift blue even inside
 * GreenBook. Every menu surface (phone drawer, desktop sidebar, staff shell)
 * sits inside .zs-scope-blue, and that block re-declares the blue palette, so
 * it wins over <html data-theme="green"> by inheritance.
 */
import React, { act } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppNavDrawer, AppSidebar } from "../components/nav/AppNav";
import { StaffShell } from "../components/staff/StaffKit";
import { PALETTES } from "./appTheme";
import type { NavContext } from "./routes";

const css = readFileSync(resolve(process.cwd(), "client/src/styles/tokens.css"), "utf8");
const block = (selector: string) => {
  const start = css.indexOf(`${selector} {`);
  return start < 0 ? "" : css.slice(start, css.indexOf("}", start));
};
const value = (body: string, name: string) => body.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1]?.trim().toLowerCase();

let container: HTMLDivElement;
let root: Root;
const admin: NavContext = { account: { role: "admin" }, staffRole: "org_admin" };
const noop = () => undefined;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  document.documentElement.dataset.theme = "green";
  container = document.createElement("div");
  container.dataset.section = "greenbook";
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); delete document.documentElement.dataset.theme; });

describe("menu stays blue inside GreenBook", () => {
  it("the scope-blue block declares the blue palette (light), not the green one", () => {
    const scoped = block(".zs-scope-blue");
    expect(scoped).not.toBe("");
    expect(value(scoped, "zs-theme-primary")).toBe(PALETTES.blue.light.primary.toLowerCase());
    expect(value(scoped, "zs-theme-hero")).toBe(PALETTES.blue.light.hero.toLowerCase());
    expect(value(scoped, "zs-theme-primary")).not.toBe(PALETTES.green.light.primary.toLowerCase());
    expect(value(block(':root[data-zs-theme="dark"] .zs-scope-blue'), "zs-theme-primary")).toBe(PALETTES.blue.dark.primary.toLowerCase());
  });

  it("phone drawer and desktop sidebar render inside .zs-scope-blue under data-theme=green", () => {
    act(() => root.render(<>
      <AppSidebar ctx={admin} language="en" current={{ screen: "client-directory" }} onNavigate={noop} notificationCount={0} collapsed={false} onToggle={noop} onProfile={noop} profileLabel="Profile" roleLabel="Admin" />
      <AppNavDrawer drawerRef={React.createRef<HTMLDivElement>()} ctx={admin} language="en" current={{ screen: "client-directory" }} onNavigate={noop} onClose={noop} notificationCount={0} onProfile={noop} />
    </>));
    const items = container.querySelectorAll("[data-nav-item]");
    expect(items.length).toBeGreaterThan(10);
    for (const item of Array.from(items)) expect(item.closest(".zs-scope-blue"), item.getAttribute("data-nav-item") || "").not.toBeNull();
  });

  it("the staff shell is blue-scoped and groups the menu by stage", () => {
    const navigator: NavContext = { account: { role: "researcher", specialistRole: "care_coordinator" }, staffRole: "navigator" };
    act(() => root.render(<StaffShell ctx={navigator} language="en" current={{ screen: "staff-home" }} onNavigate={noop} onPublicSite={noop} roleLabel="Admin"><p>content</p></StaffShell>));
    const shell = container.querySelector("[data-staff-shell]");
    expect(shell?.classList.contains("zs-scope-blue")).toBe(true);
    const groups = Array.from(container.querySelectorAll("[data-staff-group]")).map((group) => group.getAttribute("data-staff-group"));
    expect(groups).toEqual(["staff", "intake", "screening", "referral", "followup", "closure", "staff-tools"]);
    expect(container.querySelector('[data-nav-item="staff-home"]')?.getAttribute("aria-current")).toBe("page");
  });
});
