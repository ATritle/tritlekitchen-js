# Greninja flipbook

Standalone collection archive at https://tritlekitchen.com/greninja (redirects to the canonical www domain and directory URL). Served directly by GitHub Pages from this folder. No build step.

This folder is intentionally unlinked from the main kitchen site and marked noindex. It is publicly reachable by its URL.

Files: index.html, styles.css, app.js, pricing.js, cards-data.js, pricing-config.json, prices.json, checklist.csv, and assets/finishes. Collection marks are stored in the visitor browser under greninja.collection.v1.

Artwork copyright Pokémon / Nintendo / Creatures / GAME FREAK. Independent personal archive, not affiliated with Pokémon or TCGplayer.

## Foil finish pages

The flipbook has 53 individually collectible pages: five English cameo artworks plus the original 42 printings plus Kalos Starter Set Holofoil, XY Reverse Holofoil and Cosmos Holo, BREAKpoint Reverse Holofoil and Cracked Ice Holo, and Unbroken Bonds Reverse Holofoil. The 27 collector links remain grouped with their original cards. Existing collection IDs and local storage marks are preserved.

Six foil pages use unmodified, finish-specific reference photos/scans in assets/finishes. IMAGE-SOURCES.md records the sources, also linked in the UI. Compare finishes opens matching printings side by side. Lighting, swirls, and condition vary between copies. Reference photos demonstrate printed patterns and do not show current TCGplayer seller inventory. Catalog art remains the fallback if a reference cannot load. Photo rights belong to their respective sources.

## Automatic daily pricing

prices.json contains 75 exact product-and-printing keys. Market prices come from the daily TCGCSV copy of TCGplayer data, not a direct live TCGplayer API connection. They aggregate conditions and are not guaranteed Near Mint offers. Missing prices are shown as unavailable. The UI shows source timestamps and flags feeds older than 48 hours. If the price file cannot load, dated saved snapshots are clearly labeled.

.github/workflows/greninja-prices.yml runs daily at 21:37 UTC and supports manual dispatch. tools/update-greninja-prices.mjs checks the provider timestamp first, downloads only the configured groups after a new source update, and writes atomically after all groups succeed. A failed update retains the last good file. The workflow commits only prices.json and explicitly requests a build of the existing GitHub Pages site. No third-party API secrets are used.

The frontend checks same-origin JSON on opening, every 30 minutes while open, on returning to the tab, and via Refresh prices. Browser checks do not query TCGCSV. Download current prices exports the displayed dataset and its source timestamps. checklist.csv remains a dated historical fallback.

Run node --test tools/greninja-prices.test.mjs from the repository root. Run node tools/update-greninja-prices.mjs to sync manually. pricing-config.json maps exact TCGplayer product IDs, groups, and finish subtypes. Missing prices must not fall back to another subtype.

Refresh reports the time of the browser check separately from the source date, confirms when no newer daily data is published, and displays failed checks explicitly. The request includes a unique query parameter to avoid an older CDN cache entry. The daily schedule is 21:37 UTC; GitHub Actions may start later.

## Personal binder

My binder is a dark stitched zip-binder view with nine side-loading-style pockets per page: facing pages on desktop and one page on mobile. Six page faces accommodate 53 assigned cards and one unassigned pocket. Only owned cards show artwork. Empty assigned pockets have identifying labels and stay reserved. Pockets read left to right, top to bottom; collecting/removing a card does not shift any other pocket.

binder.js defines the release-era order, keeps foil versions with the original card, and interleaves promos (V-UNION before Celebrations Greninja Star; Twilight Masquerade before SVP132). Collector-version links remain separate. Sources for these placements: https://www.codedyellow.com/pokemon-v-union-cards-list/ and https://bulbapedia.bulbagarden.net/wiki/Scarlet_%26_Violet_TCG_Series_merchandise . This is a collection arrangement, not a release-date ledger for each later foil reprint.

binder-view.js renders the cover, page navigation, responsive 3×3 pockets, pocket detail dialog, and links back to the original flipbook. The same greninja.collection.v1 localStorage key powers both views; numeric and string IDs are normalized on load. Backups include binder slot/page/pocket metadata. Collection data remains local to the browser, with no cross-device sync. Run node --test tools/greninja-binder.test.mjs for layout/storage regression checks.

Bookmark /greninja/#binder to open the binder view directly.

The closed binder uses a custom SVP132-inspired cover illustration in assets/covers/svp132-inspired-v1.jpg. Cover typography, stitching, zipper, and the open control remain HTML/CSS above the artwork. See IMAGE-SOURCES.md for attribution.

Only the cover illustration uses a black/grey/white grayscale/contrast treatment. The binder, cover gradients, stitching, zip, lettering, and opening button retain their original dark blue/teal theme. The original color image remains available as the source asset.

All card previews share a proportional rounded-corner mask, including flipbook faces/animation, thumbnails, index, finish comparisons, zoom, binder pockets, and binder card details. Comparison images fit their intrinsic card proportions instead of using square colored backdrops. Binder pocket sleeve outlines remain rectangular.

A shared card-image frame clips artwork to the rounded physical card shape. Photo-specific display crops remove table/scan backgrounds without modifying source image files; catalog fallbacks reset the crop.

The binder now animates its full lifecycle. The zipper pull follows the three outer edges while zipper teeth separate, then the cover folds open and pages unfold. Closing reverses that order: pages and cover close first, then the zipper travels back and teeth rejoin. Controls are locked during the sequence. The shared Page turn control defaults to ON on each page load, as requested, and is visible in both views; switching it OFF skips the zipper, cover, binder page, and illustration page animations. Pricing refreshes do not interrupt an in-progress sequence. Geometry lives in binder-zipper.js.

Replay opening in binder view enables Page turn if needed and plays the opening sequence; if the binder is open, it closes and reopens in order. Binder motion uses the same explicit Page turn setting instead of independently checking the device preference.

Binder page navigation uses a physical two-sided sleeve: forward turns lift the right page, reveal the next left page on its back, and expose the next right page beneath. Backward turns reverse the hinge and faces. On mobile, the single page turns around its left edge. Page jumps use the same motion. Pages keep full opacity throughout; only sleeve lighting changes. Controls and background refresh rendering wait for the turn to finish, and Page turn OFF changes pages immediately.

## Sealed-product origins

sources.js maps each exact card/finish and collector-version product to its original booster, deck, box or event distribution. The same source component appears in the flip book, binder detail and collector-version dialog. Direct TCGplayer sealed-product pages are preferred; catalog searches are labeled Search TCGplayer. Event-only versions have no misleading retail-pack link. These static origin records are separate from daily prices. Research date: December 17, 2026.


## Cameo collection

The Cameos filter includes Gyarados-EX 123/122, Pikachu (Ashley, unnumbered), Frogadier 089/086, Pikachu ex 150/128 and Celebratory Fanfare MEP120. See CAMEO-SOURCES.md for research, stamp handling and distribution notes. Cards without a verified TCGplayer product match use labeled searches and unavailable prices. Existing ownership IDs are unchanged; new cameos are inserted chronologically.
