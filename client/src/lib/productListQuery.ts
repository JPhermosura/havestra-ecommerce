export type ProductSortOption =
  | "price-low"
  | "price-high"
  | "rating"
  | "newest";

export function parseProductListQuery(search: string) {
  const params = new URLSearchParams(search);
  const sortBy = params.get("sortBy") || "newest";

  return {
    search: params.get("search") || "",
    category: params.get("category") || "all",
    sortBy: (["price-low", "price-high", "rating", "newest"].includes(sortBy)
      ? sortBy
      : "newest") as ProductSortOption,
  };
}
