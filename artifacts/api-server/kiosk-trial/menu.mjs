// Synthetic fixture catalog for deterministic tests; the read-only live source is separate.
const item = (id, name, price, extra = {}) => ({
  id, variationId: `${id}-regular`, name, price, description: "Trial item — not a real order",
  ...extra,
});

export const menu = [
  {
    id: "trial-food", name: "Test food", isKitchen: true,
    items: [
      item("trial-burger", "Test burger", 850, {
        modifiers: [{
          id: "trial-extras", name: "Extras", selectionType: "MULTIPLE",
          minSelections: 0, maxSelections: 2,
          options: [
            { id: "trial-cheese", name: "Cheese", price: 100 },
            { id: "trial-onions", name: "Onions", price: 50 },
          ],
        }],
      }),
      item("trial-chips", "Test chips", 300),
      item("trial-sold-out", "Sold-out test item", 400, { soldOut: true }),
    ],
  },
  {
    id: "trial-drinks", name: "Test drinks", isKitchen: false,
    items: [
      item("trial-cola", "Test cola", 250, { variationId: "trial-cola-half", variationName: "Half" }),
      item("trial-cola", "Test cola", 400, { variationId: "trial-cola-pint", variationName: "Pint" }),
      item("trial-water", "Test water", 200),
    ],
  },
];
