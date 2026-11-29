---
name: SEO pass
description: Reviews every page's title, description, headings, link text and image alt text, and fixes what it can.
when_to_use: The user asks to improve SEO, search ranking, metadata or "make it ready to publish".
---
Work page by page (list_pages, then get_page_tree with styles false):

1. **Title** (update_page `title`): 50–60 characters, the page's topic first, the brand last ("Pricing — Acme"). Unique per page.
2. **Description** (update_page `description`): 140–160 characters, a plain sentence about what the page offers. Unique per page.
3. **Headings**: exactly one `h1` per page that says what the page is about; then `h2` for sections and `h3` inside them, without skipping levels. Fix tags with update_node `fields.tag`.
4. **Images**: every meaningful image has alt text describing it; purely decorative images are marked `decorative`.
5. **Links**: link text says where it goes ("See pricing", not "Click here"); icon-only links get `ariaLabel`.
6. **Paths**: short, lowercase, hyphenated (`/pricing`, `/about-us`).
7. Pages that shouldn't be indexed (thank-you, drafts): `noindex`.

Finish with get_compile_diagnostics; report what you changed per page and anything the user must decide (for example a missing product name).
