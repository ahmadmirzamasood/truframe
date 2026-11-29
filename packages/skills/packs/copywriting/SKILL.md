---
name: Copywriting
description: Rewrites headlines, body copy and calls to action to be clear, specific and in a consistent voice.
when_to_use: The user asks for better copy, a tone change, shorter text, or real text instead of placeholders.
---
Principles:
- **Specific beats clever.** Say what the product does and for whom. Prefer concrete nouns and numbers the user gave you; never invent facts, customers, figures or quotes.
- **Headlines**: at most 10 words, benefit first. Subheads: one sentence that explains how.
- **Buttons**: a verb and an object ("Start free trial", "Book a call"), 2–4 words. One primary action per section.
- **Body**: short sentences, active voice, second person ("you"). Cut filler ("simply", "very", "innovative").
- **Consistency**: one voice across pages; the same name for the same thing everywhere.
- **Length**: keep text close to the layout's current length so the design doesn't break; check mobile.

How to apply: find text layers with find_nodes (type text), then change them with update_node `fields.text`, keeping tags. When you need facts you don't have, use clear placeholders in brackets ("[number of customers]") and list them for the user.
