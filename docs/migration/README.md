# Old site move: matildaflower.com (Phase 10 step 10.12)

[matildaflower-redirect-map.csv](matildaflower-redirect-map.csv) lists every address in the old site's sitemaps (152, read on 2026-12-26) with its page title, its canonical address and the proposed address in the new shop. **It needs the owner's approval before it is loaded into the redirect manager.**

| Match | Count | Meaning |
|---|---|---|
| `exact` | 90 | Same product, category, collection or page in the new shop |
| `proposed` | 26 | A sensible new address that is not the same page (for example a colour page to the colour filter, an old duplicate product to the published one) |
| `review` | 36 | No equivalent in the new shop: the owner decides the target or whether the page should exist |

The `review` rows, in groups:

- **Policy pages** (terms, refund, shopping, privacy): to be written in the new shop in step 10.7; they then keep their address under `/en/`.
- **Zodiac and yearly palette pages** (9) and the zodiac overview: the new shop has no such pages. Keep them as collections, or send them to all flowers.
- **Balloons and cards** (11 products, 3 categories): now extras chosen with a bouquet, so they have no page of their own.
- **Two blog articles** not moved yet, the favourites page, `whisper-roses`, and the `floral-selection`, `flork-series`, `promotion` categories and the `vandc` tag.

Findings from the crawl: every address answered normally; the old site sets no search description on any page (only social-sharing text), so there is nothing to carry over there; cart, checkout and my account were already hidden from search; one page names a different canonical address. Arabic addresses are not in the old sitemaps; if the old site has any, they need adding.

New shop addresses: products `/en/product/<slug>`, categories and pages `/en/<slug>`, collections `/en/collections/<slug>`, blog `/en/blog/<slug>`, colour filter `/en/flowers?attr=colour:<colour>`. The redirect manager answers an old address with a permanent (301) redirect once it is loaded.
