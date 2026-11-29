---
name: Accessibility review
description: Checks contrast, headings, alt text, link names, tap targets and semantic tags, then fixes the issues.
when_to_use: The user asks about accessibility, WCAG, contrast, screen readers or an audit.
---
Review, then fix, in this order:

1. **Diagnostics**: run get_compile_diagnostics and fix every warning (alt text, links without names, headings).
2. **Contrast**: body text needs at least 4.5:1 against its background, large text (24 px+, or 19 px+ bold) 3:1. Read text colors and the fills behind them with get_node; darken text or lighten backgrounds as needed. Check tablet and mobile overrides too.
3. **Semantics**: page regions use `header`, `nav`, `main`, `section`, `footer`; lists of items use `ul`/`li`; buttons that navigate are links.
4. **Headings**: one `h1`, no skipped levels, headings describe their section.
5. **Names**: icon-only links and buttons get `ariaLabel`; images get alt text or `decorative`.
6. **Tap targets**: interactive elements at least 44×44 px on mobile (padding, not just font size).
7. **Motion**: animations are already reduced-motion safe; keep loops subtle and avoid flashing.

Report findings as a short list: what was wrong, where (layer name), what you changed. Say what needs a human decision.
