import { pinchView, wheelZoom, zoomView, type MapView } from './mapView';

/** The point of the map under this point of the screen. */
const under = (v: MapView, x: number, y: number) => [(x - v.x) / v.z, (y - v.y) / v.z];
const near = (a: number[], b: number[]) => a.forEach((n, i) => expect(n).toBeCloseTo(b[i], 6));

describe('mapView', () => {
  const v: MapView = { z: 0.8, x: 40, y: -120 };

  it('keeps what is between two fingers between them', () => {
    const to = { x: 260, y: 300, d: 180 };
    const next = pinchView(v, { x: 200, y: 330, d: 120 }, to);
    expect(next.z).toBeCloseTo(1.2);
    near(under(next, to.x, to.y), under(v, 200, 330));
  });

  it('moves the map with two fingers that stay as far apart', () => {
    const next = pinchView(v, { x: 200, y: 330, d: 120 }, { x: 250, y: 300, d: 120 });
    expect(next.z).toBeCloseTo(v.z);
    near([next.x, next.y], [90, -150]);
  });

  it('stops at the closest and the farthest zoom, and still follows the fingers', () => {
    const next = pinchView(v, { x: 200, y: 330, d: 50 }, { x: 210, y: 330, d: 900 });
    expect(next.z).toBe(2.5);
    near(under(next, 210, 330), under(v, 200, 330));
    expect(pinchView(v, { x: 0, y: 0, d: 900 }, { x: 0, y: 0, d: 1 }).z).toBe(0.3);
    // fingers on the same spot do not blow the map up
    expect(pinchView(v, { x: 0, y: 0, d: 0 }, { x: 0, y: 0, d: 0 }).z).toBe(0.3);
  });

  it('zooms around a point', () => {
    const next = zoomView(v, 1.25, 180, 400);
    expect(next.z).toBeCloseTo(1);
    near(under(next, 180, 400), under(v, 180, 400));
  });

  it('zooms with the wheel as far as it turned', () => {
    // a notch of a mouse, in and out
    expect(wheelZoom({ deltaY: -100 })).toBeCloseTo(1.12, 2);
    expect(wheelZoom({ deltaY: 100 })).toBeCloseTo(0.89, 2);
    expect(wheelZoom({ deltaY: -3, deltaMode: 1 })).toBeCloseTo(1.12, 2);
    // a trackpad: many small steps add up to the same
    let z = 1;
    for (let i = 0; i < 25; i++) z *= wheelZoom({ deltaY: -4 });
    expect(z).toBeCloseTo(wheelZoom({ deltaY: -100 }), 6);
    // sideways only
    expect(wheelZoom({ deltaY: 0 })).toBe(1);
    // its pinch, and ctrl with a mouse
    expect(wheelZoom({ deltaY: -5, ctrlKey: true })).toBeCloseTo(1.05, 2);
    expect(wheelZoom({ deltaY: -100, ctrlKey: true })).toBe(1.2);
  });
});
