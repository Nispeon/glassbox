import { describe, expect, it } from 'vitest';
import {
  createTrackpadSwipeTracker,
  mapAppCommandToNavAction,
  mapKeyInputToNavAction,
  mapMouseButtonToNavAction,
} from '../../src/core/navigation-gestures.js';

describe('navigation-gestures', () => {
  describe('mapAppCommandToNavAction', () => {
    it('maps browser app-commands to navigation actions', () => {
      expect(mapAppCommandToNavAction('browser-backward')).toBe('back');
      expect(mapAppCommandToNavAction('browser-forward')).toBe('forward');
      expect(mapAppCommandToNavAction('browser-refresh')).toBe('reload');
      expect(mapAppCommandToNavAction('browser-home')).toBeNull();
      expect(mapAppCommandToNavAction('')).toBeNull();
    });
  });

  describe('mapMouseButtonToNavAction', () => {
    it('maps side mouse buttons 3 and 4 to back and forward', () => {
      expect(mapMouseButtonToNavAction(3)).toBe('back');
      expect(mapMouseButtonToNavAction(4)).toBe('forward');
      expect(mapMouseButtonToNavAction(0)).toBeNull();
      expect(mapMouseButtonToNavAction(1)).toBeNull();
      expect(mapMouseButtonToNavAction(2)).toBeNull();
    });
  });

  describe('mapKeyInputToNavAction', () => {
    it('maps Linux/Windows navigation shortcuts', () => {
      expect(mapKeyInputToNavAction({ key: 'BrowserBack' }, 'linux')).toBe('back');
      expect(mapKeyInputToNavAction({ key: 'ArrowLeft', alt: true }, 'linux')).toBe('back');
      expect(mapKeyInputToNavAction({ key: 'BrowserForward' }, 'win32')).toBe('forward');
      expect(mapKeyInputToNavAction({ key: 'ArrowRight', alt: true }, 'win32')).toBe('forward');
      expect(mapKeyInputToNavAction({ key: 'BrowserRefresh' }, 'linux')).toBe('reload');
      expect(mapKeyInputToNavAction({ key: 'F5' }, 'linux')).toBe('reload');
      expect(mapKeyInputToNavAction({ key: 'r', control: true }, 'linux')).toBe('reload');
      expect(mapKeyInputToNavAction({ key: 'R', control: true, shift: true }, 'linux')).toBe(
        'reload',
      );
    });

    it('maps macOS Cmd+[ / Cmd+] and Cmd+R shortcuts only on darwin', () => {
      expect(mapKeyInputToNavAction({ key: '[', meta: true }, 'darwin')).toBe('back');
      expect(mapKeyInputToNavAction({ key: ']', meta: true }, 'darwin')).toBe('forward');
      expect(mapKeyInputToNavAction({ key: 'r', meta: true }, 'darwin')).toBe('reload');

      expect(mapKeyInputToNavAction({ key: '[', meta: true }, 'linux')).toBeNull();
      expect(mapKeyInputToNavAction({ key: ']', meta: true }, 'linux')).toBeNull();
    });

    it('ignores auto-repeat events and modified Alt+R', () => {
      expect(
        mapKeyInputToNavAction({ key: 'ArrowLeft', alt: true, isAutoRepeat: true }, 'linux'),
      ).toBeNull();
      expect(mapKeyInputToNavAction({ key: 'F5', isAutoRepeat: true }, 'linux')).toBeNull();
      expect(
        mapKeyInputToNavAction({ key: 'r', control: true, alt: true }, 'linux'),
      ).toBeNull();
      expect(mapKeyInputToNavAction({ key: 'ArrowLeft' }, 'linux')).toBeNull();
    });
  });

  describe('createTrackpadSwipeTracker', () => {
    it('emits smooth indicator progress and triggers back on left-edge horizontal swipe', () => {
      const tracker = createTrackpadSwipeTracker();

      // Below indicator threshold (24px)
      const r1 = tracker.feed({
        deltaX: -15,
        deltaY: 1,
        deltaMode: 0,
        canScrollLeft: false,
        canScrollRight: false,
        nowMs: 100,
      });
      expect(r1).toEqual({ action: null, indicator: null });

      // Crosses indicator threshold (total -40px)
      const r2 = tracker.feed({
        deltaX: -25,
        deltaY: 2,
        deltaMode: 0,
        canScrollLeft: false,
        canScrollRight: false,
        nowMs: 120,
      });
      expect(r2.action).toBeNull();
      expect(r2.indicator).not.toBeNull();
      expect(r2.indicator?.direction).toBe('back');
      expect(r2.indicator?.progress).toBeGreaterThan(0);
      expect(r2.indicator?.progress).toBeLessThan(1);

      // Accumulates more (total -85px)
      const r3 = tracker.feed({
        deltaX: -45,
        deltaY: -3,
        deltaMode: 0,
        canScrollLeft: false,
        canScrollRight: false,
        nowMs: 140,
      });
      expect(r3.action).toBeNull();
      expect(r3.indicator?.direction).toBe('back');
      expect(r3.indicator?.progress).toBeGreaterThan(r2.indicator!.progress);

      // Crosses trigger threshold (total -115px >= 105px)
      const r4 = tracker.feed({
        deltaX: -30,
        deltaY: 0,
        deltaMode: 0,
        canScrollLeft: false,
        canScrollRight: false,
        nowMs: 160,
      });
      expect(r4).toEqual({ action: 'back', indicator: null });
    });

    it('triggers forward on right-edge horizontal swipe', () => {
      const tracker = createTrackpadSwipeTracker();

      expect(
        tracker.feed({
          deltaX: 50,
          deltaY: 0,
          canScrollLeft: false,
          canScrollRight: false,
          nowMs: 100,
        }).indicator?.direction,
      ).toBe('forward');

      expect(
        tracker.feed({
          deltaX: 60,
          deltaY: 0,
          canScrollLeft: false,
          canScrollRight: false,
          nowMs: 120,
        }),
      ).toEqual({ action: 'forward', indicator: null });
    });

    it('respects scrollable containers and does not trigger when ancestor can still scroll', () => {
      const tracker = createTrackpadSwipeTracker();

      for (let i = 0; i < 6; i++) {
        const res = tracker.feed({
          deltaX: -40,
          deltaY: 0,
          canScrollLeft: true,
          canScrollRight: false,
          nowMs: 100 + i * 20,
        });
        expect(res).toEqual({ action: null, indicator: null });
      }

      for (let i = 0; i < 6; i++) {
        const res = tracker.feed({
          deltaX: 40,
          deltaY: 0,
          canScrollLeft: false,
          canScrollRight: true,
          nowMs: 300 + i * 20,
        });
        expect(res).toEqual({ action: null, indicator: null });
      }
    });

    it('rejects predominantly vertical scrolls and resets progress', () => {
      const tracker = createTrackpadSwipeTracker();

      const r1 = tracker.feed({
        deltaX: -60,
        deltaY: 0,
        canScrollLeft: false,
        canScrollRight: false,
        nowMs: 100,
      });
      expect(r1.indicator?.direction).toBe('back');

      // Predominantly vertical event resets accumulated progress
      const r2 = tracker.feed({
        deltaX: -10,
        deltaY: 25,
        canScrollLeft: false,
        canScrollRight: false,
        nowMs: 120,
      });
      expect(r2).toEqual({ action: null, indicator: null });

      // Following small horizontal delta starts from zero, so -55px does not trigger 105px
      const r3 = tracker.feed({
        deltaX: -55,
        deltaY: 0,
        canScrollLeft: false,
        canScrollRight: false,
        nowMs: 140,
      });
      expect(r3.action).toBeNull();
      expect(r3.indicator?.direction).toBe('back');
    });

    it('enforces cooldown so touchpad inertia never double-fires', () => {
      const tracker = createTrackpadSwipeTracker({ cooldownMs: 650 });

      const trigger = tracker.feed({
        deltaX: -120,
        deltaY: 0,
        canScrollLeft: false,
        canScrollRight: false,
        nowMs: 1000,
      });
      expect(trigger).toEqual({ action: 'back', indicator: null });

      // Momentum events during cooldown are completely ignored
      for (const t of [1050, 1200, 1450, 1649]) {
        expect(
          tracker.feed({
            deltaX: -120,
            deltaY: 0,
            canScrollLeft: false,
            canScrollRight: false,
            nowMs: t,
          }),
        ).toEqual({ action: null, indicator: null });
      }

      // After cooldown expires, a fresh swipe works again
      expect(
        tracker.feed({
          deltaX: -120,
          deltaY: 0,
          canScrollLeft: false,
          canScrollRight: false,
          nowMs: 1650,
        }),
      ).toEqual({ action: 'back', indicator: null });
    });

    it('resets accumulated delta after idle timeout, ignores non-pixel wheels, and supports reset()', () => {
      const tracker = createTrackpadSwipeTracker({ idleResetMs: 320 });

      // Non-pixel wheel (deltaMode = 1 lines) is ignored
      expect(
        tracker.feed({
          deltaX: -200,
          deltaY: 0,
          deltaMode: 1,
          canScrollLeft: false,
          canScrollRight: false,
          nowMs: 100,
        }),
      ).toEqual({ action: null, indicator: null });

      // Accumulate 70px
      const r1 = tracker.feed({
        deltaX: -70,
        deltaY: 0,
        deltaMode: 0,
        canScrollLeft: false,
        canScrollRight: false,
        nowMs: 200,
      });
      expect(r1.indicator?.direction).toBe('back');

      // Idle gap > 320ms resets accumulated progress
      const r2 = tracker.feed({
        deltaX: -45,
        deltaY: 0,
        deltaMode: 0,
        canScrollLeft: false,
        canScrollRight: false,
        nowMs: 600,
      });
      expect(r2.action).toBeNull();
      expect(r2.indicator?.direction).toBe('back');

      // Explicit reset clears accumulated progress
      tracker.reset();
      const r3 = tracker.feed({
        deltaX: -15,
        deltaY: 0,
        deltaMode: 0,
        canScrollLeft: false,
        canScrollRight: false,
        nowMs: 620,
      });
      expect(r3).toEqual({ action: null, indicator: null });
    });
  });
});
