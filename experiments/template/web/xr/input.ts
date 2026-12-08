export interface XRPlacementTarget {
  place(): boolean;
  setScale(scale: number): void;
  resetPlacement(): void;
}

interface Point {
  x: number;
  y: number;
}

function isControl(event: Event): boolean {
  const target = event.target as Element | null;
  return Boolean(target?.closest?.("[data-xr-controls]"));
}

export class XRInput {
  private readonly listeners = new AbortController();
  private readonly touches = new Map<number, Point>();
  private readonly allTouches = new Set<number>();
  private readonly eligibleSelects = new Set<XRInputSource>();
  private pinch?: { distance: number; scale: number };
  private pinched = false;
  private placed = false;
  private scale = 1;

  constructor(
    session: XRSession,
    overlay: HTMLElement,
    private readonly target: XRPlacementTarget,
    private readonly onPlaced: () => void = () => {},
  ) {
    const options = { signal: this.listeners.signal };

    overlay.addEventListener(
      "beforexrselect",
      (event) => {
        if (isControl(event) || this.allTouches.size >= 2) event.preventDefault();
      },
      options,
    );

    session.addEventListener(
      "selectstart",
      (event) => {
        if (!this.pinched || this.allTouches.size === 0) this.eligibleSelects.add(event.inputSource);
      },
      options,
    );
    session.addEventListener(
      "selectend",
      (event) => {
        this.eligibleSelects.delete(event.inputSource);
      },
      options,
    );
    session.addEventListener(
      "select",
      (event) => {
        if (!this.eligibleSelects.delete(event.inputSource) || this.pinched || !this.target.place())
          return;
        this.placed = true;
        this.onPlaced();
      },
      options,
    );

    overlay.addEventListener(
      "pointerdown",
      (event) => {
        if (event.pointerType !== "touch") return;
        if (this.allTouches.size === 0) this.pinched = false;
        this.allTouches.add(event.pointerId);
        if (!isControl(event)) this.updateTouch(event);
        if (this.allTouches.size >= 2) {
          this.pinched = true;
          this.eligibleSelects.clear();
        }
        this.beginPinch();
      },
      options,
    );

    overlay.addEventListener(
      "pointermove",
      (event) => {
        if (!this.touches.has(event.pointerId)) return;
        this.updateTouch(event);
        if (this.allTouches.size !== 2 || this.touches.size !== 2 || !this.placed) return;
        if (!this.pinch) {
          this.beginPinch();
          return;
        }
        const scale = (this.pinch.scale * this.distance()) / this.pinch.distance;
        if (!Number.isFinite(scale)) return;
        this.scale = Math.min(5, Math.max(0.1, scale));
        this.target.setScale(this.scale);
      },
      options,
    );

    overlay.addEventListener("pointerup", (event) => this.finishTouch(event), options);
    for (const type of ["pointercancel", "lostpointercapture"] as const) {
      overlay.addEventListener(
        type,
        (event) => {
          if (this.finishTouch(event)) this.eligibleSelects.clear();
        },
        options,
      );
    }
  }

  reset() {
    this.eligibleSelects.clear();
    this.pinch = undefined;
    this.placed = false;
    this.scale = 1;
    this.target.resetPlacement();
  }

  dispose() {
    this.listeners.abort();
    this.eligibleSelects.clear();
    this.touches.clear();
    this.allTouches.clear();
  }

  private updateTouch(event: PointerEvent) {
    this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  private finishTouch(event: PointerEvent): boolean {
    if (!this.allTouches.delete(event.pointerId)) return false;
    this.touches.delete(event.pointerId);
    this.beginPinch();
    return true;
  }

  private beginPinch() {
    this.pinch = undefined;
    if (this.allTouches.size !== 2 || this.touches.size !== 2) return;
    const distance = this.distance();
    if (distance > 0) this.pinch = { distance, scale: this.scale };
  }

  private distance() {
    const [first, second] = this.touches.values();
    return Math.hypot(first.x - second.x, first.y - second.y);
  }
}
