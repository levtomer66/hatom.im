# Workout finish screen: image prompts

Pictures for the finish screen (`CompletionSummary` in `src/app/workout/page.tsx`).
The screen works without them: each slot shows a big emoji until its file exists.

## How to use

1. Paste the **style block** first, then one **subject** line. Keep the style block
   identical for every picture so the set looks like one family.
2. Generate square, 1024 × 1024. Pick the take where the figure is centred and
   nothing touches the edges.
3. Save as WebP (quality ~80, aim for under 150 KB) with the exact file name given,
   into `public/workout/heroes/` (objects and the extra scenes) or
   `public/workout/ranks/` (badges). Then commit.
4. If your model supports a negative prompt, use the one below.

The background must be flat near-black (#0A0A0A, the app's own background) so the
picture melts into the screen. The screen adds its own green glow behind the figure,
so don't ask for a glow in the background, only the rim light on the figure.

### Style block (heroes)

> Stylised 3D collectible figure, soft matte clay-and-vinyl material, chunky friendly
> proportions, big expressive eyes, subtle hand-made texture. The figure stands proudly
> on top of a single black iron barbell weight plate lying flat like a pedestal, the
> plate has a thin glowing green (#22C55E) edge. Cinematic studio lighting: warm key
> light from the upper left, strong green rim light from behind. Centred, full body in
> frame, three-quarter view, slight low camera angle so it looks heroic. Solid flat
> near-black background (#0A0A0A), no gradient, no floor, no scenery. Square 1:1.
> No text, no letters, no numbers, no logos, no watermark.

### Negative prompt

> text, letters, numbers, watermark, logo, signature, frame, border, busy background,
> floor, landscape, multiple figures, cropped, cut off, blurry, photorealistic,
> realistic fur photo, gore, scary, horror

## Heroes: one per weight comparison

The screen picks the object so your total volume is between 1× and 3× its weight
("You lifted 17,031 kg · that's like 2.1 T-Rexes"). The weights are the ones the app
uses (`CATALOG` in `src/lib/workout-brag.ts`). Each has a small fitness gag so the
set feels like ours, not a stock animal pack.

| # | File | Object (kg) | Subject line |
|---|------|-------------|--------------|
| 1 | `cat.webp` | House cat (4.5) | A chubby orange house cat wearing a tiny red sweatband, holding a miniature dumbbell over its head with both paws, smug face. |
| 2 | `bulldog.webp` | French bulldog (12) | A stocky French bulldog in a little black tank top, flexing one front leg like a bicep curl, tongue out, very proud. |
| 3 | `retriever.webp` | Golden retriever (30) | A happy golden retriever carrying a jump rope in its mouth, tail mid-wag, wearing a green bandana. |
| 4 | `kangaroo.webp` | Kangaroo (40) | A muscular kangaroo in red boxing gloves, standing on its tail in a fighting stance, confident grin. |
| 5 | `panda.webp` | Giant panda (100) | A round giant panda doing a squat with a bamboo stalk across its shoulders like a barbell, focused expression. |
| 6 | `lion.webp` | Lion (190) | A lion with a huge fluffy mane, a gym towel around its neck, roaring triumphantly with one paw raised. |
| 7 | `gorilla.webp` | Silverback gorilla (230) | A silverback gorilla beating its chest, wearing a wide leather lifting belt, intense but friendly. |
| 8 | `grizzly.webp` | Grizzly bear (400) | A big grizzly bear standing upright, holding a kettlebell in each paw, wearing a sweatband. |
| 9 | `piano.webp` | Grand piano (450) | A shiny black grand piano with cartoon arms flexing both biceps, lid open like a big grin, keys as teeth. |
| 10 | `horse.webp` | Horse (550) | A brown horse rearing up on its hind legs, wearing a green number bib like a race runner, mane flowing. |
| 11 | `polar-bear.webp` | Polar bear (600) | A fluffy polar bear doing a deadlift with a block of ice as the weight, determined face, a few snowflakes. |
| 12 | `cow.webp` | Dairy cow (750) | A black-and-white dairy cow wearing a tiny gold medal, standing proudly, chewing, cowbell on its neck. |
| 13 | `great-white.webp` | Great white shark (1,100) | A great white shark standing upright on its tail fin, holding a dumbbell in one fin, toothy grin, a few water droplets around it. |
| 14 | `giraffe.webp` | Giraffe (1,300) | A tall giraffe with a gym towel draped over its long neck, doing a calf raise on its toes, cheerful. |
| 15 | `hippo.webp` | Hippo (1,500) | A huge grey hippo in a pink swimming cap, mouth wide open in a happy shout, flexing. |
| 16 | `rhino.webp` | Rhino (2,300) | A charging rhino mid-stride with a sweatband around its horn, dust puffs at its feet. |
| 17 | `mammoth.webp` | Woolly mammoth (3,500) | A shaggy woolly mammoth lifting a log with its trunk like a barbell, curled tusks, proud. |
| 18 | `orca.webp` | Orca (4,500) | An orca leaping upright out of a small splash of water, one fin raised in a victory pose. |
| 19 | `elephant.webp` | Elephant (6,000) | An African elephant standing on its hind legs, lifting a giant dumbbell with its trunk, ears spread wide. |
| 20 | `t-rex.webp` | T-Rex (8,000) | A green T-Rex trying to do a push-up with its tiny arms, frustrated but determined face, a sweat drop. |
| 21 | `bus.webp` | Double-decker bus (12,000) | A red double-decker bus with friendly headlight eyes and a grille smile, wearing a sweatband around its roof, tilting forward as if sprinting. |
| 22 | `fire-truck.webp` | Fire truck (15,000) | A red fire truck with headlight eyes, its ladder raised like an arm flexing, lights flashing. |
| 23 | `humpback.webp` | Humpback whale (30,000) | A humpback whale breaching straight up out of a small wave, long pectoral fins spread like wings, joyful. |
| 24 | `tank.webp` | Army tank (40,000) | A cute rounded olive-green tank with big cartoon eyes on the turret, its barrel bent into a flexing arm, no weapons fire, playful. |
| 25 | `brachiosaurus.webp` | Brachiosaurus (60,000) | A long-necked brachiosaurus with its head held high wearing a tiny headband, smiling, gentle giant. |
| 26 | `blue-whale.webp` | Blue whale (150,000) | A massive blue whale arching out of the water with a crown of water spray, majestic, tiny barbell balanced on its nose. |
| 27 | `jet.webp` | Passenger jet (200,000) | A white passenger jet with a friendly face on its nose, pointing upward into a steep climb, wings flexed, small contrail puffs. |

## Extra scenes (same style block)

| File | Used for | Subject line |
|------|----------|--------------|
| `bodyweight.webp` | A workout with sets but almost no weight (timed holds, light bodyweight) | A cheerful clay stopwatch character with little arms and legs holding a plank position, a bead of sweat, proud. |
| `level-up.webp` | Shown when this workout crossed a level | A glowing golden trophy shaped like a dumbbell standing upright, bursting with small green and gold sparks and confetti, triumphant. |

## Rank badges

Square 512 × 512, saved to `public/workout/ranks/<rank>.webp`. Use this **badge
style block** instead of the hero one, plus one line from the table:

> A single game achievement badge, front view, perfectly centred: a hexagonal emblem
> with a raised dumbbell symbol in the middle, bevelled edges, glossy 3D render, soft
> studio light, subtle sparkle highlight on the top-left edge. Solid flat near-black
> background (#0A0A0A). Square 1:1. No text, no letters, no numbers.

| File | Levels | Badge line |
|------|--------|------------|
| `bronze.webp` | 1–4 | Polished warm bronze metal, simple single border. |
| `silver.webp` | 5–9 | Brushed silver metal with a cool blue tint, double border. |
| `gold.webp` | 10–14 | Shiny gold metal, double border with small laurel leaves on both sides. |
| `platinum.webp` | 15–19 | Pale platinum with a mint-green sheen, laurel leaves, a small star on top. |
| `diamond.webp` | 20–29 | Faceted icy-blue crystal emblem with a silver frame, light refracting through it. |
| `legend.webp` | 30+ | Black obsidian emblem with glowing green (#22C55E) cracks of light, gold frame, wings on both sides, small flame on top. |
