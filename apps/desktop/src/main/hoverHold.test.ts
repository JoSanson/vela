import { describe, expect, it, vi } from 'vitest';
import { HoverHold } from './hoverHold';

describe('HoverHold', () => {
  it('is held from the first hold to the last release, then reports once', () => {
    const released = vi.fn();
    const hold = new HoverHold(released);
    expect(hold.held).toBe(false);
    const popup = hold.hold();
    const menu = hold.hold();
    expect(hold.held).toBe(true);
    popup();
    expect(hold.held).toBe(true);
    expect(released).not.toHaveBeenCalled();
    menu();
    expect(hold.held).toBe(false);
    expect(released).toHaveBeenCalledTimes(1);
  });

  it('ignores a release called twice (a window reports both blur and closed)', () => {
    const released = vi.fn();
    const hold = new HoverHold(released);
    const a = hold.hold();
    const b = hold.hold();
    a();
    a();
    expect(hold.held).toBe(true);
    b();
    expect(released).toHaveBeenCalledTimes(1);
  });
});
