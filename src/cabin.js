// The seat contract between the animation library and whatever car people sit in. The ride clips (anims.js: drive,
// drive_cool, drive_by, passenger_wave) put the hips, feet and hands by it, and a game builds its car's cabin to the
// same numbers, so the model and whoever drives it can't drift apart. A game with a different car calls
// setCabin({ ... }) before it poses anyone in it (a partial object is merged; `wheel` too).
//
// The cabin, in the car's frame (+z forward, +x the driver's side: left-hand drive). Where people sit is fixed by it —
// the game's seating puts the driver's hips at (hipX, hipY, hipZ) and his hands on the wheel's rim — so the model
// and whoever drives it can't drift apart. Seats: z of the cushion's back edge, the back's top and its z.
export const CABIN = {
  hipX: 0.38, hipY: 0.72, hipZ: -0.24, floorY: 0.36, pedalZ: 0.42, seatW: 1.3,
  front: -0.42, frontTop: 1.4, frontBack: -0.5, rear: -0.86, rearTop: 1.22, rearBack: -0.9,
  dashY: 0.92, dashZ: 0.52,
  open: [-1.08, 0.78], doorDrop: 0.09, // the open tub between the tail and the cowl (z), and how far the door tops sit under the crown
  doorTop: 0.98, doorX: 0.7, // roughly where the door top is beside the front bench (height, inner face's |x|): an elbow on the door
  wheel: { x: 0.38, y: 1.12, z: 0.2, r: 0.17, tilt: 0.5 }, // rim radius r; its top leans away from the driver by `tilt` rad
};
// a point on the wheel's rim, `a` rad round from 3 o'clock (anticlockwise as the driver sees it), in the car's frame
export function wheelPoint(a, out = []) {
  const W = CABIN.wheel, c = Math.cos(a) * W.r, s = Math.sin(a) * W.r;
  // the rim's "up" leans away from the driver by tilt: (0, cos t, sin t); 3 o'clock is the driver's right (-x)
  out[0] = W.x - c; out[1] = W.y + s * Math.cos(W.tilt); out[2] = W.z + s * Math.sin(W.tilt);
  return out;
}

export function setCabin(c = {}) {
  const { wheel, ...rest } = c; Object.assign(CABIN, rest); if (wheel) Object.assign(CABIN.wheel, wheel);
  return CABIN;
}
