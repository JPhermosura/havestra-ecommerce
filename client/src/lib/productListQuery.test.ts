import { describe, expect, it } from "vitest";
import { parseProductListQuery } from "./productListQuery.js";

describe("parseProductListQuery", () => {
  it("reads search, category, and sort filters from the URL query", () => {
    expect(
      parseProductListQuery("?search=Tomato&category=Vegetables&sortBy=price-low")
    ).toEqual({
      search: "Tomato",
      category: "Vegetables",
      sortBy: "price-low",
    });
  });

  it("defaults missing or unsupported filters", () => {
    expect(parseProductListQuery("?sortBy=unsupported")).toEqual({
      search: "",
      category: "all",
      sortBy: "newest",
    });
  });
});
