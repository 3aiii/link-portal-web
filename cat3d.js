// The poster's 3D scene -- the name, the cat, the sun -- drawn with Three.js
// (vendor/three.min.js, global THREE).
// app.js loads this on demand and calls Cat3D.mount(); if it returns false
// (no THREE, no WebGL) app.js keeps the SVG cat instead.
//
// How it's made
// - Shapes: body, head and arms are distance fields (ellipsoids and capsules
//   melted together), meshed at load with surface nets, between frames.
// - Fur: each mesh is drawn as a stack of shells pushed out along the normals;
//   a noise pattern fixed to the body cuts them into strands. The number of
//   shells drops by itself on slow machines.
// - Rig: the torso bends about the hips, both arms are three-bone chains
//   placed by IK (so paws stay planted while the body leans), head, ears,
//   lids and tail move on their own.
//
// - Name: the letters are read off the page's own font (canvas -> distance
//   field -> rounded, extruded mesh) and lined up with the real <h1>, which
//   goes clear once they're up. Each sits on a spring: they give under the
//   cat, nudge their neighbours, and bob when pointed at.
// - Light: a low sun behind (real position, so the letters nearest it catch
//   the most), a soft key in front, contact shadows from the cat's body, paws
//   and ball, and a coloured light from whichever card is hovered.
// - Depth: the camera slides with the pointer while the front of the letters
//   stays locked to the page (an off-axis projection), like a window.
//
// What it does
// - Watches the pointer; half-lidded side-eye when nothing happens; slow
//   blinks, ear twitches, a swaying tail; yawns, dozes off with "z"s and
//   startles awake.
// - Petted (mouse or finger): ^ ^ eyes, blush, head rubs, kneading paws.
//   Clicked: a hop with hearts. Three quick clicks: a sneeze.
// - The ball (the full stop after the name): click it and it's thrown to the
//   cat, who bats it back.
// - While the featured card is hovered it beckons with one paw, like a lucky
//   cat; other cards make its eyes go wide.
// - Easter eggs: type "meow" / "เหมียว"; the Konami code; keep petting it.
(function () {
  "use strict";

  // ---------- shaders ----------
  const NOISE = `
    float hash(vec3 p) {
      p = fract(p * 0.3183099 + 0.1);
      p *= 17.0;
      return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
    }
    float noise(vec3 x) {
      vec3 i = floor(x);
      vec3 f = fract(x);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
        mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
        f.z);
    }`;

  // Fur. Drawn instanced, one instance per shell (aShell = 0, 1, 2 ...).
  //   aLen  fur length here (0 = bare skin: round the eyes, nose, mouth)
  //   aAO   baked ambient occlusion
  // BODY bends about the hips; ARM follows three bones; HEAD has the ears'
  // bend and the coat's colours; TAIL takes its strands from aRest, because
  // its own positions change every frame.
  const FUR_VERT = `
    attribute float aShell;
    uniform float uShells;
    uniform float uFur;
    uniform vec3 uSway;
    varying vec3 vN;
    varying vec3 vV;
    varying vec3 vRest;
    varying float vShell;
    varying float vLen;
    varying float vAO;
    #ifdef TAIL
      attribute vec3 aRest;
    #else
      attribute float aLen;
      attribute float aAO;
    #endif
    #ifdef BODY
      uniform vec2 uLean;
      uniform float uBreath;
      uniform vec3 uHip;
    #endif
    #ifdef ARM
      attribute vec2 aBone;
      uniform mat4 uB0;
      uniform mat4 uB1;
      uniform mat4 uB2;
    #endif
    #ifdef HEAD
      attribute float aTint;
      attribute float aWhite;
      attribute float aBlush;
      attribute float aEar;
      varying float vTint;
      varying float vWhite;
      varying float vBlush;
      uniform vec2 uEarL;
      uniform vec2 uEarR;
      uniform vec3 uPivot;
    #endif
    mat3 rotXZ(float ax, float az) {
      float cx = cos(ax), sx = sin(ax), cz = cos(az), sz = sin(az);
      return mat3(cz, sz, 0.0, -sz, cz, 0.0, 0.0, 0.0, 1.0) * mat3(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx);
    }
    void main() {
      vec3 p = position;
      vec3 n = normal;
      vRest = position;
      vShell = aShell / max(1.0, uShells - 1.0);
      vec3 comb = vec3(0.0, -1.0, -0.15);
      #ifdef TAIL
        vRest = aRest;
        vLen = 1.0;
        vAO = 1.0;
        comb = vec3(0.0, -0.5, 0.0);
      #else
        vLen = aLen;
        vAO = aAO;
      #endif
      #ifdef BODY
        float w = smoothstep(0.1, 1.0, p.y);
        mat3 L = rotXZ(uLean.x * w, uLean.y * w);
        p = uHip + L * (p - uHip);
        n = L * n;
        p.y *= 1.0 + uBreath;
        p.xz *= 1.0 + uBreath * 0.7;
      #endif
      #ifdef ARM
        mat4 M = uB0 * (1.0 - aBone.x) + uB1 * (aBone.x - aBone.y) + uB2 * aBone.y;
        p = (M * vec4(p, 1.0)).xyz;
        n = normalize(mat3(M) * n);
      #endif
      #ifdef HEAD
        vTint = aTint;
        vWhite = aWhite;
        vBlush = aBlush;
        if (aEar != 0.0) {
          vec3 piv = vec3(aEar < 0.0 ? -uPivot.x : uPivot.x, uPivot.yz);
          vec2 a = (aEar < 0.0 ? uEarL : uEarR) * abs(aEar);
          mat3 R = rotXZ(a.x, a.y);
          p = piv + R * (p - piv);
          n = R * n;
        }
        // the coat grows away from the nose
        comb = normalize(position - vec3(0.0, -0.1, 0.75)) + vec3(0.0, -0.35, 0.0);
      #endif
      comb += uSway;
      comb -= n * dot(comb, n);
      vec3 dir = normalize(n + comb * vShell * 0.85);
      p += dir * (uFur * vLen * vShell);
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vN = normalize(normalMatrix * n);
      vV = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`;
  const FUR_FRAG = `
    uniform float uObj;
    uniform vec3 uBase;
    uniform vec3 uRim;
    uniform vec3 uRim2;
    uniform vec3 uLight;
    varying vec3 vN;
    varying vec3 vV;
    varying vec3 vRest;
    varying float vShell;
    varying float vLen;
    varying float vAO;
    uniform vec3 uCard; // light from the hovered card
    uniform vec3 uCardDir;
    #ifdef HEAD
      uniform vec3 uTint;
      uniform vec3 uWhite;
      uniform vec3 uBlushCol;
      uniform float uBlush;
      varying float vTint;
      varying float vWhite;
      varying float vBlush;
    #endif
    ${NOISE}
    #ifdef ARM
      // Pink pads on the sole, found from the arm's own unposed shape.
      float pads(vec3 r) {
        if (r.y > -0.6) return 0.0;
        float d = length((r.xz - vec2(0.0, 0.0)) / vec2(0.062, 0.05));
        d = min(d, length((vec2(abs(r.x), r.z) - vec2(0.03, 0.115)) / vec2(0.024, 0.031)));
        d = min(d, length((vec2(abs(r.x), r.z) - vec2(0.083, 0.082)) / vec2(0.023, 0.029)));
        return 1.0 - smoothstep(0.86, 1.06, d);
      }
    #endif
    void main() {
      float h = vShell;
      #ifdef ARM
        float pad = pads(vRest);
        if (pad > 0.4 && h > 0.001) discard;
      #endif
      vec3 q = vRest * uObj;
      float clump = noise(q * 10.0);
      if (h > 0.001) {
        if (vLen < 0.03) discard;
        float strand = noise(q * 74.0) * 0.6 + noise(q * 150.0 + 5.0) * 0.4;
        if (strand < mix(0.2, 0.74, pow(h, 0.85)) - (clump - 0.5) * 0.24) discard;
      }
      vec3 n = normalize(vN);
      if (!gl_FrontFacing) n = -n;
      float ndv = max(dot(n, normalize(vV)), 0.0);
      float wrap = max((dot(n, uLight) + 0.4) / 1.4, 0.0);
      vec3 base = uBase;
      float rimK = 1.0;
      float root = 0.26;
      #ifdef HEAD
        base = mix(mix(uBase, uWhite, vWhite), uTint, vTint);
        base = mix(base, uBlushCol, vBlush * uBlush * 0.6);
        rimK = 1.0 - 0.75 * max(vTint, vWhite);
        root = mix(0.26, 0.88, max(vTint, vWhite));
      #endif
      #ifdef ARM
        base = mix(base, vec3(0.93, 0.55, 0.6), pad);
        rimK *= 1.0 - pad;
        // creases between the toes
        float toe = smoothstep(0.1, 0.17, vRest.z) * step(vRest.y, -0.52);
        base *= 1.0 - 0.6 * toe * (1.0 - smoothstep(0.004, 0.016, abs(abs(vRest.x) - 0.05)));
      #endif
      // roots sit in the shade of the coat, tips catch the light
      float depth = mix(0.85, mix(root, 1.3, h), smoothstep(0.0, 0.3, vLen));
      float ao = vAO;
      #ifdef ARM
        depth = mix(depth, 1.05, pad);
        ao = max(ao, pad);
        wrap = max(wrap, pad * 0.55);
      #endif
      vec3 c = base * (0.34 + 1.1 * wrap) * depth * mix(0.3, 1.0, ao);
      // the low sun behind: warm light through the edge of the coat
      float rim = pow(1.0 - ndv, 2.3);
      vec3 rimCol = mix(uRim2, uRim, smoothstep(-0.95, -0.1, n.x + n.y * 0.5));
      c += rimCol * rim * rimK * (0.16 + 0.95 * h) * mix(0.25, 1.0, ao);
      c += vec3(1.0, 0.78, 0.6) * pow(wrap, 5.0) * 0.1 * h * rimK;
      // the card's own colour, washing over the side that faces it
      float cd = max(dot(n, uCardDir) * 0.75 + 0.25, 0.0);
      c += uCard * cd * cd * (0.05 + 0.4 * h + 0.5 * rim) * mix(0.3, 1.0, ao) * (0.66 - base * 0.3); // white fur is bright enough already
      gl_FragColor = vec4(c, 1.0);
    }`;

  // Plain smooth things: lids, collar, bell, nose, sunglasses, the ball.
  const SKIN_VERT = `
    varying vec3 vN;
    varying vec3 vV;
    varying vec3 vP;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal);
      vV = normalize(-mv.xyz);
      vP = position;
      gl_Position = projectionMatrix * mv;
    }`;
  const SKIN_FRAG = `
    uniform vec3 uBase;
    uniform vec3 uRim;
    uniform float uGloss;
    uniform vec3 uLight;
    uniform vec3 uCard;
    uniform vec3 uCardDir;
    #ifdef YARN
      uniform mat3 uTurn;
    #endif
    varying vec3 vN;
    varying vec3 vV;
    varying vec3 vP;
    void main() {
      vec3 n = normalize(vN);
      if (!gl_FrontFacing) n = -n;
      vec3 v = normalize(vV);
      float wrap = max((dot(n, uLight) + 0.4) / 1.4, 0.0);
      vec3 base = uBase;
      #ifdef YARN
        // wound thread: bundles of strands crossing over the ball, each strand
        // rounded (the normal rolls across it) and dark where it meets the next
        vec3 a = abs(vP);
        vec3 across = a.x > a.y && a.x > a.z ? vec3(0.0, 0.9, 0.45) : a.y > a.z ? vec3(-0.35, 0.0, 0.95) : vec3(0.8, 0.6, 0.0);
        float g = dot(vP, across) * 24.0;
        n = normalize(n + normalize(uTurn * across) * cos(g) * 0.55);
        wrap = max((dot(n, uLight) + 0.4) / 1.4, 0.0);
        base *= 0.5 + 0.6 * smoothstep(-1.0, 0.1, sin(g));
        base *= 0.94 + 0.06 * sin(dot(vP, across.zxy) * 90.0 + g);
      #endif
      vec3 c = base * (0.4 + 0.95 * wrap);
      c += uRim * pow(1.0 - max(dot(n, v), 0.0), 2.6) * 0.45;
      c += vec3(1.0, 0.95, 0.88) * pow(max(dot(n, normalize(uLight + v)), 0.0), 40.0) * uGloss;
      c += uCard * pow(max(dot(n, uCardDir), 0.0), 1.5) * (0.1 + base * 0.7);
      gl_FragColor = vec4(c, 1.0);
    }`;

  // Eyes: a domed cornea over an iris set slightly back. Fibres run out from a
  // big round pupil, amber at its edge, yellow, then an olive ring; light
  // pools low in the iris, opposite the highlight; the lid shades the top.
  const EYE_FRAG = `
    uniform vec2 uPupil;
    uniform float uPupilR;
    uniform float uR;
    uniform float uLidShade;
    uniform vec3 uCard;
    varying vec3 vN;
    varying vec3 vV;
    varying vec3 vP;
    ${NOISE}
    void main() {
      vec3 n = normalize(vN);
      vec3 v = normalize(vV);
      vec2 s = vP.xy / uR;
      vec2 p = s - (v.xy - n.xy * 0.35) * 0.07 * (1.0 - dot(s, s)); // set back
      float r = length(p);
      vec2 d = p / max(r, 0.001);
      vec2 q = p - uPupil;
      float pr = length(q) / uPupilR;
      float fibre = noise(vec3(d * 7.0, r * 1.6)) * 0.6 + noise(vec3(d * 17.0, r * 2.4 + 4.0)) * 0.4;
      vec3 col = mix(vec3(1.0, 0.56, 0.08), vec3(1.0, 0.84, 0.16), smoothstep(0.95, 1.45, pr + (fibre - 0.5) * 0.5));
      col = mix(col, vec3(0.72, 0.74, 0.16), smoothstep(0.72, 0.98, r + (fibre - 0.5) * 0.22));
      col *= 0.78 + 0.44 * fibre;
      col *= 1.0 - smoothstep(0.86, 1.0, r) * 0.7;
      col += vec3(1.0, 0.8, 0.25) * 0.38 * pow(max(dot(d, normalize(vec2(-0.45, -0.9))), 0.0), 3.0) * smoothstep(0.35, 0.8, r) * (1.0 - smoothstep(0.85, 1.0, r));
      float pupil = 1.0 - smoothstep(0.93, 1.03, pr);
      col = mix(col, vec3(0.018, 0.012, 0.014), pupil);
      col *= mix(1.0, 0.45, uLidShade * smoothstep(-0.25, 0.75, s.y));
      // on the cornea: a window, its bounce, the sun behind you, the card
      vec2 w = (s - vec2(0.3, 0.36)) / vec2(0.17, 0.2);
      float win = 1.0 - smoothstep(0.82, 1.0, length(w));
      float low = 1.0 - smoothstep(0.04, 0.085, length(s - vec2(-0.3, -0.34)));
      float rimLight = smoothstep(0.62, 0.95, length(s)) * (1.0 - smoothstep(0.95, 1.0, length(s)));
      col += vec3(1.0, 0.97, 0.92) * (win * 0.95 + low * 0.5);
      col += vec3(1.0, 0.5, 0.15) * rimLight * smoothstep(0.1, 0.9, -s.x) * 0.3;
      col += uCard * (rimLight * smoothstep(-0.2, 0.9, s.x) * 0.9 + 0.1);
      gl_FragColor = vec4(col, 1.0);
    }`;

  // The letters: soft matt clay. uS are spheres standing in for the cat and
  // its ball, for contact shade and a soft shadow from the key light.
  const LETTER_VERT = `
    attribute float aUp;
    varying vec3 vN;
    varying vec3 vW;
    varying float vUp;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vW = w.xyz;
      vN = normalize(mat3(modelMatrix) * normal);
      vUp = aUp;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`;
  const LETTER_FRAG = `
    uniform vec4 uS[SPHERES];
    uniform vec3 uBase;
    uniform vec3 uRim;
    uniform vec3 uLight;
    uniform vec3 uSun;
    uniform vec3 uCard;
    uniform vec3 uCardDir;
    uniform float uSunUp;
    varying vec3 vN;
    varying vec3 vW;
    varying float vUp;
    ${NOISE}
    void main() {
      vec3 n = normalize(vN);
      // the faintest thumb-marks, so it reads as something made
      n = normalize(n + (vec3(noise(vW * 9.0), noise(vW * 9.0 + 7.0), noise(vW * 9.0 + 13.0)) - 0.5) * 0.07);
      vec3 v = normalize(cameraPosition - vW);
      float occ = 1.0;
      float shadow = 1.0;
      for (int i = 0; i < SPHERES; i++) {
        vec3 o = uS[i].xyz - vW;
        float r = uS[i].w;
        float d2 = dot(o, o);
        float d = sqrt(d2);
        occ *= 1.0 - clamp(dot(n, o / d) * 0.8 + 0.2, 0.0, 1.0) * min(1.0, r * r / d2) * 0.85;
        float along = dot(o, uLight);
        float miss = sqrt(max(0.0, d2 - along * along));
        shadow *= 1.0 - smoothstep(r * 1.35 + along * 0.12, r * 0.55, miss) * step(0.0, along) * 0.62;
      }
      float key = max((dot(n, uLight) + 0.35) / 1.35, 0.0);
      vec3 sky = mix(vec3(0.24, 0.17, 0.2), vec3(0.5, 0.42, 0.36), n.y * 0.5 + 0.5);
      vec3 c = uBase * (sky * occ + vec3(1.0, 0.93, 0.84) * key * 0.84 * shadow * mix(0.5, 1.0, occ));
      // the sun: strongest on whatever is near it and turned towards it
      vec3 s = uSun - vW;
      float sd = length(s);
      float near = 1.0 / (1.0 + sd * sd * 0.22);
      float hit = max(dot(n, s / sd) * 0.85 + 0.15, 0.0);
      c += uRim * uBase * hit * near * 2.3 * mix(0.35, 1.0, occ) * uSunUp;
      // light bleeding through the thin edges
      float edge = pow(1.0 - max(dot(n, v), 0.0), 2.6);
      c += uRim * edge * (0.12 + near * 0.95) * mix(0.3, 1.0, occ) * uSunUp;
      c += vec3(1.0, 0.95, 0.88) * pow(max(dot(n, normalize(uLight + v)), 0.0), 26.0) * 0.1 * shadow;
      float cd = max(dot(n, uCardDir), 0.0);
      c += uCard * uBase * (cd * cd * 0.75 + edge * 0.35) * occ;
      // the feet of the letters sink into the dusk
      c *= mix(vec3(0.66, 0.6, 0.62), vec3(1.0), smoothstep(-0.32, 0.34, vUp));
      gl_FragColor = vec4(c, 1.0);
    }`;

  // The sun: a disc that dissolves into drifting bands of haze low down.
  const QUAD_VERT = `
    varying vec2 vUv2;
    void main() {
      vUv2 = position.xy * 2.0;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`;
  const SUN_FRAG = `
    uniform float uTime;
    uniform float uUp;
    uniform float uPx;
    uniform vec3 uHot;
    uniform vec3 uMid;
    uniform vec3 uLow;
    uniform float uNight; // 0 sun, 1 moon
    varying vec2 vUv2;
    ${NOISE}
    float fbm(vec3 p) {
      return noise(p) * 0.55 + noise(p * 2.1 + 3.0) * 0.3 + noise(p * 4.3 + 9.0) * 0.15;
    }
    float crater(vec2 p, vec2 at, float size) {
      vec2 q = (p - at) / size;
      float d = length(q);
      float wall = smoothstep(0.55, 0.95, d) * (1.0 - smoothstep(0.95, 1.3, d));
      return wall * dot(q / max(d, 0.001), vec2(0.7, -0.7)) * 0.16 - (1.0 - smoothstep(0.6, 1.0, d)) * 0.07;
    }
    void main() {
      vec2 p = vUv2 * 1.08;
      float r = length(p);
      float a = 1.0 - smoothstep(1.0 - uPx, 1.0 + uPx, r);
      float t = p.y * 0.5 + 0.5;
      vec3 c = mix(uLow, uMid, smoothstep(0.12, 0.55, t));
      c = mix(c, uHot, smoothstep(0.5, 1.02, t));
      c += uHot * pow(r, 7.0) * 0.16 * smoothstep(-0.2, 0.8, p.y);
      c *= 0.97 + 0.06 * fbm(vec3(p * 3.5, uTime * 0.03));
      // the moon: soft-edged seas and a few shallow craters lit from the left
      vec2 w = p + (vec2(noise(vec3(p * 3.1, 1.0)), noise(vec3(p * 3.1, 8.0))) - 0.5) * 0.28;
      float seas = 0.0;
      seas = max(seas, 1.0 - smoothstep(0.55, 1.15, length((w - vec2(-0.42, 0.44)) / vec2(0.36, 0.26))));
      seas = max(seas, 1.0 - smoothstep(0.55, 1.15, length((w - vec2(0.16, 0.62)) / vec2(0.24, 0.17))));
      seas = max(seas, 1.0 - smoothstep(0.55, 1.15, length((w - vec2(-0.72, 0.02)) / vec2(0.2, 0.3))));
      seas = max(seas, 1.0 - smoothstep(0.55, 1.15, length((w - vec2(0.7, 0.22)) / vec2(0.2, 0.28))));
      vec3 m = min(c * 1.12, 1.0) * (1.0 - seas * vec3(0.12, 0.14, 0.17));
      m *= 1.0 + crater(p, vec2(0.52, 0.6), 0.11) + crater(p, vec2(-0.1, 0.83), 0.07) + crater(p, vec2(-0.66, 0.5), 0.06)
        + crater(p, vec2(0.82, -0.08), 0.09) + crater(p, vec2(-0.87, -0.2), 0.07) + crater(p, vec2(0.36, 0.84), 0.045) + crater(p, vec2(0.7, 0.42), 0.04);
      m *= 1.0 - 0.22 * pow(min(r, 1.0), 5.0);
      c = mix(c, m, uNight);
      float band = fbm(vec3(p.x * 1.25 + uTime * 0.018, p.y * 8.5, uTime * 0.012));
      float low = smoothstep(0.42, -0.55, p.y);
      a *= 1.0 - smoothstep(0.62 - low * 0.32, 0.78 - low * 0.2, band) * smoothstep(0.55, 0.0, p.y) * mix(0.9, 0.55, uNight);
      a *= smoothstep(-0.98, -0.12, p.y + (band - 0.5) * 0.35);
      gl_FragColor = vec4(c, a * uUp);
    }`;

  // What the sun does to the air, drawn small behind the whole page: a glow,
  // slow faint shafts, long thin haze.
  const SKY_FRAG = `
    precision highp float;
    uniform vec2 uRes;
    uniform vec3 uSun; // px, px, radius
    uniform float uTime;
    uniform float uUp;
    uniform vec3 uAir;
    ${NOISE}
    void main() {
      vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
      vec2 q = (px - uSun.xy) / uSun.z;
      float d = length(q);
      vec2 dir = q / max(d, 0.001);
      float shafts = noise(vec3(dir * 3.2, uTime * 0.035)) * noise(vec3(dir * 7.5 + 4.0, uTime * 0.05));
      float glow = exp(-d * 1.05) * 0.62 + exp(-d * 0.42) * 0.17;
      glow *= mix(1.0, 0.45 + shafts * 2.3, smoothstep(0.7, 2.4, d));
      float haze = noise(vec3(q.x * 0.55 + uTime * 0.02, q.y * 2.6, uTime * 0.015)) * 0.65 + noise(vec3(q.x * 1.3 - uTime * 0.015, q.y * 6.0, 3.0)) * 0.35;
      glow += smoothstep(0.42, 0.85, haze) * exp(-abs(q.y - 0.55) * 1.1) * exp(-d * 0.33) * 0.2;
      vec3 c = vec3(0.0784, 0.0627, 0.047) + uAir * glow * 0.62 * uUp + vec3(0.5, 0.1, 0.16) * exp(-d * 0.55) * 0.08 * uUp;
      c = mix(vec3(0.0784, 0.0627, 0.047), c, smoothstep(1.0, 0.72, px.y / uRes.y));
      gl_FragColor = vec4(c, 1.0);
    }`;

  const HEART = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21.2l8.8-8.8a5.5 5.5 0 0 0 0-7.8z"/></svg>';

  // ---------- maths ----------
  const rand = (min, max) => min + Math.random() * (max - min);
  // Frame-rate independent ease of `a` toward `b`.
  const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
  const lerp = (a, b, k) => a + (b - a) * k;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smoothstep = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  // 0 -> 1 -> 0 bump over u = 0..1, 0 outside.
  const bump = (u) => (u > 0 && u < 1 ? Math.sin(u * Math.PI) : 0);
  const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
  function smin(a, b, k) {
    const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
    return b + (a - b) * h - k * h * (1 - h);
  }
  const smax = (a, b, k) => -smin(-a, -b, k);

  // ---------- distance fields ----------
  function sdEll(x, y, z, cx, cy, cz, rx, ry, rz) {
    x -= cx;
    y -= cy;
    z -= cz;
    const k0 = len3(x / rx, y / ry, z / rz);
    const k1 = len3(x / (rx * rx), y / (ry * ry), z / (rz * rz));
    return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
  }
  function sdCap(x, y, z, a, b, r) {
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const h = clamp((px * ux + py * uy + pz * uz) / (ux * ux + uy * uy + uz * uz), 0, 1);
    return len3(px - ux * h, py - uy * h, pz - uz * h) - r;
  }
  // Cone along +y from radius r1 at y=0 to r2 at y=h, rounded.
  function sdRoundCone(x, y, z, r1, r2, h) {
    const b = (r1 - r2) / h;
    const a = Math.sqrt(1 - b * b);
    const qx = Math.sqrt(x * x + z * z);
    const k = -b * qx + a * y;
    if (k < 0) return Math.sqrt(qx * qx + y * y) - r1;
    if (k > a * h) return Math.sqrt(qx * qx + (y - h) * (y - h)) - r2;
    return qx * a + y * b - r1;
  }

  // Head, in its own space (scaled by HEAD_SCALE about HEAD_POS).
  const HEAD_SCALE = 0.8;
  const HEAD_POS = [0, 1.06, 0.15];
  const EAR_BASE = [0.33, 0.37, -0.04]; // mirrored in x, tilted outward
  const EAR_COS = Math.cos(0.32);
  const EAR_SIN = Math.sin(0.32);
  const ear = { ly: 0, outer: 0, inner: 0, d: 0 }; // earParts' result
  function earParts(x, y, z, s) {
    const dx = x - s * EAR_BASE[0], dy = y - EAR_BASE[1], lz = z - EAR_BASE[2];
    const lx = dx * EAR_COS - dy * s * EAR_SIN;
    const ly = dx * s * EAR_SIN + dy * EAR_COS;
    ear.ly = ly;
    ear.outer = sdRoundCone(lx, ly, lz / 0.5, 0.25, 0.06, 0.46) * 0.5;
    // the cupped front
    ear.inner = ear.outer < 0.08 ? sdRoundCone(lx, ly - 0.06, (lz - 0.08) / 0.32, 0.16, 0.04, 0.32) * 0.32 : 1;
    ear.d = smax(ear.outer, -ear.inner, 0.025);
    return ear;
  }
  // The head without its ears: a wide, round, chubby face.
  function faceSDF(x, y, z) {
    let d = sdEll(x, y, z, 0, 0, 0, 0.72, 0.6, 0.6);
    if (d < -0.15) return d;
    for (let s = -1; s <= 1; s += 2) {
      d = smin(d, sdEll(x, y, z, s * 0.4, -0.18, 0.14, 0.36, 0.26, 0.3), 0.14); // cheek
      d = smin(d, sdEll(x, y, z, s * 0.09, -0.19, 0.48, 0.14, 0.11, 0.12), 0.07); // whisker pad
    }
    return smin(d, sdEll(x, y, z, 0, -0.29, 0.45, 0.11, 0.08, 0.09), 0.07); // chin
  }
  function headSDF(x, y, z) {
    const far = len3(x, y - 0.18, z) - 0.95;
    if (far > 0.06) return far; // only the sign matters out here
    const d = faceSDF(x, y, z);
    if (d < -0.15) return d;
    return smin(d, earParts(x, y, z, x < 0 ? -1 : 1).d, 0.09);
  }

  // Sitting body in root space: floor at y = 0, facing +z. The torso has its
  // own frame (origin at the hips, +z to the shoulders), pitched up.
  const HIP = [0, 0.36, -0.2];
  const PC = Math.cos(-0.6);
  const PS = Math.sin(-0.6);
  const torsoPoint = (x, y, z) => [x, HIP[1] + y * PC - z * PS, HIP[2] + y * PS + z * PC];
  function torsoSDF(x, y, z) {
    let d = sdEll(x, y, z, 0, 0.06, 0.26, 0.42, 0.4, 0.5);
    if (d < -0.12) return d;
    d = smin(d, sdEll(x, y, z, 0, 0.1, 0.48, 0.37, 0.38, 0.28), 0.15); // chest
    d = smin(d, sdEll(x, y, z, 0, -0.1, 0.26, 0.37, 0.3, 0.4), 0.15); // belly
    for (let s = -1; s <= 1; s += 2) d = smin(d, sdEll(x, y, z, s * 0.24, -0.02, 0.06, 0.3, 0.36, 0.36), 0.16); // haunch
    return d;
  }
  const NECK = [torsoPoint(0, 0.14, 0.45), [0, HEAD_POS[1] - 0.12, HEAD_POS[2]]];
  function bodySDF(x, y, z) {
    const dy = y - HIP[1], dz = z - HIP[2];
    let d = torsoSDF(x, dy * PC + dz * PS, -dy * PS + dz * PC);
    if (d < -0.12) return d;
    d = smin(d, sdCap(x, y, z, NECK[0], NECK[1], 0.27), 0.12);
    for (let s = -1; s <= 1; s += 2) d = smin(d, sdEll(x, y, z, s * 0.33, 0.09, 0.22, 0.14, 0.1, 0.22), 0.07); // hind foot
    return Math.max(d, -y);
  }

  // Arms: modelled straight down from the shoulder, posed by three bones.
  const ARM_UP = 0.3;
  const ARM_LO = 0.3;
  const WRIST_Y = 0.1; // height of the wrist with the paw flat on the floor
  const SHOULDER = [0.18, 0.56, 0.25];
  const PAW_REST = [0.165, WRIST_Y, 0.43];
  function armSDF(x, y, z) {
    let d = sdCap(x, y, z, [0, 0.04, 0], [0, -ARM_UP, 0], 0.15);
    d = smin(d, sdCap(x, y, z, [0, -ARM_UP, 0], [0, -ARM_UP - ARM_LO, 0], 0.122), 0.06);
    d = smin(d, sdEll(x, y, z, 0, -0.605, 0.045, 0.145, 0.105, 0.18), 0.05); // paw
    return smax(d, -(y + ARM_UP + ARM_LO + WRIST_Y), 0.03); // flat sole
  }

  // Ambient occlusion: step out along the normal, see how crowded it is.
  function aoFrom(scene, x, y, z, nx, ny, nz) {
    let occ = 0, sca = 1;
    for (let i = 1; i <= 5; i++) {
      const h = 0.028 * i;
      occ += (h - scene(x + nx * h, y + ny * h, z + nz * h)) * sca;
      sca *= 0.7;
    }
    return clamp(1 - 3 * occ, 0, 1);
  }
  const headRough = (x, y, z) => sdEll(x, y, z, HEAD_POS[0], HEAD_POS[1], HEAD_POS[2], 0.72 * HEAD_SCALE, 0.6 * HEAD_SCALE, 0.6 * HEAD_SCALE);
  const armRough = (x, y, z) => sdCap(Math.abs(x), y, z, SHOULDER, PAW_REST, 0.12);
  const bodyScene = (x, y, z) => Math.min(bodySDF(x, y, z), headRough(x, y, z), armRough(x, y, z) + 0.03, y + 0.03);
  const headScene = (x, y, z) =>
    Math.min(headSDF(x, y, z), bodySDF(x * HEAD_SCALE, HEAD_POS[1] + y * HEAD_SCALE, HEAD_POS[2] + z * HEAD_SCALE) / HEAD_SCALE);

  // ---------- per-vertex coat ----------
  const BODY_ATTRS = [["aLen", 1], ["aAO", 1]];
  function bodyCoat(x, y, z, nx, ny, nz) {
    const ruff = smoothstep(0.35, 0.65, y) * smoothstep(0.1, 0.4, z) * (1 - smoothstep(0.15, 0.35, Math.abs(x)));
    const floor = smoothstep(0.02, 0.2, y);
    return [(0.45 + 0.55 * floor) * (1 + 0.45 * ruff), aoFrom(bodyScene, x, y, z, nx, ny, nz)];
  }
  const ARM_ATTRS = [["aLen", 1], ["aAO", 1], ["aBone", 2]];
  function armCoat(x, y) {
    const elbow = smoothstep(-ARM_UP + 0.11, -ARM_UP - 0.11, y);
    const wrist = smoothstep(-ARM_UP - ARM_LO + 0.09, -ARM_UP - ARM_LO + 0.01, y);
    return [lerp(0.95, 0.42, smoothstep(-0.36, -0.58, y)), 1 - 0.45 * smoothstep(-0.12, 0.1, y), elbow, wrist];
  }
  const HEAD_ATTRS = [["aLen", 1], ["aAO", 1], ["aTint", 1], ["aWhite", 1], ["aBlush", 1], ["aEar", 1]];
  function headCoat(x, y, z, nx, ny, nz) {
    const ax = Math.abs(x);
    let white = 0, blush = 0, tint = 0, earW = 0, len = 1;
    if (z > 0.2) {
      const muzzle = sdEll(x, y, z, 0, -0.19, 0.5, 0.28, 0.2, 0.21);
      const brow = sdEll(ax, y, z, 0.21, 0.28, 0.52, 0.075, 0.05, 0.08);
      white = 1 - smoothstep(-0.015, 0.015, Math.min(muzzle, brow));
      blush = (1 - smoothstep(-0.06, 0.05, sdEll(ax, y, z, 0.42, -0.12, 0.42, 0.13, 0.09, 0.2))) * (1 - white);
      // short on the face, none where the eyes, nose and mouth are
      const front = smoothstep(0.2, 0.5, z);
      len = lerp(1.1, 0.42, front * (1 - smoothstep(0.32, 0.62, len3(ax * 0.8, y + 0.02, 0))));
      len = Math.min(len, lerp(0.3, 1.1, smoothstep(-0.02, 0.08, muzzle)));
      len = Math.min(len, lerp(0.22, 1.1, smoothstep(-0.01, 0.07, brow)));
      len *= smoothstep(0.15, 0.205, len3(ax - 0.26, y - 0.03, 0));
      len *= smoothstep(0.065, 0.14, len3(x * 0.75, (y + 0.17) * 1.1, 0));
    }
    const p = earParts(x, y, z, x < 0 ? -1 : 1);
    if (p.outer < 0.06) {
      // Bend weight only for what stands out from the face: the skin round
      // the ear's base has to stay put, or it swells when the ear turns.
      earW = smoothstep(-0.02, 0.16, p.ly) * (1 - smoothstep(0.02, 0.06, p.outer)) * smoothstep(0.005, 0.08, faceSDF(x, y, z)) * (x < 0 ? -1 : 1);
      tint = (1 - smoothstep(0, 0.035, Math.abs(p.inner))) * smoothstep(0, 0.08, p.ly) * (p.outer < 0.03 ? 1 : 0);
      len *= lerp(1, tint > 0.4 ? 0.3 : 0.5, smoothstep(0.02, 0.16, p.ly));
    }
    return [len, aoFrom(headScene, x, y, z, nx, ny, nz), tint, white, blush, earW];
  }

  // ---------- meshing ----------
  // Runs a generator in ~8ms slices, so building never freezes the page.
  // Yields via MessageChannel: no 4ms clamp, not throttled in background tabs.
  function runSliced(gen) {
    return new Promise((resolve) => {
      const ch = new MessageChannel();
      function slice() {
        const end = performance.now() + 8;
        let r;
        while (!(r = gen.next()).done) {
          if (performance.now() > end) return void ch.port2.postMessage(0);
        }
        ch.port1.onmessage = null;
        resolve(r.value);
      }
      ch.port1.onmessage = slice;
      slice();
    });
  }

  // Naive surface nets. `coat(x,y,z,nx,ny,nz)` returns the extra vertex
  // attributes described by `attrs`. The box must enclose the whole shape.
  function* surfaceNet(THREE, sdf, min, max, step, attrs, coat, reach = 0.25) {
    const nx = Math.ceil((max[0] - min[0]) / step) + 1;
    const ny = Math.ceil((max[1] - min[1]) / step) + 1;
    const nz = Math.ceil((max[2] - min[2]) / step) + 1;
    const at = (i, j, k) => i + nx * (j + ny * k);
    const F = new Float32Array(nx * ny * nz);
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) F[at(i, j, k)] = sdf(min[0] + i * step, min[1] + j * step, min[2] + k * step);
      yield;
    }
    const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
    const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    const V = new Int32Array(nx * ny * nz).fill(-1);
    const pos = [], nor = [], ext = [];
    const cv = new Float32Array(8);
    const e = step * reach;
    for (let k = 0; k < nz - 1; k++) {
      for (let j = 0; j < ny - 1; j++) {
        for (let i = 0; i < nx - 1; i++) {
          let inside = 0;
          for (let c = 0; c < 8; c++) {
            cv[c] = F[at(i + C[c][0], j + C[c][1], k + C[c][2])];
            if (cv[c] < 0) inside++;
          }
          if (inside === 0 || inside === 8) continue;
          let sx = 0, sy = 0, sz = 0, n = 0;
          for (const [a, b] of E) {
            if (cv[a] < 0 === cv[b] < 0) continue;
            const t = cv[a] / (cv[a] - cv[b]);
            sx += C[a][0] + t * (C[b][0] - C[a][0]);
            sy += C[a][1] + t * (C[b][1] - C[a][1]);
            sz += C[a][2] + t * (C[b][2] - C[a][2]);
            n++;
          }
          let x = min[0] + (i + sx / n) * step;
          let y = min[1] + (j + sy / n) * step;
          let z = min[2] + (k + sz / n) * step;
          let gx = 0, gy = 0, gz = 0;
          for (let it = 0; it < 2; it++) {
            gx = sdf(x + e, y, z) - sdf(x - e, y, z);
            gy = sdf(x, y + e, z) - sdf(x, y - e, z);
            gz = sdf(x, y, z + e) - sdf(x, y, z - e);
            const gl = len3(gx, gy, gz) / (2 * e);
            if (it === 1 || gl < 1e-6) break;
            const move = clamp(sdf(x, y, z) / (gl * gl), -step * 0.5, step * 0.5) / (2 * e); // onto the surface
            x -= gx * move;
            y -= gy * move;
            z -= gz * move;
          }
          const gl = len3(gx, gy, gz) || 1;
          V[at(i, j, k)] = pos.length / 3;
          pos.push(x, y, z);
          nor.push(gx / gl, gy / gl, gz / gl);
          ext.push(coat(x, y, z, gx / gl, gy / gl, gz / gl));
        }
        yield;
      }
    }
    const idx = [];
    const quad = (a, b, c, d, out) => {
      if (a < 0 || b < 0 || c < 0 || d < 0) return;
      if (out) idx.push(a, b, c, a, c, d);
      else idx.push(a, c, b, a, d, c);
    };
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const inA = F[at(i, j, k)] < 0;
          if (i < nx - 1 && j > 0 && k > 0 && inA !== F[at(i + 1, j, k)] < 0)
            quad(V[at(i, j - 1, k - 1)], V[at(i, j, k - 1)], V[at(i, j, k)], V[at(i, j - 1, k)], inA);
          if (j < ny - 1 && i > 0 && k > 0 && inA !== F[at(i, j + 1, k)] < 0)
            quad(V[at(i - 1, j, k - 1)], V[at(i - 1, j, k)], V[at(i, j, k)], V[at(i, j, k - 1)], inA);
          if (k < nz - 1 && i > 0 && j > 0 && inA !== F[at(i, j, k + 1)] < 0)
            quad(V[at(i - 1, j - 1, k)], V[at(i, j - 1, k)], V[at(i, j, k)], V[at(i - 1, j, k)], inA);
        }
      }
      yield;
    }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    let o = 0;
    for (const [name, size] of attrs) {
      const a = new Float32Array(ext.length * size);
      for (let i = 0; i < ext.length; i++) for (let c = 0; c < size; c++) a[i * size + c] = ext[i][o + c];
      geo.setAttribute(name, new THREE.BufferAttribute(a, size));
      o += size;
    }
    geo.setIndex(idx);
    return geo;
  }

  // ---------- letters ----------
  // A glyph's signed distance in em (inside < 0), x from the letter's origin,
  // y up from the baseline.
  function glyphField(ch, font) {
    const EM = 260, PAD = 34, UP = 220, DOWN = 80;
    const cv = document.createElement("canvas");
    const g = cv.getContext("2d", { willReadFrequently: true });
    const f = font.replace("SIZE", EM);
    g.font = f;
    const m = g.measureText(ch);
    const W = Math.ceil(Math.max(m.width, m.actualBoundingBoxRight || 0)) + PAD * 2;
    const H = UP + DOWN + PAD;
    cv.width = W;
    cv.height = H;
    g.font = f;
    g.fillText(ch, PAD, UP + PAD / 2);
    const px = g.getImageData(0, 0, W, H).data;
    // exact Euclidean distance, rows then columns (Felzenszwalb)
    const INF = 1e9;
    const pass = (src, n, get, set) => {
      const v = new Int32Array(n), z = new Float64Array(n + 1), fv = new Float64Array(n);
      for (let i = 0; i < n; i++) fv[i] = get(i);
      let k = 0;
      z[0] = -INF;
      z[1] = INF;
      for (let i = 1; i < n; i++) {
        let s;
        do {
          const p = v[k];
          s = (fv[i] + i * i - fv[p] - p * p) / (2 * i - 2 * p);
        } while (s <= z[k] && --k > -1);
        k++;
        v[k] = i;
        z[k] = s;
        z[k + 1] = INF;
      }
      k = 0;
      for (let i = 0; i < n; i++) {
        while (z[k + 1] < i) k++;
        set(i, (i - v[k]) * (i - v[k]) + fv[v[k]]);
      }
    };
    const edt = (inside) => {
      const d = new Float64Array(W * H);
      for (let i = 0; i < W * H; i++) d[i] = px[i * 4 + 3] > 127 === inside ? 0 : 1e8;
      for (let x = 0; x < W; x++) pass(d, H, (y) => d[y * W + x], (y, q) => (d[y * W + x] = q));
      for (let y = 0; y < H; y++) pass(d, W, (x) => d[y * W + x], (x, q) => (d[y * W + x] = q));
      return d;
    };
    const toIn = edt(true), toOut = edt(false);
    let F = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) F[i] = Math.sqrt(toIn[i]) - Math.sqrt(toOut[i]);
    for (let it = 0; it < 3; it++) {
      // soften the pixel steps
      const G = F.slice();
      for (let y = 1; y < H - 1; y++)
        for (let x = 1; x < W - 1; x++) {
          const i = y * W + x;
          G[i] = (F[i] * 4 + (F[i - 1] + F[i + 1] + F[i - W] + F[i + W]) * 2 + F[i - W - 1] + F[i - W + 1] + F[i + W - 1] + F[i + W + 1]) / 16;
        }
      F = G;
    }
    const at = (x, y) => {
      const u = clamp(x * EM + PAD - 0.5, 0, W - 1.001), v = clamp(UP + PAD / 2 - y * EM - 0.5, 0, H - 1.001);
      const i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * W + i;
      return ((F[k] * (1 - a) + F[k + 1] * a) * (1 - b) + (F[k + W] * (1 - a) + F[k + W + 1] * a) * b) / EM;
    };
    return { at, width: m.width / EM, blank: !px.some((_, i) => i % 4 === 3 && px[i] > 127) };
  }
  // Extruded with generous rounded edges; z from -LETTER_D to LETTER_D.
  const LETTER_D = 0.27;
  const LETTER_R = 0.05;
  function letterSDF(field) {
    return (x, y, z) => {
      const a = field.at(x, y) + LETTER_R;
      const b = Math.abs(z) - LETTER_D + LETTER_R;
      return Math.min(Math.max(a, b), 0) + Math.hypot(Math.max(a, 0), Math.max(b, 0)) - LETTER_R;
    };
  }

  // ---------- mount ----------
  // opts: accent; poster / ball / hit / links elements; layout() -> where the
  // cat sits, the ball rests and each letter is, in poster pixels; chars and
  // letters (their elements); backdrop: the element to draw the sky in.
  function mount(opts) {
    const THREE = window.THREE;
    if (!THREE) return false;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch (err) {
      return false;
    }
    const { poster, backdrop, ball: ballBtn, hit, links, layout } = opts;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const accent = new THREE.Color(opts.accent || "#FF7A1A");
    const V3 = THREE.Vector3;
    const v3 = (a) => new V3(a[0], a[1], a[2]);

    const canvas = renderer.domElement;
    canvas.className = "cat3d-canvas";
    canvas.setAttribute("aria-hidden", "true");
    poster.appendChild(canvas);
    renderer.setClearColor(0x000000, 0);
    // supersampled on ordinary screens: fur is made of very small things
    let dpr = clamp(window.devicePixelRatio || 1, 1.5, 2);

    const scene = new THREE.Scene();
    const FOV = 20;
    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);

    // ---------- layout: world units <-> poster pixels ----------
    // The cat's root is the world origin, at the perch the page reports. The
    // camera looks straight ahead; at z = REF one unit is `unit` pixels.
    // REF is the front face of the letters, which so line up with the page's.
    const REF = 0.5;
    const view = { ox: 0, oy: 0, unit: 100, px: 0, py: 0 };
    const eye0 = new V3(); // the camera at rest; it slides with the pointer
    const slide = { x: 0, y: 0 };
    function aim() {
      // Off-axis: move the eye, keep the z = REF plane where it was.
      camera.position.set(eye0.x + slide.x, eye0.y + slide.y, eye0.z);
      const half = Math.tan((FOV * Math.PI) / 360) * (eye0.z - REF);
      camera.updateProjectionMatrix();
      camera.projectionMatrix.elements[8] = -slide.x / (half * camera.aspect);
      camera.projectionMatrix.elements[9] = -slide.y / half;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
    const ballHome = new V3();
    let ballR = 0.12;
    function worldAt(px, py, z, out) {
      const k = (eye0.z - z) / (eye0.z - REF);
      out.x = eye0.x + ((px - view.px) / view.unit - eye0.x) * k;
      out.y = eye0.y + ((view.py - py) / view.unit - eye0.y) * k;
      out.z = z;
      return out;
    }
    function resize() {
      const l = layout();
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      view.ox = canvas.offsetLeft;
      view.oy = canvas.offsetTop;
      view.unit = l.em * 0.94;
      view.px = l.perchX;
      view.py = l.perchY;
      const dist = h / view.unit / (2 * Math.tan((FOV * Math.PI) / 360));
      eye0.set((view.ox + w / 2 - l.perchX) / view.unit, (l.perchY - view.oy - h / 2) / view.unit, REF + dist);
      aim();
      worldAt(l.ballX, l.ballY, REF, ballHome);
      ballR = l.ballR / view.unit;
      placeLetters(l);
      // the sun, well behind everything
      worldAt(l.perchX, l.perchY - 1.02 * l.em, SUN_Z, sunAt);
      const sunR = (0.93 * l.em) / view.unit * ((eye0.z - SUN_Z) / (eye0.z - REF));
      sun.position.copy(sunAt);
      sun.scale.setScalar(sunR * 2 * 1.08);
      sunMat.uniforms.uPx.value = 1.2 / (0.93 * l.em * dpr);
      letterShared.uSun.value.set(sunAt.x, sunAt.y, -1.3);
      sizeSky(l);
      const u = view.unit;
      hit.style.cssText = `left:${l.perchX - 0.68 * u}px;top:${l.perchY - 1.85 * u}px;width:${1.36 * u}px;height:${1.85 * u}px`;
    }

    // ---------- materials ----------
    const light = new V3(-0.42, 0.62, 0.66).normalize();
    const MAX_SHELLS = 24;
    let shells = canHover ? 22 : 14;
    const shared = {
      uShells: { value: shells },
      uSway: { value: new V3() },
      uFur: { value: 0.054 },
      uBase: { value: new THREE.Color("#151113") },
      uRim: { value: new THREE.Color() }, // set by the time of day, as is uRim2
      uRim2: { value: new THREE.Color() },
      uLight: { value: light },
      uCard: { value: new THREE.Color(0, 0, 0) },
      uCardDir: { value: new V3(0.9, 0, 0.45).normalize() },
    };
    const furMat = (kind, uniforms) =>
      new THREE.ShaderMaterial({
        uniforms: Object.assign({}, shared, { uObj: { value: 1 } }, uniforms),
        defines: { [kind]: "" },
        vertexShader: FUR_VERT,
        fragmentShader: FUR_FRAG,
      });
    const bodyMat = furMat("BODY", { uLean: { value: new THREE.Vector2() }, uBreath: { value: 0 }, uHip: { value: new V3(0, 0.15, -0.15) } });
    const tailMat = furMat("TAIL", { uFur: { value: 0.05 } });
    const headMat = furMat("HEAD", {
      uObj: { value: HEAD_SCALE },
      uFur: { value: 0.054 / HEAD_SCALE },
      uTint: { value: new THREE.Color("#E58E9F") },
      uWhite: { value: new THREE.Color("#F0E8E0") },
      uBlushCol: { value: new THREE.Color("#FF7F9C") },
      uBlush: { value: 0 },
      uEarL: { value: new THREE.Vector2() },
      uEarR: { value: new THREE.Vector2() },
      uPivot: { value: v3(EAR_BASE) },
    });
    const skin = (base, gloss, defines, rim) =>
      new THREE.ShaderMaterial({
        uniforms: { uBase: { value: new THREE.Color(base) }, uRim: rim ? { value: new THREE.Color(rim) } : shared.uRim, uGloss: { value: gloss }, uLight: { value: light }, uCard: shared.uCard, uCardDir: shared.uCardDir, uTurn: { value: new THREE.Matrix3() } },
        defines: defines || {},
        vertexShader: SKIN_VERT,
        fragmentShader: SKIN_FRAG,
        side: THREE.DoubleSide,
      });
    const lidMat = furMat("LID", { uObj: { value: HEAD_SCALE }, uFur: { value: 0.05 } });
    const collarMat = skin(accent.clone().multiplyScalar(0.92), 0.15);
    const eyeMat = new THREE.ShaderMaterial({
      uniforms: { uPupil: { value: new THREE.Vector2() }, uPupilR: { value: 0.5 }, uR: { value: 0.15 }, uLidShade: { value: 0 }, uCard: shared.uCard },
      vertexShader: SKIN_VERT,
      fragmentShader: EYE_FRAG,
    });

    // ---------- scene graph ----------
    const add = (parent, geo, mat, pos, scale, rot) => {
      const m = new THREE.Mesh(geo, mat);
      if (pos) m.position.set(pos[0], pos[1], pos[2]);
      if (scale) m.scale.set(scale[0], scale[1], scale[2]);
      if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
      parent.add(m);
      return m;
    };
    const sphere = (r, w = 28, h = 20) => new THREE.SphereGeometry(r, w, h);
    const cat = new THREE.Group(); // hop, squash
    scene.add(cat);

    // ---- sun ----
    const SUN_Z = -2.6;
    const sunAt = new V3();
    const sunMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uUp: { value: 0 }, uPx: { value: 0.005 }, uHot: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uNight: { value: 0 } },
      vertexShader: QUAD_VERT,
      fragmentShader: SUN_FRAG,
      // blended, but drawn first with the solid things ("transparent" ones go last)
      blending: THREE.CustomBlending,
      blendSrcAlpha: THREE.OneFactor,
      depthWrite: false,
      depthTest: false,
    });
    const sun = add(scene, new THREE.PlaneGeometry(1, 1), sunMat);
    sun.renderOrder = -10;

    // ---- sky: a second, tiny canvas behind the whole page ----
    const sky = (() => {
      const cv = document.createElement("canvas");
      cv.className = "sky";
      cv.setAttribute("aria-hidden", "true");
      const gl = cv.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
      if (!gl) return null;
      const make = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return s;
      };
      const prog = gl.createProgram();
      gl.attachShader(prog, make(gl.VERTEX_SHADER, "attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }"));
      gl.attachShader(prog, make(gl.FRAGMENT_SHADER, SKY_FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.bindAttribLocation(prog, 0, "p");
      gl.vertexAttribPointer(gl.getAttribLocation(prog, "p"), 2, gl.FLOAT, false, 0, 0);
      const u = (n) => gl.getUniformLocation(prog, n);
      return { cv, gl, uRes: u("uRes"), uSun: u("uSun"), uTime: u("uTime"), uUp: u("uUp"), uAir: u("uAir"), sun: [0, 0, 1], frame: 0 };
    })();
    if (sky) backdrop.prepend(sky.cv);
    function sizeSky(l) {
      if (!sky) return;
      const K = 0.3; // it's all soft: a third of the pixels is plenty
      const r = sky.cv.getBoundingClientRect(), p = poster.getBoundingClientRect();
      sky.cv.width = Math.max(2, Math.round(r.width * K));
      sky.cv.height = Math.max(2, Math.round(r.height * K));
      sky.gl.viewport(0, 0, sky.cv.width, sky.cv.height);
      sky.sun = [(p.left - r.left + l.perchX) * K, (p.top - r.top + l.perchY - 1.02 * l.em) * K, 0.93 * l.em * K];
      sky.frame = 0;
    }
    function drawSky(t, up) {
      if (!sky || sky.frame++ % 2) return; // every other frame
      const g = sky.gl;
      const k = (eye0.z - SUN_Z) / (eye0.z - REF) - 1; // slides with the sun
      g.uniform2f(sky.uRes, sky.cv.width, sky.cv.height);
      g.uniform3f(sky.uSun, sky.sun[0] + slide.x * k * view.unit * 0.3 * 0.7, sky.sun[1] - slide.y * k * view.unit * 0.3 * 0.7, sky.sun[2]);
      g.uniform1f(sky.uTime, t);
      g.uniform1f(sky.uUp, up);
      g.uniform3fv(sky.uAir, opts.sky.air);
      g.drawArrays(g.TRIANGLES, 0, 3);
    }

    // ---- time of day ---- (app.js keeps opts.sky up to date)
    let night = 0, skyVersion = 0;
    function applySky() {
      const s = opts.sky;
      if (s.version === skyVersion) return;
      skyVersion = s.version;
      night = s.night[0];
      const u = sunMat.uniforms;
      u.uHot.value.fromArray(s.hot);
      u.uMid.value.fromArray(s.mid);
      u.uLow.value.fromArray(s.low);
      u.uNight.value = night;
      shared.uRim.value.fromArray(s.rim);
      shared.uRim2.value.fromArray(s.rim2);
      letterShared.uBase.value.fromArray(s.key);
    }

    // ---- letters ----
    const SPHERES = 8;
    const spheres = Array.from({ length: SPHERES }, () => new THREE.Vector4(0, -50, 0, 0.1));
    const letterShared = {
      uS: { value: spheres },
      uBase: { value: new THREE.Color() },
      uRim: shared.uRim,
      uLight: { value: light },
      uSun: { value: new V3() },
      uSunUp: { value: 0 },
      uCard: shared.uCard,
      uCardDir: shared.uCardDir,
    };
    const letterMat = new THREE.ShaderMaterial({ uniforms: letterShared, defines: { SPHERES }, vertexShader: LETTER_VERT, fragmentShader: LETTER_FRAG });
    const letters = []; // { mesh, x, q (squash), v, lift, lv, tilt, tv, perch }
    let emUnits = 1; // one em in world units
    function placeLetters(l) {
      emUnits = l.em / view.unit;
      const base = (view.py - l.baseline) / view.unit;
      l.letters.forEach((d, i) => {
        const L = letters[i];
        if (!L) return;
        L.x = (d.x + d.w / 2 - view.px) / view.unit;
        L.half = d.w / 2 / view.unit;
        L.base = base;
        L.perch = d.perch;
      });
    }
    function moveLetters(dt) {
      for (let i = 0; i < letters.length; i++) {
        const L = letters[i];
        const near = ((letters[i - 1] || L).q + (letters[i + 1] || L).q) / 2 - L.q;
        L.v += (-(L.q - (L.perch && entered ? 0.012 : 0)) * 260 - L.v * 11 + near * 60) * dt;
        L.q += L.v * dt;
        L.lv += (-L.lift * 170 - L.lv * 9) * dt;
        L.lift += L.lv * dt;
        L.tv += (-L.tilt * 150 - L.tv * 8) * dt;
        L.tilt += L.tv * dt;
        const m = L.mesh;
        m.position.set(L.x, L.base + L.lift, REF - LETTER_D * emUnits);
        m.scale.set(emUnits * (1 + L.q * 0.45), emUnits * (1 - L.q), emUnits);
        m.rotation.set(L.lift * -0.5, 0, L.tilt);
      }
    }
    // How far the perch has sunk: what the cat rides on.
    function perchDrop() {
      let d = 0, n = 0;
      for (const L of letters) if (L.perch) [d, n] = [d + L.q * -L.base - L.lift, n + 1];
      return n ? d / n : 0;
    }
    opts.letters.forEach((el, i) => {
      const nudge = (k) => {
        const L = letters[i];
        if (!L || reduceMotion) return;
        L.lv += 0.9 * k;
        L.v -= 0.8 * k;
        L.tv += rand(-0.9, 0.9) * k;
        start();
      };
      el.addEventListener("pointerenter", () => nudge(L_PERCH(i) ? 0.35 : 1));
      el.addEventListener("pointerdown", () => nudge(L_PERCH(i) ? 0.6 : 2));
    });
    const L_PERCH = (i) => letters[i] && letters[i].perch;

    // Furry meshes are drawn `shells` times over.
    const furry = [];
    const shellIds = new Float32Array(MAX_SHELLS).map((_, i) => i);
    function addFur(parent, geo, mat) {
      geo.setAttribute("aShell", new THREE.InstancedBufferAttribute(shellIds, 1));
      geo.instanceCount = shells;
      const m = new THREE.Mesh(geo, mat);
      m.frustumCulled = false; // vertices move in the shader
      parent.add(m);
      furry.push(m);
      return m;
    }
    function setShells(n) {
      shells = n;
      shared.uShells.value = n;
      for (const m of furry) m.geometry.instanceCount = n;
    }

    const head = new THREE.Group();
    head.scale.setScalar(HEAD_SCALE);
    cat.add(head);

    // What the pointer can touch: rough stand-ins, never drawn.
    const ghost = new THREE.MeshBasicMaterial();
    const touchHead = add(head, sphere(1, 16, 12), ghost, [0, 0.03, 0], [0.8, 0.68, 0.68]);
    const touchBody = add(cat, sphere(1, 16, 12), ghost, [0, 0.42, 0.06], [0.64, 0.52, 0.62]);
    touchHead.visible = touchBody.visible = false;

    // Eyes: big and round, with an upper lid that does most of the acting.
    const EYE_R = 0.15;
    const eyes = [], lids = [], happyEyes = [], shutLines = [];
    const shutMat = new THREE.MeshBasicMaterial({ color: "#8A6A55" });
    const irisGeo = sphere(EYE_R, 40, 24);
    const lidShape = new THREE.SphereGeometry(EYE_R * 1.08, 40, 18, 0, Math.PI * 2, 0, Math.PI / 2);
    const lidFur = () => {
      // short fur, none on the very edge
      const g = new THREE.InstancedBufferGeometry();
      g.index = lidShape.index;
      const n = lidShape.attributes.position.count;
      g.setAttribute("position", lidShape.attributes.position);
      g.setAttribute("normal", lidShape.attributes.normal);
      const len = new Float32Array(n);
      for (let i = 0; i < n; i++) len[i] = 0.42 * smoothstep(0, 0.35, lidShape.attributes.position.getY(i) / EYE_R);
      g.setAttribute("aLen", new THREE.BufferAttribute(len, 1));
      g.setAttribute("aAO", new THREE.BufferAttribute(new Float32Array(n).fill(0.9), 1));
      return g;
    };
    const happyMat = new THREE.MeshBasicMaterial({ color: "#FFD23F" });
    const lineMat = new THREE.MeshBasicMaterial({ color: "#3A2A26" });
    for (const s of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(s * 0.26, 0.03, 0.53);
      eye.rotation.set(0, s * 0.3, 0);
      const flat = new THREE.Group();
      flat.scale.set(1, 1, 0.45);
      eye.add(flat);
      add(flat, irisGeo, eyeMat);
      lids.push(addFur(flat, lidFur(), lidMat));
      head.add(eye);
      eyes.push(eye);
      const arc = add(head, new THREE.TorusGeometry(0.11, 0.027, 10, 28, Math.PI), happyMat, [s * 0.26, 0, 0.6], null, [0, s * 0.3, 0]);
      for (const e of [0, Math.PI]) add(arc, sphere(0.027, 12, 8), happyMat, [Math.cos(e) * 0.11, 0, 0]); // round ends
      arc.visible = false;
      happyEyes.push(arc);
      const shut = add(eye, new THREE.TorusGeometry(0.1, 0.0095, 8, 26, Math.PI * 0.8), shutMat, [0, 0.04, 0.066], null, [0, 0, Math.PI * 1.1]);
      shutLines.push(shut);
    }
    // Nose: a soft upside-down triangle with two nostrils.
    const noseMat = skin("#EC94A2", 0.55);
    const nose = new THREE.Group();
    nose.position.set(0, -0.112, 0.602);
    nose.scale.set(1.18, 1.1, 1);
    head.add(nose);
    {
      const shape = new THREE.Shape();
      shape.moveTo(0, -0.05);
      shape.bezierCurveTo(-0.02, -0.05, -0.062, -0.004, -0.066, 0.018);
      shape.bezierCurveTo(-0.068, 0.042, -0.03, 0.042, 0, 0.036);
      shape.bezierCurveTo(0.03, 0.042, 0.068, 0.042, 0.066, 0.018);
      shape.bezierCurveTo(0.062, -0.004, 0.02, -0.05, 0, -0.05);
      add(nose, new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.026, bevelSize: 0.014, bevelSegments: 8, curveSegments: 16 }), noseMat, [0, 0, -0.018]);
      for (const s of [-1, 1]) add(nose, sphere(0.0105, 10, 8), lineMat, [s * 0.036, -0.004, 0.012], [1.2, 0.75, 0.6], [0, 0, s * -0.5]);
    }
    const mouthLines = [-1, 1].map((s) => {
      const m = add(head, new THREE.TorusGeometry(0.045, 0.0105, 8, 18, Math.PI), lineMat, [s * 0.045, -0.185, 0.612], null, [0, 0, Math.PI]);
      add(m, sphere(0.0105, 8, 6), lineMat, [s * -0.045, 0, 0]);
      return m;
    });
    const mouthOpen = new THREE.Group(); // yawns, meows, sneezes
    mouthOpen.position.set(0, -0.215, 0.605);
    add(mouthOpen, sphere(0.1, 24, 16), new THREE.MeshBasicMaterial({ color: "#2A1213" }), null, [0.8, 1.2, 0.3]);
    add(mouthOpen, sphere(0.06, 20, 12), new THREE.MeshBasicMaterial({ color: "#E8798C" }), [0, -0.055, 0.02], [1.1, 0.7, 0.5]);
    mouthOpen.visible = false;
    head.add(mouthOpen);

    // Whiskers: tapered tubes, starting just under the skin.
    const whiskerMat = new THREE.MeshBasicMaterial({ color: "#F4EEE8", transparent: true, opacity: 0.9 });
    const whiskers = [];
    for (const s of [-1, 1]) {
      const side = new THREE.Group();
      side.position.set(s * 0.2, -0.17, 0.545);
      head.add(side);
      whiskers.push(side);
      for (const k of [-1, 0, 1]) {
        const curve = new THREE.QuadraticBezierCurve3(new V3(0, k * 0.035, 0), new V3(s * 0.42, 0.08 + k * 0.07, -0.01), new V3(s * 0.84, 0.01 + k * 0.14, -0.14));
        const SEG = 18, RAD = 5;
        const geo = new THREE.TubeGeometry(curve, SEG, 0.0085, RAD, false);
        const p = geo.attributes.position;
        for (let i = 0; i <= SEG; i++) {
          const c = curve.getPointAt(i / SEG);
          const t = 1 - 0.8 * (i / SEG);
          for (let j = 0; j <= RAD; j++) {
            const n = i * (RAD + 1) + j;
            p.setXYZ(n, c.x + (p.getX(n) - c.x) * t, c.y + (p.getY(n) - c.y) * t, c.z + (p.getZ(n) - c.z) * t);
          }
        }
        side.add(new THREE.Mesh(geo, whiskerMat));
      }
    }

    // Sunglasses (Konami code), all in one plane in front of the face.
    const shades = new THREE.Group();
    const lensMat = skin("#0B0909", 0.9);
    const glintMat = new THREE.MeshBasicMaterial({ color: "#FFFFFF", transparent: true, opacity: 0.55 });
    const GZ = 0.655;
    const bar = (a, b, r) => {
      const d = new V3().subVectors(b, a);
      const m = add(shades, new THREE.CylinderGeometry(r, r, d.length(), 10), collarMat);
      m.position.addVectors(a, b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new V3(0, 1, 0), d.normalize());
    };
    for (const s of [-1, 1]) {
      add(shades, sphere(1, 32, 16), lensMat, [s * 0.25, 0.03, GZ], [0.17, 0.13, 0.035]);
      add(shades, new THREE.TorusGeometry(1, 0.11, 10, 48), collarMat, [s * 0.25, 0.03, GZ], [0.17, 0.13, 0.17]);
      add(shades, sphere(0.03, 12, 8), glintMat, [s * 0.25 - 0.06, 0.075, GZ + 0.036], [1.6, 0.6, 0.3]);
      bar(new V3(s * 0.41, 0.06, GZ), new V3(s * 0.56, 0.11, 0.12), 0.014);
    }
    bar(new V3(-0.1, 0.06, GZ), new V3(0.1, 0.06, GZ), 0.017);
    shades.visible = false;
    head.add(shades);

    // Collar: a strap that follows the chest, found by marching out from the
    // neck to the coat in a tilted plane, with a bell at the front.
    const COLLAR = [0, 0.68, 0.12]; // its pivot; the pieces are placed around it
    const collar = new THREE.Group();
    cat.add(collar);
    {
      const c = COLLAR;
      const pts = [];
      let front = null;
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        const d = [Math.sin(a), -Math.cos(a) * 0.3, Math.cos(a)];
        let t = 0.1;
        while (t < 1 && bodySDF(c[0] + d[0] * t, c[1] + d[1] * t, c[2] + d[2] * t) < 0.05) t += 0.006; // on top of the coat, not in it
        pts.push(new V3(d[0] * t, d[1] * t, d[2] * t));
        if (i === 0) front = pts[0].clone();
      }
      add(collar, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 90, 0.034, 10, true), collarMat);
      const bell = new THREE.Group();
      bell.position.copy(front);
      add(bell, sphere(0.078, 24, 16), skin("#E9B13C", 0.8), [0, -0.075, 0.035]);
      add(bell, new THREE.TorusGeometry(0.077, 0.009, 8, 32), skin("#9A6A1A", 0.2), [0, -0.075, 0.035], null, [Math.PI / 2, 0, 0]);
      add(bell, sphere(0.016, 10, 8), lineMat, [0, -0.115, 0.1]);
      collar.add(bell);
      collar.userData.bell = bell;
    }

    // Tail: a tube along a curve, re-bent every frame; strands come from its
    // rest shape so they stay put as it moves.
    const TAIL_SEG = 34, TAIL_RAD = 12;
    // Up behind its left side: held clear of the tall letters next to it.
    const TAIL_REST = [torsoPoint(0, 0.1, 0), [-0.42, 0.33, -0.42], [-0.72, 0.5, -0.36], [-0.83, 0.82, -0.3], [-0.68, 1.06, -0.26]];
    const tailR = (u) => 0.108 * (1 - 0.3 * u * u) * Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (u - 0.93) / 0.07), 2)));
    const tailPts = TAIL_REST.map(v3);
    const tailCurve = new THREE.CatmullRomCurve3(tailPts, false, "centripetal");
    const ring = TAIL_RAD + 1;
    const tailPos = new Float32Array((TAIL_SEG + 1) * ring * 3);
    const tailNor = new Float32Array(tailPos.length);
    const tailGeo = new THREE.InstancedBufferGeometry();
    tailGeo.setAttribute("position", new THREE.BufferAttribute(tailPos, 3).setUsage(THREE.DynamicDrawUsage));
    tailGeo.setAttribute("normal", new THREE.BufferAttribute(tailNor, 3).setUsage(THREE.DynamicDrawUsage));
    {
      const idx = [];
      for (let i = 0; i < TAIL_SEG; i++)
        for (let j = 0; j < TAIL_RAD; j++) {
          const a = i * ring + j, b = a + ring;
          idx.push(a, a + 1, b, b, a + 1, b + 1);
        }
      tailGeo.setIndex(idx);
    }
    const P = new V3(), T = new V3(), N = new V3(), B = new V3(), D = new V3();
    function bendTail() {
      B.set(1, 0, 0);
      for (let i = 0; i <= TAIL_SEG; i++) {
        const u = i / TAIL_SEG;
        tailCurve.getPoint(u, P);
        tailCurve.getTangent(u, T);
        N.crossVectors(B, T).normalize();
        B.crossVectors(T, N).normalize();
        const r = tailR(u);
        const cap = smoothstep(0.94, 1, u); // normals turn forward over the tip
        for (let j = 0; j <= TAIL_RAD; j++) {
          const a = (j / TAIL_RAD) * Math.PI * 2;
          D.copy(N).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a));
          const k = (i * ring + j) * 3;
          tailPos[k] = P.x + D.x * r;
          tailPos[k + 1] = P.y + D.y * r;
          tailPos[k + 2] = P.z + D.z * r;
          D.lerp(T, cap).normalize();
          tailNor[k] = D.x;
          tailNor[k + 1] = D.y;
          tailNor[k + 2] = D.z;
        }
      }
      tailGeo.attributes.position.needsUpdate = true;
      tailGeo.attributes.normal.needsUpdate = true;
    }
    bendTail();
    tailGeo.setAttribute("aRest", new THREE.BufferAttribute(tailPos.slice(), 3));
    addFur(cat, tailGeo, tailMat);

    // ---------- rig ----------
    // Same bend as the BODY shader, for things riding on the torso.
    const hip = bodyMat.uniforms.uHip.value;
    const lean = bodyMat.uniforms.uLean.value;
    const euler = new THREE.Euler(0, 0, 0, "ZYX");
    function ride(p) {
      const w = smoothstep(0.1, 1, p.y);
      euler.set(lean.x * w, 0, lean.y * w);
      p.sub(hip).applyEuler(euler).add(hip);
      const br = bodyMat.uniforms.uBreath.value;
      p.y *= 1 + br;
      p.x *= 1 + br * 0.7;
      p.z *= 1 + br * 0.7;
      return p;
    }

    const DOWN = new V3(0, -1, 0);
    const arms = [-1, 1].map((s) => ({
      s,
      mat: furMat("ARM", { uB0: { value: new THREE.Matrix4() }, uB1: { value: new THREE.Matrix4() }, uB2: { value: new THREE.Matrix4() } }),
      rest: new V3(s * PAW_REST[0], PAW_REST[1], PAW_REST[2]),
      target: new V3(s * PAW_REST[0], PAW_REST[1], PAW_REST[2]),
      pole: new V3(),
      paw: new THREE.Quaternion(),
      shoulder: new V3(), elbow: new V3(), wrist: new V3(),
    }));
    const q1 = new THREE.Quaternion();
    const one = new V3(1, 1, 1);
    const bindElbow = new THREE.Matrix4().makeTranslation(0, ARM_UP, 0);
    const bindWrist = new THREE.Matrix4().makeTranslation(0, ARM_UP + ARM_LO, 0);
    const dir = new V3(), perp = new V3(), seg = new V3();
    function poseArm(arm) {
      ride(arm.shoulder.set(arm.s * SHOULDER[0], SHOULDER[1], SHOULDER[2]));
      dir.subVectors(arm.target, arm.shoulder);
      const d = clamp(dir.length(), 0.12, ARM_UP + ARM_LO - 0.002);
      dir.normalize();
      const cosA = (ARM_UP * ARM_UP + d * d - ARM_LO * ARM_LO) / (2 * ARM_UP * d);
      perp.copy(arm.pole).addScaledVector(dir, -arm.pole.dot(dir)).normalize();
      arm.elbow.copy(arm.shoulder).addScaledVector(dir, ARM_UP * cosA).addScaledVector(perp, ARM_UP * Math.sqrt(Math.max(0, 1 - cosA * cosA)));
      arm.wrist.copy(arm.shoulder).addScaledVector(dir, d);
      const u = arm.mat.uniforms;
      q1.setFromUnitVectors(DOWN, seg.subVectors(arm.elbow, arm.shoulder).normalize());
      u.uB0.value.compose(arm.shoulder, q1, one);
      q1.setFromUnitVectors(DOWN, seg.subVectors(arm.wrist, arm.elbow).normalize());
      u.uB1.value.compose(arm.elbow, q1, one).multiply(bindElbow);
      u.uB2.value.compose(arm.wrist, arm.paw, one).multiply(bindWrist);
    }

    // ---------- the ball ----------
    const ball = add(scene, sphere(1, 36, 24), skin(accent.clone().multiplyScalar(1.02), 0.25, { YARN: "" }));
    // Where the cat meets it: up beside its cheek, on the ball's side.
    const STRIKE = new V3(0.76, 0.68, 0.72);
    const play = { at: -1e9, rally: 0, last: 0, struck: true };
    const TOSS = 620; // ms to reach the paw
    const BACK = 780; // ms back home, then a few bounces
    const prevBall = new V3();
    const spin = new V3();
    function throwBall() {
      const now = performance.now();
      wake(now);
      if (reduceMotion || now - play.at < TOSS + BACK * 0.8) return void start();
      play.rally = now - play.last < 4200 ? play.rally + 1 : 1;
      play.at = now;
      play.struck = false;
      start();
    }
    function arc(out, a, b, u, height) {
      out.lerpVectors(a, b, u);
      out.y += height * 4 * u * (1 - u);
      return out;
    }
    function moveBall(now) {
      const t = now - play.at;
      const p = ball.position;
      if (t < TOSS) arc(p, ballHome, STRIKE, t / TOSS, 0.55);
      else if (t < TOSS + BACK) {
        if (!play.struck) {
          play.struck = true;
          play.last = now;
          if (play.rally > 1) bubble(play.rally >= 5 ? `×${play.rally} เก่งมาก!` : `×${play.rally}`, "cat-bubble cat-word", 40, 1400);
          if (play.rally % 5 === 0) hearts(7, 70);
        }
        arc(p, STRIKE, ballHome, (t - TOSS) / BACK, 0.42);
      } else {
        // settle with a few smaller and smaller bounces; now and then a nudge
        const b = (t - TOSS - BACK) / 1000;
        p.copy(ballHome);
        if (b < 1.1) p.y += Math.abs(Math.sin(b * 7.2)) * 0.34 * Math.exp(-b * 3.4);
        else if (!reduceMotion) p.y += Math.abs(bump(((now / 1000) % 7) / 0.9) * Math.sin(((now / 1000) % 7) * 7)) * 0.07;
      }
      ball.scale.setScalar(ballR);
      spin.subVectors(p, prevBall);
      prevBall.copy(p);
      ball.rotation.z -= spin.x / ballR;
      ball.rotation.x += Math.abs(spin.y / ballR) * 0.35;
      ball.updateMatrix();
      ball.material.uniforms.uTurn.value.setFromMatrix4(ball.matrix);
    }

    // The ball's loose end: a short thread that hangs and swings (Verlet).
    const THREAD_N = 10, THREAD_SEG = 0.036, THREAD_R = 5;
    const thread = Array.from({ length: THREAD_N }, () => ({ p: new V3(), o: new V3() }));
    const threadPts = thread.map((n) => n.p);
    const threadCurve = new THREE.CatmullRomCurve3(threadPts, false, "centripetal");
    const TH = 26;
    const threadPos = new Float32Array((TH + 1) * (THREAD_R + 1) * 3), threadNor = new Float32Array(threadPos.length);
    const threadGeo = new THREE.BufferGeometry();
    threadGeo.setAttribute("position", new THREE.BufferAttribute(threadPos, 3).setUsage(THREE.DynamicDrawUsage));
    threadGeo.setAttribute("normal", new THREE.BufferAttribute(threadNor, 3).setUsage(THREE.DynamicDrawUsage));
    {
      const idx = [];
      for (let i = 0; i < TH; i++) for (let j = 0; j < THREAD_R; j++) {
        const a = i * (THREAD_R + 1) + j, b = a + THREAD_R + 1;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
      threadGeo.setIndex(idx);
    }
    const threadMesh = add(scene, threadGeo, skin(accent, 0.05));
    threadMesh.frustumCulled = false;
    const anchor = new V3(), dv = new V3();
    let threadReady = false;
    function moveThread(dt) {
      anchor.copy(ball.position);
      anchor.x += ballR * 0.5;
      anchor.y -= ballR * 0.78;
      anchor.z += ballR * 0.1;
      if (!threadReady) {
        thread.forEach((n, i) => {
          n.p.set(anchor.x + Math.sin(i * 0.7) * 0.02, anchor.y - i * THREAD_SEG, anchor.z);
          n.o.copy(n.p);
        });
        threadReady = true;
      }
      const breeze = Math.sin(performance.now() / 1300) * 0.25;
      for (const n of thread) {
        dv.subVectors(n.p, n.o).multiplyScalar(0.965);
        n.o.copy(n.p);
        n.p.add(dv);
        n.p.y -= 5.5 * dt * dt;
        n.p.x += breeze * dt * dt;
      }
      for (let it = 0; it < 8; it++) {
        thread[0].p.copy(anchor);
        for (let i = 1; i < THREAD_N; i++) {
          const a = thread[i - 1].p, b = thread[i].p;
          dv.subVectors(b, a);
          const k = (dv.length() - THREAD_SEG) / (dv.length() || 1);
          if (i > 1) a.addScaledVector(dv, k * 0.5);
          b.addScaledVector(dv, -k * (i > 1 ? 0.5 : 1));
        }
      }
      B.set(1, 0, 0);
      for (let i = 0; i <= TH; i++) {
        const u = i / TH;
        threadCurve.getPoint(u, P);
        threadCurve.getTangent(u, T);
        N.crossVectors(B, T).normalize();
        B.crossVectors(T, N).normalize();
        P.x += Math.sin(u * 11) * 0.028 * u * u; // it remembers being wound
        for (let j = 0; j <= THREAD_R; j++) {
          const a = (j / THREAD_R) * Math.PI * 2, k = (i * (THREAD_R + 1) + j) * 3;
          D.copy(N).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a));
          const r = 0.0085 * (i === TH ? 0.3 : 1);
          threadPos[k] = P.x + D.x * r;
          threadPos[k + 1] = P.y + D.y * r;
          threadPos[k + 2] = P.z + D.z * r;
          threadNor[k] = D.x;
          threadNor[k + 1] = D.y;
          threadNor[k + 2] = D.z;
        }
      }
      threadGeo.attributes.position.needsUpdate = threadGeo.attributes.normal.needsUpdate = true;
    }

    // ---------- state ----------
    let lookX = 0, lookY = 0, tx = 0, ty = 0;
    let viewX = 0, viewY = 0; // pointer across the window, -1..1
    let sunUp = 0;
    let lastActive = 0;
    let hovering = false, mouseOver = false, lastHitAt = -1e9;
    const HOVER_GRACE = 300; // near the outline the hit test flickers
    let happy = 0, happyUntil = 0;
    let excited = 0, wantExcited = false;
    let beckon = 0, wantBeckon = false;
    let cardGlow = 0, cardOn = false;
    const cardCol = new THREE.Color(), cardDir = new V3(0.9, 0, 0.45);
    let sleepy = 0, sleep = 0, asleep = false, wokeAt = -1e9, nextZ = 0;
    let purr = 0, rub = 0, petFor = 0, loveAt = -1e9;
    let attentive = 0, glanceX = 0, glanceY = 0, gx = 0, gy = 0;
    let blinkAt = -1e9, doubleBlinkAt = 0, slowBlinkAt = -1e9;
    const twitchAt = [-1e9, -1e9];
    let hop = -1, squash = 0;
    let tailPhase = 0, breath = 0;
    let yawnAt = -1e9, sneezeAt = -1e9, meowAt = -1e9, greetAt = -1e9;
    let shadesOn = false, shadesAt = -1e9, shadesTimer = 0;
    let entered = reduceMotion, enterAt = 0;
    const clicks = [];
    const t0 = performance.now();
    let nextBlink = t0 + rand(1500, 4000);
    let nextSlowBlink = t0 + rand(6000, 12000);
    let nextTwitch = t0 + rand(3000, 7000);
    let nextWander = t0;
    let nextYawn = t0 + rand(14000, 26000);
    const YAWN_MS = 2300, SNEEZE_MS = 1500, MEOW_MS = 900;
    // Idle this long: drowsy, then asleep. Doubled on touch-only devices,
    // where only taps and scrolls count as activity.
    const DROWSY_MS = canHover ? 15000 : 30000;
    const SLEEP_MS = canHover ? 25000 : 50000;
    const headPx = { x: 0, y: 0 };
    const tmp = new V3();
    function findHead() {
      head.getWorldPosition(tmp).project(camera);
      headPx.x = view.ox + (tmp.x * 0.5 + 0.5) * canvas.clientWidth;
      headPx.y = view.oy + (0.5 - tmp.y * 0.5) * canvas.clientHeight;
      return headPx;
    }
    function wake(now) {
      lastActive = now;
    }

    // ---------- input ----------
    // Until the cat is built and laid out there's no head to measure from (the
    // projection divides by zero, and a NaN here would never leave the pose):
    // remember where the pointer went and look there once it's up.
    let pending = null;
    function lookAtPoint(cx, cy) {
      if (!built) return void (pending = [cx, cy]);
      wake(performance.now());
      const r = poster.getBoundingClientRect();
      const h = findHead();
      const dx = cx - r.left - h.x;
      const dy = cy - r.top - h.y;
      const dist = Math.hypot(dx, dy) || 1;
      const reach = Math.min(1, dist / (view.unit * 1.7));
      tx = (dx / dist) * reach;
      ty = (dy / dist) * reach;
      start();
    }
    window.addEventListener("pointermove", (e) => {
      lookAtPoint(e.clientX, e.clientY);
      viewX = (e.clientX / window.innerWidth) * 2 - 1;
      viewY = 1 - (e.clientY / window.innerHeight) * 2;
    }, { passive: true });
    window.addEventListener("pointerdown", (e) => lookAtPoint(e.clientX, e.clientY), { passive: true });
    window.addEventListener("scroll", () => {
      wake(performance.now());
      if (!hovering) [tx, ty] = [0, 0.7]; // glances down at the links
      start();
    }, { passive: true });

    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    function overCat(e) {
      const r = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      return ray.intersectObjects([touchHead, touchBody], false).length > 0;
    }
    hit.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return void stroke(e);
      const now = performance.now();
      mouseOver = overCat(e);
      if (mouseOver) lastHitAt = now;
      if (mouseOver && hovering) purr = Math.min(1, purr + (Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0)) * 0.005);
      hovering = mouseOver || now - lastHitAt < HOVER_GRACE;
      hit.style.cursor = hovering ? "pointer" : "";
    });
    hit.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "touch") return;
      mouseOver = hovering = false;
      lastHitAt = -1e9;
    });

    // Touch: a stroke pets it, a quick tap boops it. A touch that starts on
    // the cat doesn't scroll the page.
    let touch = null, lastTap = -1e9;
    hit.addEventListener("touchstart", (e) => {
      if (e.touches.length === 1 && overCat(e.touches[0])) e.preventDefault();
    }, { passive: false });
    hit.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch" || !overCat(e)) return;
      touch = { x: e.clientX, y: e.clientY, at: performance.now(), moved: 0 };
      hovering = true;
      start();
    });
    function stroke(e) {
      if (!touch) return;
      const d = Math.hypot(e.clientX - touch.x, e.clientY - touch.y);
      touch.moved += d;
      touch.x = e.clientX;
      touch.y = e.clientY;
      hovering = overCat(e);
      if (hovering) purr = Math.min(1, purr + d * 0.01);
    }
    function endTouch(e, cancelled) {
      if (!touch || e.pointerType !== "touch") return;
      const now = performance.now();
      if (!cancelled && touch.moved < 12 && now - touch.at < 350) {
        lastTap = now;
        boop();
      } else happyUntil = Math.max(happyUntil, now + 900);
      touch = null;
      hovering = false;
    }
    hit.addEventListener("pointerup", (e) => endTouch(e, false));
    hit.addEventListener("pointercancel", (e) => endTouch(e, true));

    // Click / Enter: a happy hop with hearts; three quick ones, a sneeze.
    function boop() {
      const now = performance.now();
      wake(now);
      if (asleep || !entered) return void start();
      clicks.push(now);
      while (now - clicks[0] > 1200) clicks.shift();
      if (clicks.length >= 3 && !reduceMotion && now - sneezeAt > SNEEZE_MS) {
        clicks.length = 0;
        sneezeAt = now;
        happyUntil = 0;
        setTimeout(() => bubble("ฮัดชิ่ว!", "cat-bubble cat-word", 0.45 * view.unit, 1400), 650);
        return void start();
      }
      happyUntil = now + 1400;
      if (!reduceMotion) {
        hop = 0;
        hearts();
      }
      start();
    }
    hit.addEventListener("click", (e) => {
      if (performance.now() - lastTap > 600 && (e.detail === 0 || overCat(e))) boop();
    });
    hit.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      boop();
    });
    ballBtn.addEventListener("click", throwBall);

    // Cards: the featured one makes it beckon, the others make it curious.
    if (links) {
      const over = (el) => {
        const card = el && el.closest(".cd:not(.cd-soon)");
        wantExcited = !!card;
        wantBeckon = !!card && card.classList.contains("cd-featured");
        cardOn = !!card;
        if (card) {
          // its brand colour, from where it is on the page
          const brand = wantBeckon ? opts.accent : getComputedStyle(card).getPropertyValue("--brand").trim();
          cardCol.set(brand || opts.accent);
          if (!built) return card;
          const r = card.getBoundingClientRect(), p = poster.getBoundingClientRect(), h = findHead();
          cardDir.set(r.left + r.width / 2 - p.left - h.x, -(r.top + r.height / 2 - p.top - h.y), 0).normalize();
          cardDir.z = 0.5;
          cardDir.normalize();
          start();
        }
        return card;
      };
      links.addEventListener("pointerover", (e) => e.pointerType !== "touch" && over(e.target));
      links.addEventListener("pointerleave", () => over(null));
      links.addEventListener("focusin", (e) => {
        const card = over(e.target);
        if (!card) return;
        const r = card.getBoundingClientRect();
        lookAtPoint(r.left + r.width / 2, r.top + r.height / 2);
      });
      links.addEventListener("focusout", () => over(null));
    }

    // ---------- things that pop up ----------
    function hearts(count = 3, spread = 46) {
      const h = findHead();
      for (let i = 0; i < count; i++) {
        const el = document.createElement("span");
        el.className = "heart-pop";
        el.innerHTML = HEART;
        el.style.cssText = `left:${h.x}px;top:${h.y - 0.62 * view.unit}px;animation-delay:${i * 80}ms`;
        el.style.setProperty("--hx", `${Math.round(rand(-spread, spread))}px`);
        el.style.setProperty("--hr", `${Math.round(rand(-25, 25))}deg`);
        poster.appendChild(el);
        setTimeout(() => el.remove(), 1400 + i * 80);
      }
    }
    function bubble(text, cls, dx, life) {
      const h = findHead();
      const el = document.createElement("span");
      el.className = cls;
      el.textContent = text;
      el.setAttribute("aria-hidden", "true");
      el.style.cssText = `left:${h.x + dx}px;top:${h.y - 0.85 * view.unit}px`;
      poster.appendChild(el);
      setTimeout(() => el.remove(), life);
    }

    // ---------- easter eggs ----------
    function meow() {
      const now = performance.now();
      wake(now);
      if (asleep) return void start();
      meowAt = now;
      bubble("เมี้ยว~", "cat-bubble cat-word", 0.45 * view.unit, 1400);
      start();
    }
    function toggleShades() {
      const now = performance.now();
      wake(now);
      shadesOn = !shadesOn;
      shadesAt = now;
      clearTimeout(shadesTimer);
      if (shadesOn) {
        bubble("โหมดเท่ 😎", "cat-bubble cat-word", 0.45 * view.unit, 1600);
        shadesTimer = setTimeout(toggleShades, 20000);
      }
      start();
    }
    const KONAMI = "arrowup arrowup arrowdown arrowdown arrowleft arrowright arrowleft arrowright b a";
    let keys = [], typed = "";
    window.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = (e.key || "").toLowerCase();
      keys = [...keys, k].slice(-10);
      if (keys.join(" ") === KONAMI) {
        keys = [];
        toggleShades();
      }
      if (k.length !== 1) return;
      typed = (typed + k).slice(-12);
      if (typed.endsWith("meow") || typed.endsWith("เหมียว")) {
        typed = "";
        meow();
      }
    });

    // ---------- animation ----------
    const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), ea = new THREE.Euler();
    function update(now, dt) {
      applySky();
      // By night it tires twice as fast.
      const idle = now - lastActive;
      const drowsyMs = DROWSY_MS * (1 - 0.5 * night), sleepMs = SLEEP_MS * (1 - 0.5 * night);
      const ballT = now - play.at;
      const ballLive = ballT < TOSS + BACK + 300;
      const t = (now - t0) / 1000;

      if (!reduceMotion) {
        if (now > nextBlink) {
          blinkAt = now;
          nextBlink = now + rand(2500, 6000);
          if (Math.random() < 0.25) doubleBlinkAt = now + 260;
        }
        if (doubleBlinkAt && now > doubleBlinkAt) [blinkAt, doubleBlinkAt] = [now, 0];
        if (now > nextTwitch) {
          twitchAt[Math.random() < 0.5 ? 0 : 1] = now;
          nextTwitch = now + rand(4000, 9000);
        }
        if (idle > 3500 && now > nextWander) {
          const r = Math.random();
          gx = gy = 0;
          if (r < 0.25) tx = ty = 0;
          else if (r < 0.6) {
            // side-eye: head a little away, eyes to the side and up
            const side = Math.random() < 0.5 ? -1 : 1;
            [tx, ty, gx, gy] = [-side * rand(0.15, 0.35), rand(-0.2, 0.1), side * 0.42, 0.18];
          } else [tx, ty] = [rand(-1, 1), rand(-0.6, 0.8)];
          nextWander = now + rand(1800, 3600);
        }
        if (idle < 1500) gx = gy = 0;
        if (now > nextSlowBlink && !hovering) [slowBlinkAt, nextSlowBlink] = [now, now + rand(8000, 16000)];
        const busy = now - yawnAt < YAWN_MS || now - sneezeAt < SNEEZE_MS || hop >= 0 || hovering || ballLive || wantBeckon || !entered;
        if (!asleep && !busy && (now > nextYawn || (idle > drowsyMs && idle - dt * 1000 <= drowsyMs))) [yawnAt, nextYawn] = [now, now + rand(14000, 28000)];
        if (!asleep && idle > sleepMs && !wantExcited && !busy) asleep = true;
        else if (asleep && idle < sleepMs) [asleep, wokeAt] = [false, now];
        if (asleep && sleep > 0.8 && now > nextZ) {
          bubble("z", "cat-bubble cat-z", 0.4 * view.unit + rand(-6, 6), 2600);
          nextZ = now + 1300;
        }
      }

      sunUp = reduceMotion ? 1 : damp(sunUp, 1, 1.6, dt);
      sunMat.uniforms.uUp.value = clamp(sunUp * 1.3, 0, 1);
      sunMat.uniforms.uTime.value = t;
      sun.position.y = sunAt.y - (1 - sunUp) * 1.1;
      letterShared.uSunUp.value = sunUp;
      drawSky(t, sunUp);
      cardGlow = damp(cardGlow, cardOn ? 1 : 0, cardOn ? 7 : 4, dt);
      shared.uCard.value.copy(cardCol).multiplyScalar(cardGlow * (wantBeckon ? 0.6 : 1.25));
      shared.uCardDir.value.lerp(cardDir, 1 - Math.exp(-8 * dt)).normalize();
      if (!reduceMotion) {
        slide.x = damp(slide.x, viewX * 0.72, 3.2, dt);
        slide.y = damp(slide.y, viewY * 0.42, 3.2, dt);
        aim();
      }

      // ---- moods ----
      if (canHover && !touch && hovering && !mouseOver && now - lastHitAt >= HOVER_GRACE) hovering = false;
      happy = damp(happy, hovering || now < happyUntil ? 1 : 0, 10, dt);
      excited = damp(excited, wantExcited || ballLive ? 1 : 0, 10, dt);
      const tired = idle > drowsyMs ? 1 : idle > 2500 ? 0.4 * night : 0;
      sleepy = damp(sleepy, reduceMotion || wantExcited ? 0 : tired, tired ? 0.6 : 6, dt);
      sleep = damp(sleep, asleep ? 1 : 0, asleep ? 1.2 : 10, dt);
      purr = Math.max(0, purr - dt * 0.5);
      attentive = damp(attentive, idle < 1500 || wantExcited || ballLive ? 1 : 0, idle < 1500 ? 6 : 1.5, dt);
      glanceX = damp(glanceX, gx, 6, dt);
      glanceY = damp(glanceY, gy, 6, dt);
      rub = damp(rub, hovering ? Math.min(1, purr * 2) : 0, 4, dt);
      petFor = hovering && purr > 0.35 ? petFor + dt : Math.max(0, petFor - dt * 2);
      if (petFor > 4 && now - loveAt > 12000 && !reduceMotion) {
        [loveAt, petFor] = [now, 0];
        hearts(9, 90);
        bubble("รักนะ ♥", "cat-bubble cat-word", 0.45 * view.unit, 1600);
      }
      const greeting = now - greetAt < 1900;
      beckon = damp(beckon, (wantBeckon || greeting) && !ballLive && !asleep ? 1 : 0, 7, dt);

      // ---- one-off actions ----
      const yu = (now - yawnAt) / YAWN_MS;
      const yawn = yu >= 0 && yu < 1 ? smoothstep(0, 0.3, yu) * (1 - smoothstep(0.72, 0.9, yu)) : 0;
      const chomp = bump((yu - 0.88) / 0.12) * 0.25;
      const zu = (now - sneezeAt) / SNEEZE_MS;
      const ah = zu >= 0 && zu < 0.45 ? smoothstep(0, 0.4, zu) : 0;
      const choo = bump((zu - 0.43) / 0.19);
      const shake = zu >= 0.6 && zu < 1 ? Math.sin(((zu - 0.6) / 0.4) * Math.PI * 4) * (1 - (zu - 0.6) / 0.4) : 0;
      const startle = clamp(1 - (now - wokeAt) / 900, 0, 1) * (now >= wokeAt ? 1 : 0);
      const meowing = bump((now - meowAt) / MEOW_MS / 0.7) * 0.75;
      const open = Math.max(yawn, ah * 0.35, chomp, meowing);
      mouthOpen.visible = open > 0.01;
      mouthOpen.scale.set(0.6 + 0.4 * open, Math.max(0.001, open), 1);
      for (const m of mouthLines) m.visible = open < 0.3;

      // ---- where to look ----
      let lx = asleep ? 0 : tx, ly = asleep ? 0 : ty;
      if (ballLive) {
        // eyes on the ball
        lx = clamp(ball.position.x * 0.62, -1, 1);
        ly = clamp((HEAD_POS[1] - ball.position.y) * 0.9, -1, 1);
      }
      lookX = damp(lookX, lx, ballLive ? 14 : 7, dt);
      lookY = damp(lookY, ly, ballLive ? 14 : 7, dt);

      // ---- torso ----
      if (!reduceMotion) breath += dt * (2.2 - 0.9 * sleepy - 0.5 * sleep);
      bodyMat.uniforms.uBreath.value = Math.sin(breath) * (0.01 + 0.008 * sleepy + 0.01 * sleep) + 0.03 * yawn;
      const swat = bump((ballT - TOSS + 170) / 420);
      const wind = bump((ballT - TOSS + 430) / 330);
      lean.x = damp(lean.x, lookY * 0.1 + 0.05 * sleep - 0.12 * yawn - 0.08 * ah + 0.14 * choo, 6, dt);
      lean.y = damp(lean.y, -lookX * 0.1 + 0.07 * beckon + 0.12 * wind - 0.14 * swat + Math.sin(breath * 1.6) * 0.05 * rub, 8, dt);

      // ---- arms ----
      const bt = t * 7.6; // beckoning rhythm
      for (const arm of arms) {
        const right = arm.s > 0;
        const g = arm.target.copy(arm.rest);
        let pawX = 0, pawZ = 0;
        arm.pole.set(arm.s * 0.4, -0.1, -1);
        if (right) {
          // beckon: paw up beside the cheek, folding down again and again
          const fold = 0.5 - 0.5 * Math.cos(bt);
          tmp.set(0.62, 0.93 - 0.05 * fold, 0.56 + 0.04 * fold);
          g.lerp(tmp, smoothstep(0, 1, beckon));
          pawX = beckon * lerp(-1.9, -0.35, fold);
          // batting the ball: draw back, then swipe through where it arrives
          if (ballT > TOSS - 450 && ballT < TOSS + 420) {
            const up = smoothstep(TOSS - 450, TOSS - 190, ballT) * (1 - smoothstep(TOSS + 130, TOSS + 420, ballT));
            const through = smoothstep(TOSS - 130, TOSS + 20, ballT);
            tmp.set(lerp(0.36, 0.66, through), lerp(0.98, 0.62, through), lerp(0.5, 0.64, through));
            g.lerp(tmp, up);
            pawX = lerp(pawX, lerp(-2.1, -1.0, through), up);
            pawZ = up * lerp(0, 0.5, through);
          }
          if (g.y > 0.3) arm.pole.set(1, -0.9, -0.3);
        }
        // kneading while it's petted, one paw then the other; a stretch when
        // it yawns; paws tucked in a little asleep
        const knead = Math.max(0, Math.sin(breath * 2.3 + (right ? Math.PI : 0))) * rub * (1 - beckon);
        g.y += knead * 0.085;
        pawX -= knead * 0.35;
        g.z += 0.05 * yawn - 0.03 * sleep;
        ea.set(pawX, 0, pawZ);
        arm.paw.setFromEuler(ea);
        poseArm(arm);
      }

      // ---- head ----
      ride(head.position.set(HEAD_POS[0], HEAD_POS[1], HEAD_POS[2]));
      head.position.y += Math.sin(breath - 0.6) * 0.008 - 0.04 * sleep + 0.03 * startle;
      head.position.z += 0.03 * choo;
      const nuzzle = Math.sin(breath * 1.6) * 0.2 * rub;
      const smug = 0.1 * (1 - attentive) * (1 - happy) * Math.sign(glanceX || 1) * Math.min(1, Math.abs(glanceX) * 3);
      const nod = sleep * (0.28 + Math.sin(breath * 0.5) * 0.04);
      head.rotation.set(
        lookY * (lookY > 0 ? 0.24 : 0.3) + sleepy * 0.12 * (1 - sleep) - 0.08 * rub + nod - 0.32 * yawn - 0.25 * ah + 0.42 * choo - 0.18 * meowing,
        lookX * 0.55 + 0.25 * shake,
        -lookX * 0.1 + sleepy * 0.08 + 0.12 * sleep + nuzzle + smug + 0.12 * beckon + lean.y * 0.4
      );
      // Looking down, the head reaches out over the chest instead of turning on
      // the spot, which would push the chin through the neck and collar.
      const bow = Math.sin(clamp(head.rotation.x, 0, 0.6));
      head.position.y += 0.26 * bow;
      head.position.z += 0.24 * bow;
      eyeMat.uniforms.uPupil.value.set(clamp(lookX * 0.2 + glanceX, -0.45, 0.45), clamp(-lookY * 0.16 + glanceY, -0.4, 0.4));

      // ---- face ----
      const blink = bump((now - blinkAt) / 170);
      const slow = Math.min(1, bump((now - slowBlinkAt) / 1500) * 1.6);
      // lid angle: -0.45 smug half-lid, -0.95 attentive, -1.35 wide, 1.57 shut
      let lid = lerp(-0.45, -0.95, attentive);
      lid = lerp(lid, -1.35, excited);
      lid = lerp(lid, 0.15, sleepy);
      lid = lerp(lid, -1.4, startle);
      lid = lerp(lid, 1.2, slow);
      lid = lerp(lid, 1.55, Math.max(sleep, yawn, ah * 0.8, choo));
      lid = lerp(lid, 1.57, blink);
      eyeMat.uniforms.uLidShade.value = clamp(1.15 + lid, 0.12, 1);
      eyeMat.uniforms.uPupilR.value = 0.5 + 0.24 * excited + 0.06 * attentive - 0.1 * sleepy + 0.2 * startle;
      const gu = clamp((now - shadesAt) / 450, 0, 1);
      const gk = shadesOn ? 1 - Math.pow(1 - gu, 3) : 1 - gu * gu;
      shades.visible = gk > 0.01;
      shades.position.y = (1 - gk) * 0.7;
      const smiling = happy > 0.5 && sleep < 0.3 && open < 0.1;
      for (let i = 0; i < 2; i++) {
        eyes[i].visible = !smiling && gk < 0.5;
        happyEyes[i].visible = smiling && gk < 0.5;
        lids[i].rotation.x = lid;
        shutLines[i].visible = lid > 1.1;
        const s = i === 0 ? -1 : 1;
        const tw = (now - twitchAt[i]) / 380;
        const flick = tw >= 0 && tw < 1 ? Math.sin(tw * Math.PI * 2) * (1 - tw) * 0.5 : 0;
        headMat.uniforms[i ? "uEarR" : "uEarL"].value.set(
          -flick * 0.5 - 0.15 * happy + 0.1 * excited - 0.35 * yawn + 0.2 * startle - 0.3 * choo + 0.15 * meowing,
          -s * (0.22 * happy + 0.12 * sleepy + 0.12 * sleep + 0.3 * yawn - 0.08 * excited - 0.15 * startle + flick * 0.6 + 0.4 * choo)
        );
        whiskers[i].rotation.set(0, s * (0.18 * excited - 0.12 * happy), s * (0.12 * excited - 0.08 * sleep + 0.05 * Math.sin(breath)));
      }
      headMat.uniforms.uBlush.value = Math.max(happy, rub) * (1 - sleep);

      // ---- tail ----
      // The phase is accumulated, so changes of speed never make it snap.
      if (!reduceMotion) tailPhase += dt * (1.3 + happy * 1.8 + excited * 0.9) * (1 - 0.5 * sleepy) * (1 - 0.8 * sleep);
      const amp = 1 + happy * 0.6;
      for (let i = 0; i < 5; i++) tailPts[i].set(TAIL_REST[i][0], TAIL_REST[i][1], TAIL_REST[i][2]);
      tailPts[2].x += Math.sin(tailPhase + 0.5) * 0.02 * amp;
      tailPts[3].x += Math.sin(tailPhase) * 0.05 * amp;
      tailPts[4].x += Math.sin(tailPhase - 0.7) * 0.11 * amp;
      tailPts[4].y += Math.sin(tailPhase - 1.5) * 0.03 * amp - 0.25 * sleep;
      tailPts[3].y -= 0.12 * sleep;
      bendTail();

      // ---- arrival, hop, squash ----
      let y = 0;
      if (!entered) {
        const u = (now - enterAt) / 520;
        y = u < 1 ? 1.5 * (1 - u * u) : 0;
        if (u >= 1) {
          entered = true;
          land(0.2);
          greetAt = now + 650;
          setTimeout(start, 700);
        }
      }
      if (hop >= 0) {
        hop += dt / 0.6;
        if (hop < 0.16) squash = 0.12 * bump(hop / 0.16);
        else if (hop < 0.84) y = 0.34 * bump((hop - 0.16) / 0.68);
        else {
          hop = -1;
          land(0.12);
        }
      } else squash = Math.max(0, squash - dt * 0.6);
      const sq = squash * Math.cos((0.2 - squash) * 26) + 0.05 * choo - 0.09 * y;
      moveLetters(dt);
      cat.position.y = y + 0.05 * bump(1 - startle) * startle - perchDrop() - 0.02;
      cat.scale.set(1 + sq * 0.6, 1 - sq, 1 + sq * 0.6);
      shared.uSway.value.set(-lean.y * 1.2 + Math.sin(breath * 0.7) * 0.05, clamp(-(y - lastY) / Math.max(dt, 0.008) * 0.5, -1.2, 1.2), 0);
      lastY = y;
      ride(tmp.set(COLLAR[0], COLLAR[1], COLLAR[2]));
      collar.position.copy(tmp);
      collar.rotation.set(lean.x * 0.8 + 0.22 * bow, 0, lean.y * 0.8);
      collar.scale.setScalar(1 + bodyMat.uniforms.uBreath.value * 1.2);
      collar.userData.bell.rotation.z = Math.sin(t * 9) * (hop >= 0 || ballLive ? 0.4 : 0.03 + 0.08 * happy) - lean.y;
      moveBall(now);
      moveThread(Math.min(dt, 0.03));

      // ---- what shades the letters ----
      const cy = cat.position.y;
      spheres[0].set(0, cy + 0.42, 0.0, 0.5);
      spheres[1].set(head.position.x, cy + head.position.y, head.position.z, 0.46);
      arms.forEach((a, i) => spheres[2 + i].set(a.wrist.x, cy + a.wrist.y - 0.01, a.wrist.z + 0.04, 0.15));
      spheres[4].set(-0.33, cy + 0.1, 0.24, 0.15);
      spheres[5].set(0.33, cy + 0.1, 0.24, 0.15);
      spheres[6].set(ball.position.x, ball.position.y, ball.position.z, ballR);
    }
    let lastY = 0;
    function land(force) {
      squash = force;
      for (const L of letters) if (L.perch) L.v += force * 24;
    }

    // ---------- loop (paused off-screen / in a background tab) ----------
    let last = performance.now();
    let raf = 0, onScreen = true, built = false;
    let slowFor = 0, frames = 0;
    function frame(now) {
      raf = 0;
      const gap = Math.max(0, now - last); // a frame can be stamped before start() ran
      const dt = Math.min(0.05, gap / 1000);
      last = now;
      update(now, dt);
      renderer.render(scene, camera);
      // Too slow for a while: thinner coat first, then fewer pixels.
      if (++frames > 30 && gap < 250) {
        slowFor = gap > 24 ? slowFor + 1 : Math.max(0, slowFor - 2);
        if (slowFor > 45) {
          slowFor = 0;
          if (shells > 10) setShells(shells - 4);
          else if (dpr > 1) {
            dpr = Math.max(1, dpr - 0.25);
            resize();
          }
        }
      }
      if (onScreen && !document.hidden) raf = requestAnimationFrame(frame);
    }
    function start() {
      if (raf || !built || !onScreen || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
    new IntersectionObserver((entries) => {
      onScreen = entries[0].isIntersecting;
      if (onScreen) start();
    }).observe(canvas);
    document.addEventListener("visibilitychange", start);

    // ---------- build, then drop in ----------
    (async () => {
      const bodyGeo = await runSliced(surfaceNet(THREE, bodySDF, [-0.72, -0.05, -0.68], [0.72, 1.06, 0.68], 0.032, BODY_ATTRS, bodyCoat));
      const headGeo = await runSliced(surfaceNet(THREE, headSDF, [-0.92, -0.48, -0.68], [0.92, 1.0, 0.72], 0.028, HEAD_ATTRS, headCoat));
      const armGeo = await runSliced(surfaceNet(THREE, armSDF, [-0.2, -0.76, -0.2], [0.2, 0.24, 0.28], 0.026, ARM_ATTRS, armCoat));
      if (document.fonts) await document.fonts.ready;
      const glyphs = {};
      for (const ch of opts.chars) {
        if (!glyphs[ch]) {
          const f = glyphField(ch, '700 SIZEpx "Space Grotesk", sans-serif');
          await new Promise((r) => setTimeout(r));
          // meshed about the middle of its advance, y from the baseline
          const sdf = letterSDF(f), mid = f.width / 2;
          glyphs[ch] = f.blank
            ? new THREE.BufferGeometry()
            : await runSliced(surfaceNet(THREE, (x, y, z) => sdf(x + mid, y, z), [-mid - 0.09, -0.3, -LETTER_D - 0.03], [mid + 0.09, 0.82, LETTER_D + 0.03], 0.0185, [["aUp", 1]], (x, y) => [y], 0.5));
          glyphs[ch].instanceCount = 1;
        }
        const mesh = add(scene, glyphs[ch], letterMat);
        mesh.frustumCulled = false;
        letters.push({ mesh, x: 0, base: 0, q: 0, v: 0, lift: 0, lv: 0, tilt: 0, tv: 0, perch: false });
      }
      addFur(cat, bodyGeo, bodyMat);
      addFur(head, headGeo, headMat);
      for (const arm of arms) {
        const g = new THREE.InstancedBufferGeometry();
        g.index = armGeo.index;
        for (const k in armGeo.attributes) g.setAttribute(k, armGeo.attributes[k]);
        addFur(cat, g, arm.mat);
      }
      resize();
      new ResizeObserver(resize).observe(poster);
      built = true;
      hit.hidden = false;
      ballBtn.classList.add("ball-3d");
      prevBall.copy(ballHome);
      enterAt = lastActive = performance.now();
      update(performance.now(), 0);
      renderer.render(scene, camera);
      if (pending) lookAtPoint(pending[0], pending[1]);
      canvas.classList.add("ready");
      // cross-fade: the page's own letters and sun hand over to these
      setTimeout(() => built && poster.classList.add("is-3d"), 260);
      if (sky) sky.cv.classList.add("ready");
      start();
    })().catch((err) => {
      // Give the page back its own name, sun and cat.
      built = false;
      cancelAnimationFrame(raf);
      canvas.remove();
      if (sky) sky.cv.remove();
      hit.hidden = true;
      ballBtn.classList.remove("ball-3d");
      poster.classList.remove("is-3d");
      opts.onFail(err);
    });
    return true;
  }

  window.Cat3D = { mount };
})();
