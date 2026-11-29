---
name: Brand from logo
description: Derives a color palette, type pairing and spacing scale from the project's logo and applies it as variables.
when_to_use: The user uploaded a logo and wants the site to match their brand, or asks for a brand system.
---
Steps:
1. Find the logo: list_assets (look for "logo" in the name), or ask the user which asset it is.
2. Look at it: screenshot the layer that shows it, or the page. Name its main color(s) as hex values.
3. Build the palette with upsert_variables (group "brand"):
   - **Primary**: the logo's main color.
   - **Primary dark / light**: the same hue about 15% darker and lighter (for hovers, tints, backgrounds).
   - **Ink**: a near-black tinted slightly toward the primary hue; **Muted**: a mid gray for secondary text; **Surface**: white or a very light tint.
   - Check text contrast: Ink on Surface ≥ 7:1, white on Primary ≥ 4.5:1 (darken Primary for buttons if needed).
4. Type: one heading font and one body font (or one family in two weights) as font variables; geometric logos pair with geometric sans fonts, serif logos with a serif for headings.
5. Spacing scale (spacing variables): 4, 8, 16, 24, 48, 96.
6. Apply: bind fills, text colors and spacing on the existing layers with bind_variable, section by section.

Tell the user which colors you chose and why, and where you couldn't meet contrast.
