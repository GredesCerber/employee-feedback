// #443: counters that are off-screen on mount show their final value (print, full-page screenshots);
// counters on screen still animate from 0.
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CountUp } from '../src/features/CountUp';

type Callback = (entries: Array<{ isIntersecting: boolean }>) => void;
let observers: Array<{ callback: Callback; disconnected: boolean }> = [];
let frames: Array<(time: number) => void> = [];

beforeEach(() => {
  observers = [];
  frames = [];
  vi.stubGlobal('IntersectionObserver', class {
    record: { callback: Callback; disconnected: boolean };
    constructor(callback: Callback) { this.record = { callback, disconnected: false }; observers.push(this.record); }
    observe() {}
    disconnect() { this.record.disconnected = true; }
  });
  vi.stubGlobal('requestAnimationFrame', (cb: (time: number) => void) => { frames.push(cb); return frames.length; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as typeof window.matchMedia;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const format = (value: number) => String(Math.round(value));
const shown = (container: HTMLElement) => container.querySelector('[aria-hidden="true"]')?.textContent ?? container.textContent;
const runFrames = (time: number) => act(() => { const pending = frames; frames = []; pending.forEach(frame => frame(time)); });

describe('#443 CountUp', () => {
  it('shows the final value at once when it is off-screen on the first observation', () => {
    const { container } = render(<CountUp value={42} format={format} />);
    act(() => observers[0]!.callback([{ isIntersecting: false }]));
    expect(container.textContent).toBe('42');
    expect(observers[0]!.disconnected).toBe(true);
    expect(frames).toHaveLength(0);
  });

  it('still animates from 0 when it is on screen', () => {
    const { container } = render(<CountUp value={42} format={format} />);
    expect(shown(container)).toBe('0');
    act(() => observers[0]!.callback([{ isIntersecting: true }]));
    runFrames(0);
    runFrames(300);
    const middle = Number(shown(container));
    expect(middle).toBeGreaterThan(0);
    expect(middle).toBeLessThan(42);
    runFrames(700);
    expect(container.textContent).toBe('42');
  });

  it('jumps to the final value before printing', () => {
    const { container } = render(<CountUp value={42} format={format} />);
    act(() => observers[0]!.callback([{ isIntersecting: true }]));
    runFrames(0);
    act(() => { window.dispatchEvent(new Event('beforeprint')); });
    expect(container.textContent).toBe('42');
  });
});
