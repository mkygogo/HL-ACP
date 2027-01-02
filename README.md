# HL-ACP · All Terrain

[Play the full circuit](https://mkygogo.github.io/HL-ACP/?variant=all)

RP1 starts at A, crosses a balance beam and jumps an 18 cm gap to L. It crosses spaced planks to M, walks to C, climbs five 20 cm steps to N, crosses the roof to G and descends to D. The six segments cover 92.23 seconds of recorded MuJoCo simulation. Each segment starts from the previous stop with the measured map and robot state preserved.

Choose a stop above the timeline to replay a segment. **View jump** skips to the approach. Use the speed menu to play at 2×, Space to pause and the arrow keys to step through individual frames. The timeline and foot forces refer to the current segment.

## More routes

- [Jump the gap in both directions](https://mkygogo.github.io/HL-ACP/?variant=all&route=jump) on A → L → B → A.
- [Cross the stones and the narrow gap](https://mkygogo.github.io/HL-ACP/?variant=all&route=stones) on A → I → A → E.
- [Climb the 58° ladder](https://mkygogo.github.io/HL-ACP/?variant=all&skill=ladder) or [mount the 76 cm ledge](https://mkygogo.github.io/HL-ACP/?variant=all&skill=mantle). Choose **Jump to climb** to skip the walk and inspect the contact forces.

On the Circuit map, select a platform from B through N in **Overview** to play a recorded round trip from A. J and K stop at the entrances. The separate climbing routes end at the top. [Map 1](https://mkygogo.github.io/HL-ACP/?variant=0) and [Map 2](https://mkygogo.github.io/HL-ACP/?variant=1) retain their original routes.

The renderer uses [Three.js](LICENSE-three.txt) and the [RP1 Motion Viewer](LICENSE-motion-viewer.txt).
