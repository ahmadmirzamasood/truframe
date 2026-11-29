---
name: SaaS pricing
description: Designs a pricing section or page with plan cards, a highlighted plan, a feature comparison and FAQ.
when_to_use: The user asks for pricing, plans, tiers or a pricing page.
---
Pricing section:
- Title `h2` ("Pricing" or a benefit line) and one sentence underneath, centered.
- A Row (desktop) of 2–4 plan cards that becomes a column on mobile (`mobile:direction="column"`). Make the plan card a component with create_component, then reuse it as instances with set_instance_overrides for each plan's name and price.
- Each card: plan name (`h3`), price (large, `fontWeight={700}`) with the period in smaller muted text, a one-line description, a list of 3–6 features (each a Row with a `check` icon and text), and a button.
- Highlight the recommended plan: accent border or fill, and a small "Most popular" label. Only one plan is highlighted.
- Equal card heights: the Row uses `align="stretch"`; the button sits at the bottom.
- After the cards: an optional comparison table (a Grid) and a short FAQ (question as `h3`, answer as `p`).

Copy: prices as plain numbers with currency ("$24 / month"); never invent discounts or legal terms the user didn't give. Put placeholders like "[price]" when the user didn't say.
