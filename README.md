# One portfolio, three phases

A developer's portfolio that started as a technical page and moved into a mountain world modelled and rendered in Blender.

**See it:** https://exc33ded.github.io/client-portfolio/

| Folder | What it is |
|---|---|
| `phase-1/` | The original page |
| `phase-2/` | The same page with a mountain opening: sunrise, 270 degree look-around, flight to the summit |
| `phase-3/` | The new version: the whole portfolio on one ski slope, drawn live with Three.js |
| `index.html`, `media/` | The page that presents all three |

## Run it

Plain files, nothing to build. From this folder:

```
python -m http.server 8000
```

Then open http://localhost:8000. Phase 3 needs graphics acceleration switched on in the browser; without it, and with reduced motion, it shows the same content as a simple page.

Client: Saim Shakeel. Phases 2 and 3 and the Blender world: Mohammed Sarim, https://github.com/exc33ded
