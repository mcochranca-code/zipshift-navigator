import { describe, expect, it } from "vitest";
import listings from "./directory/listings-2026-12-10.json";
import geocodes from "./directory/geocodes.json";
import { DIRECTORY_CATEGORIES, DIRECTORY_CITIES, NOT_STATED, publicListings, type DirectoryListing } from "../../shared/directory";
import { DIRECTORY_CATEGORY_LABELS } from "../../shared/directoryText";
import { toCountyResource, toNavigatorProvider } from "../directoryListings";

const ALL = listings as unknown as DirectoryListing[];
const PHONE = /\(\d{3}\) \d{3}-\d{4}|^1-\d{3}-\d{3}-\d{4}$|^988$|^211$/;
// Generous box around Stanislaus County.
const IN_COUNTY = (lat: number, lng: number) => lat > 36.9 && lat < 38.2 && lng > -121.6 && lng < -120.3;

describe("county resource dataset validity", () => {
  it("covers the county with well over 300 researched listings", () => {
    expect(ALL.length).toBeGreaterThanOrEqual(340);
  });

  it("fills every required field", () => {
    for (const listing of ALL) {
      expect(listing.name.trim(), listing.id).not.toBe("");
      expect(listing.address.trim(), listing.id).not.toBe("");
      expect(listing.city.trim(), listing.id).not.toBe("");
      expect(listing.phone.trim(), listing.id).not.toBe("");
      expect(listing.hours.trim(), listing.id).not.toBe("");
      expect(DIRECTORY_CATEGORIES, listing.id).toContain(listing.category);
      for (const extra of listing.extraCategories) expect(DIRECTORY_CATEGORIES, listing.id).toContain(extra);
      expect(listing.extraCategories, listing.id).not.toContain(listing.category);
    }
  });

  it("has no duplicate IDs or duplicate name + address pairs", () => {
    expect(new Set(ALL.map((listing) => listing.id)).size).toBe(ALL.length);
    const keys = ALL.map((listing) => `${listing.name.trim().toLowerCase()}|${listing.address.trim().toLowerCase()}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("uses valid phone numbers and http(s) URLs", () => {
    for (const listing of ALL) {
      if (listing.phone !== NOT_STATED) expect(listing.phone, listing.id).toMatch(PHONE);
      expect(listing.sourceUrl, listing.id).toMatch(/^https?:\/\/[^\s]+$/);
      if (listing.website) expect(listing.website, listing.id).toMatch(/^https?:\/\/[^\s]+$/);
    }
  });

  it("places every map pin inside Stanislaus County and never on a safety listing", () => {
    for (const listing of ALL) {
      const { lat, lng } = listing;
      if (lat == null || lng == null) continue;
      expect(listing.sensitive, listing.id).toBe(false);
      expect(IN_COUNTY(lat, lng), `${listing.id} ${lat},${lng}`).toBe(true);
    }
    for (const [address, point] of Object.entries(geocodes as Record<string, { lat: number; lng: number }>)) {
      expect(IN_COUNTY(point.lat, point.lng), address).toBe(true);
    }
  });

  it("puts most street-address listings on the map", () => {
    const street = ALL.filter((listing) => !listing.sensitive && /^\d/.test(listing.address));
    const pinned = street.filter((listing) => typeof listing.lat === "number");
    expect(pinned.length / street.length).toBeGreaterThan(0.95);
  });

  it("sends coordinates to the map and directory routes", () => {
    const pinned = publicListings(ALL).find((listing) => typeof listing.lat === "number")!;
    expect(toNavigatorProvider(pinned).lat).toBe(pinned.lat);
    expect(toCountyResource(pinned).lng).toBe(pinned.lng);
    const unpinned = publicListings(ALL).find((listing) => listing.address === "no fixed site")!;
    expect(Number.isNaN(toNavigatorProvider(unpinned).lat)).toBe(true);
  });

  it("labels every category in English and Spanish and keeps every city filterable", () => {
    for (const category of DIRECTORY_CATEGORIES) {
      expect(DIRECTORY_CATEGORY_LABELS[category].en).toBeTruthy();
      expect(DIRECTORY_CATEGORY_LABELS[category].es).toBeTruthy();
    }
    for (const listing of publicListings(ALL)) expect(DIRECTORY_CITIES as readonly string[], listing.id).toContain(listing.city);
  });

  it("covers every incorporated city and the new need categories", () => {
    const cities = new Set(ALL.map((listing) => listing.city));
    for (const city of ["Modesto", "Turlock", "Ceres", "Oakdale", "Riverbank", "Patterson", "Newman", "Hughson", "Waterford"]) expect(cities.has(city), city).toBe(true);
    const serves = (category: string) => ALL.filter((listing) => listing.category === category || listing.extraCategories.includes(category as DirectoryListing["category"])).length;
    for (const category of ["crisis", "recovery", "dental", "library", "lgbtq", "faith_based"]) expect(serves(category), category).toBeGreaterThan(0);
  });
});
