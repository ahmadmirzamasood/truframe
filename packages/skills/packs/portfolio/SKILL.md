---
name: Portfolio
description: Lays out a personal or studio portfolio: intro, selected work grid, case-study pages and contact.
when_to_use: The user is a designer, developer, photographer or studio showing their work.
---
Structure:
- **Intro**: the person's name as `h1`, one line about what they do, a contact link. Plenty of white space; a large type size (56–72 px desktop, 36–40 px mobile).
- **Selected work**: a Grid of project cards (2 columns desktop, 1 on mobile). Each card is a Link to a case-study page with a cover Image (`aspectRatio={1.5}`, `fit="crop"`, alt describing the project), a title (`h3`) and a one-line role/year.
- **Case-study pages**: add one page per project with add_page (`/work/project-name`), each with a hero image, a short summary (problem, role, result) and 2–4 image sections.
- **About** and **Contact**: a short bio and an email link (`href="mailto:…"`).

Style: restrained — one typeface, black or near-black text, one accent at most. Let images carry the color. Radius 0–12 px, no heavy shadows. Use `fade-in` animations on cards with a small stagger.
