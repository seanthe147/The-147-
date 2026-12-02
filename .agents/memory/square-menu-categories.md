---
name: Square menu category selection
description: How to interpret Square multi-category catalog assignments for the customer Order tab
---

Square items can be assigned to several category trees at once for reporting, POS, online ordering, and other Square surfaces. The first category in the API response is not reliably the category intended for the customer app.

**Why:** A hidden legacy draught item remained visible through its separate Beer assignment, while newly added food products were filed under a broad Specials category instead of their configured menu section.

**How to apply:** Prefer category IDs already configured by the app when selecting an item's display category. Apply app visibility rules across every assigned category, not only the selected display category. Also reject deleted or archived catalog objects and invalidate menu caches on Square catalog updates.

The venue changes item availability in **Square KDS**, which already sends those changes to the tills. The app should follow the same Square location's availability rather than require a second change in the app staff portal.

**Why:** The user confirmed KDS is the venue's stock-control workflow. Square documents manual availability through the catalog's location-specific `sold_out` flag, including when inventory tracking is disabled; restocking can remove that flag rather than send a positive inventory count.

**How to apply:** Use catalog availability and catalog-update notifications, with periodic reads as a fallback. Do not rely solely on inventory-count events, and do not turn inventory tracking on merely to support manually marked KDS availability. The venue's physical KDS-to-app transition still needs confirmation after release.

Source: https://developer.squareup.com/docs/inventory-api/monitor-sold-out-status-on-item-variation