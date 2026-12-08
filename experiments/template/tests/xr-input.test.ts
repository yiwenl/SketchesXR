import assert from "node:assert/strict";
import { test } from "node:test";
import { XRInput } from "../web/xr/input";

function setup() {
  const session = new EventTarget() as XRSession;
  const overlay = new EventTarget() as HTMLElement;
  const scales: number[] = [];
  let placements = 0;
  let resets = 0;
  let hasHit = true;
  const input = new XRInput(session, overlay, {
    place: () => {
      if (!hasHit) return false;
      placements += 1;
      return true;
    },
    setScale: (value) => scales.push(value),
    resetPlacement: () => {
      resets += 1;
    },
  });
  const primary = {};
  const secondary = {};

  function select(type: string, inputSource = primary) {
    const event = Object.assign(new Event(type), { inputSource });
    session.dispatchEvent(event);
  }

  function pointer(type: string, id: number, x: number, control = false) {
    const event = Object.assign(new Event(type), {
      pointerType: "touch",
      pointerId: id,
      clientX: x,
      clientY: 0,
    });
    if (control) Object.defineProperty(event, "target", { value: { closest: () => true } });
    overlay.dispatchEvent(event);
  }

  return {
    input,
    overlay,
    select,
    pointer,
    secondary,
    scales,
    placements: () => placements,
    resets: () => resets,
    removeHit: () => {
      hasHit = false;
    },
  };
}

test("a pinch suppresses selects even after lift and only a fresh tap can place", () => {
  const { input, select, pointer, secondary, placements, scales } = setup();
  select("selectstart");
  select("select");
  assert.equal(placements(), 1);
  select("selectstart"); // XR input may arrive before the first DOM pointerdown.
  pointer("pointerdown", 1, 0);
  pointer("pointerdown", 2, 10);
  select("selectstart", secondary);
  pointer("pointermove", 2, 200);
  pointer("pointermove", 2, 0.1);
  pointer("pointerup", 2, 0.1);
  pointer("pointerup", 1, 0);
  select("select", secondary);
  select("select");
  select("selectstart", secondary);
  select("select", secondary);
  assert.equal(placements(), 1);
  assert.deepEqual(scales, [5, 0.1]);

  select("selectstart");
  pointer("pointerdown", 3, 0);
  pointer("pointerup", 3, 0);
  select("select");
  assert.equal(placements(), 2);
  input.dispose();
});

test("mixed control and scene touches suppress placement without scaling", () => {
  const { input, select, pointer, placements, scales } = setup();
  select("selectstart");
  select("select");
  pointer("pointerdown", 1, 0);
  select("selectstart");
  pointer("pointerdown", 2, 10, true);
  pointer("pointermove", 1, 20);
  pointer("pointerup", 1, 20);
  select("select");
  pointer("pointerup", 2, 10, true);
  assert.equal(placements(), 1);
  assert.deepEqual(scales, []);
  pointer("pointerdown", 3, 0);
  select("selectstart");
  pointer("pointerup", 3, 0);
  select("select");
  assert.equal(placements(), 2);
  input.dispose();
});

test("suppresses browser XR selection on UI and drops cancelled or disposed interactions", () => {
  const { input, overlay, select, pointer, placements, resets, scales } = setup();
  const ui = new Event("beforexrselect", { cancelable: true });
  Object.defineProperty(ui, "target", { value: { closest: () => true } });
  assert.equal(overlay.dispatchEvent(ui), false);
  assert.equal(overlay.dispatchEvent(new Event("beforexrselect", { cancelable: true })), true);

  pointer("pointerdown", 1, 0);
  select("selectstart");
  pointer("pointercancel", 1, 0);
  select("select");
  assert.equal(placements(), 0);

  select("selectstart");
  input.reset();
  select("select");
  assert.equal(placements(), 0);
  assert.equal(resets(), 1);

  input.dispose();
  select("selectstart");
  select("select");
  assert.equal(placements(), 0);
  assert.deepEqual(scales, []);
});

test("pinching without valid placement leaves the scene scale alone", () => {
  const { input, removeHit, select, pointer, placements, scales } = setup();
  removeHit();
  select("selectstart");
  select("select");
  pointer("pointerdown", 1, 0);
  pointer("pointerdown", 2, 10);
  pointer("pointermove", 2, 20);
  assert.equal(placements(), 0);
  assert.deepEqual(scales, []);
  input.dispose();
});
