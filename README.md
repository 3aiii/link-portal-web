# link-portal

A single-page link hub ("link in bio") for Esahp: avatar, name, a featured Donate card and a grid of
links (Discord, TikTok Live, YouTube, business contact). Built from the "Portal — Desktop" design mockup.

Plain HTML/CSS/JS -- no build step, no npm dependencies. Fonts come from Google Fonts.

## The poster and the cat

On the left, the name is set huge and the cat sits in the dip between its tall letters, a low sun
behind it; the links are on the right (stacked below on phones). `app.js` measures the letters and
picks the lowest neighbouring pair as the perch ("sa" in "Esahp"), so another name works too.

The scene -- letters, cat, sun -- ([`cat3d.js`](./cat3d.js)) is drawn with Three.js r149, vendored at `vendor/three.min.js` --
the last release with a plain `<script>` build, which keeps the page working from disk and under the
site's `script-src 'self'` CSP. It loads after the links render, then takes over from the page's own
name and sun; without WebGL those stay, with the SVG cat from `index.html`.

- **Shapes** are distance fields meshed at load, a slice at a time, so the page never stalls.
- **Letters** are built from the page's font at load, so changing the name in `config.js` is enough.
  They sit on springs: they give under the cat and bob when pointed at or clicked. The real `<h1>`
  stays underneath, transparent, for screen readers and find-in-page.
- **Light**: the sun warms whatever is near it, the cat shades the letters it sits on, and hovering a
  card throws its brand colour onto the scene. The view shifts slightly with the pointer.
- **Time of day** follows the visitor's clock: rosy sunrise, pale gold day, orange sunset, and from
  about 8 pm a moon with stars, when the cat gets sleepy sooner. The palettes are `SKIES` in `app.js`;
  add `?hour=22` to the address to see any hour.
- **Fur** is shells: each mesh drawn 22 times (14 on phones) and cut into strands. On slow machines
  it drops shells, then resolution, by itself.
- **Rig**: the torso bends, both arms are IK chains, head, ears, lids and tail move on their own.

What it does: watches the pointer, yawns, falls asleep and startles awake; pet it (mouse or finger)
and it kneads; click for a hop, three quick clicks for a sneeze. The full stop after the name is its
ball: click it and the cat bats it back. Hover the featured card and it beckons like a lucky cat.
Easter eggs: type `meow` / `เหมียว`, the Konami code, or keep petting it.

## Edit the links

Everything lives in [`config.js`](./config.js): name, accent colour, footer, and the `links` list
(title, description, URL, icon, icon-tile colours). Replace each `url: "#"` with the real link. The
entry with `featured: true` is the big card on top.

## Link preview picture

`og.jpg` is what Discord, LINE, Facebook and X show when the link is shared. After changing the name,
accent or channels, retake it (needs Chrome and Node 22+), then bump `og.jpg?v=` in `index.html`:

```powershell
node scripts/og.js
```

The preview's title and description are the `og:` tags in `index.html`.

## Preview

Open `index.html` directly in a browser, or serve the folder:

```powershell
npx serve .          # or: python -m http.server
```

## Deploy (Netlify)

Connect the GitHub repo in Netlify (**Add new site → Import an existing project**); `netlify.toml`
already sets the build, so leave the build settings as detected.

On every push, Netlify runs `node scripts/build.js`, which checks the site and copies only the page's
files into `dist/` (README, scripts and `netlify.toml` aren't published). It fails the build -- and
the live site stays on the previous deploy -- if:

- a JS file has a syntax error
- `index.html` points at a file that doesn't exist
- a link in `config.js` has no title, an unknown icon, or a URL that isn't `https://` / `mailto:`

A link still set to `"#"` only prints a warning (it shows on the page as a "coming soon" card). Run the same check locally with
`node scripts/build.js`. Pull requests get their own Deploy Preview URL.
