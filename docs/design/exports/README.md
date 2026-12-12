# Design Exports

Stitch-generated artifacts for the 5 core OpenWeights screens.

The Stitch Canvas API exposes HTML and PNG exports as authenticated download URLs
(they require the Stitch MCP OAuth token). This environment's browser tools cannot
reach stitch.googleapis.com, so the bytes were not downloaded into this directory.
The canonical URLs are recorded here for any environment with Stitch credentials:

## Stitch project

- Project: `projects/3750911581138476134`
- Design system: `assets/14324656414286634672` (OpenWeights Dark)

## Screens

| Screen | ID | Canvas | HTML export | PNG export |
|--------|----|--------|-------------|------------|
| Discover Feed | ae0343173201494cb4b1651355a954f5 | https://stitch.google.com/projects/3750911581138476134?node-id=ae0343173201494cb4b1651355a954f5 | https://stitch.googleapis.com/v1/projects/3750911581138476134/files/52abc93351ac4c54b000845468e09044:download | https://stitch.googleapis.com/v1/projects/3750911581138476134/files/77f8b7c57d56479ba59353bd3eb3238d:download |
| Search Results | f1fac192bbcc49328284e7d1f446ab24 | https://stitch.google.com/projects/3750911581138476134?node-id=f1fac192bbcc49328284e7d1f446ab24 | https://stitch.googleapis.com/v1/projects/3750911581138476134/files/b7fa09b660a54ba3827298d9490b1f7b:download | https://stitch.googleapis.com/v1/projects/3750911581138476134/files/c3846ca272144789adddd83268a227db:download |
| Model Detail | 99401810b268431dac0f6c4b06281ceb | https://stitch.google.com/projects/3750911581138476134?node-id=99401810b268431dac0f6c4b06281ceb | https://stitch.googleapis.com/v1/projects/3750911581138476134/files/8c0294b10ed8425486ebc9d41b1507dd:download | https://stitch.googleapis.com/v1/projects/3750911581138476134/files/569fafa2fd494a6ab38da76befdc3845:download |
| Publish Wizard | 00cc3c4164ba4571a95c7621fe4b896d | https://stitch.google.com/projects/3750911581138476134?node-id=00cc3c4164ba4571a95c7621fe4b896d | https://stitch.googleapis.com/v1/projects/3750911581138476134/files/4a39012910514592bacd010c26b68166:download | https://stitch.googleapis.com/v1/projects/3750911581138476134/files/e931597f4d5242c39c0e06f02921ef9f:download |
| Settings | 22ce01ef30ba460eb23d3d7d6a5599d7 | https://stitch.google.com/projects/3750911581138476134?node-id=22ce01ef30ba460eb23d3d7d6a5599d7 | https://stitch.googleapis.com/v1/projects/3750911581138476134/files/5310997a93e2489aa95e05d1669800b4:download | https://stitch.googleapis.com/v1/projects/3750911581138476134/files/60e49153e2d64b51aab10c521b15d4cf:download |

Download with the Stitch OAuth bearer token:
`curl -H "Authorization: Bearer <access_token>" <url> -o <file>`

The implementation-ready design contract is in `../design-spec.md`.

## P2P slice: Swarm page (2026-12-12)

No Stitch MCP/tool was available in the implementing agent's environment
(only REA reverse-engineering tools were connected), so **no Stitch screen
was generated** for the Swarm page. It was designed directly from
`../design-spec.md` tokens, reusing the existing components:

- Page header (Space Grotesk 24px bold) + relay status dot + `Segmented`
  control ("Trusted + claimed" / "Trusted only").
- 4 stat cards (Items, Total size, Live seeders in Secondary `#4ADE80`,
  Live leechers in Warning `#F59E0B`), card radius 8px, `#111827` surface.
- Survival breakdown: stacked 12px bar + 4 tiles. Immortal = Secondary,
  Vulnerable = Warning, Endangered = Error `#EF4444`, Unknown = placeholder
  `#6B7280`. Thresholds from core `HEALTH_THRESHOLDS` (OpenFace: ≥10 / 3–9 / <3).
- Most-endangered table: Space Mono for sizes/infohashes, type badge,
  health badge (solid = trusted scrape, outlined + "claimed" = untrusted
  reporter or publisher self-report).

Rendered result: `../../verification/screenshots/07-swarm.png`.
To add it to the Stitch project later, generate a screen in
`projects/3750911581138476134` with design system
`assets/14324656414286634672` from that screenshot and record the IDs here.
