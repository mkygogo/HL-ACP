# HL-ACP · All Terrain

[Play the full circuit](https://mkygogo.github.io/HL-ACP/?variant=all)

RP1 starts at A, crosses a balance beam and jumps an 18 cm gap to L. It crosses spaced planks to M, walks to C, climbs five 20 cm steps to N, crosses the roof to G and descends to D. The six segments cover 92.23 seconds of recorded MuJoCo simulation. Each segment starts from the previous stop with the measured map and robot state preserved.

Choose a stop above the timeline to replay a segment. **View jump** skips to the approach. Use the speed menu to play at 2×, Space to pause and the arrow keys to step through individual frames. The timeline and foot forces refer to the current segment.

## More routes

- [Jump the gap in both directions](https://mkygogo.github.io/HL-ACP/?variant=all&route=jump) on A → L → B → A.
- [Cross the stones and the narrow gap](https://mkygogo.github.io/HL-ACP/?variant=all&route=stones) on A → I → A → E.
- [Climb the 58° ladder](https://mkygogo.github.io/HL-ACP/?variant=all&skill=ladder) or [mount the 76 cm ledge](https://mkygogo.github.io/HL-ACP/?variant=all&skill=mantle). Choose **Jump to climb** to skip the walk and inspect the contact forces.

On the Circuit map, select a platform from B through N in **Overview** to play a recorded round trip from A. J and K stop at the entrances. The separate climbing routes end at the top. [Map 1](https://mkygogo.github.io/HL-ACP/?variant=0) and [Map 2](https://mkygogo.github.io/HL-ACP/?variant=1) retain their original routes.

## Ajian Motion

[Open Ajian Motion](https://mkygogo.github.io/HL-ACP/ajian.html) to compare RP1 with the original skeleton side by side or as an overlay. The original 13 clips include seven walking speeds, a continuous speed change, four stair sequences and a vertical ladder. Select a phase to pause there, then use the arrow keys to inspect the motion frame by frame.

- [Variable pace](https://mkygogo.github.io/HL-ACP/ajian.html?clip=pace) starts and ends at rest.
- [Walking at 0.92 m/s](https://mkygogo.github.io/HL-ACP/ajian.html?clip=walk92&display=split&view=side) compares the two gaits from the side.
- [Vertical ladder](https://mkygogo.github.io/HL-ACP/ajian.html?clip=ladder&display=split&view=side&t=5.58) pauses as RP1 moves onto the platform.

The [Ajian Motion 6.5.1](https://github.com/Ajian-Motion/ajian-motion) references retain the original 60 Hz timing. The skeleton and terrain are scaled to 78%. RP1 poses are fitted using inverse kinematics. These clips do not validate balance or contact forces. See the [Ajian Motion MIT license](LICENSE-ajian-motion.txt).

### Three 58° ladder climbs

[Compare Ajian S4, the previous reference and the HL simulation](https://mkygogo.github.io/HL-ACP/ajian.html?clip=trio&t=8.4). S4 generates its own foot placements and body motion. The earlier reference uses HL timing. Only the HL simulation provides contact forces.

**Match rungs** aligns the three views at 25 rung landings and the first step onto the deck. The sidebar shows the mean absolute difference from HL across 24 joint angles at the current frame. [Original timing](https://mkygogo.github.io/HL-ACP/ajian.html?clip=trio&sync=time) plays the three motions at their own speeds. [Overlay](https://mkygogo.github.io/HL-ACP/ajian.html?clip=trio&display=overlay&t=8.4) aligns the robot bases and shows HL in cyan.

### Inclined ladder comparison

[Compare the new ladder motions](https://mkygogo.github.io/HL-ACP/ajian.html?clip=incline&angle=58&pace=normal&t=10.5) with the original 58° simulation. Select 50°, 55°, 58°, 62° or 65° and choose Normal or Slow. Switching keeps both robots at the same point in the support sequence. Slow takes 30% longer and increases wrist and foot clearance.

The left view shows a kinematic RP1 reference. The right view shows the original HL simulation sampled at 50 Hz. Only the original simulation provides force measurements. Overlay aligns the robot bases and colors the original pose cyan. The bottom clock follows the new motion, while the link parameter `t` tracks the original simulation time.

The separate [HL 58° ladder replay](https://mkygogo.github.io/HL-ACP/?mode=ladder_full) shows a 200 Hz MuJoCo simulation with recorded wrist and foot loads.

The renderer uses [Three.js](LICENSE-three.txt) and the [RP1 Motion Viewer](LICENSE-motion-viewer.txt).
