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

      // Below indicator threshold (30px)
      const r1 = tracker.feed({
        deltaX: -20,
        deltaY: 1,
        deltaMode: 0,
        canScrollLeft: false,
        canScrollRight: false,
        nowMs: 100,
      });
      expect(r1).toEqual({ action: null, indicator: null });

      // Crosses indicator threshold (total -55px >= 30px)
      const r2 = tracker.feed({
        deltaX: -35,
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

      // Accumulates more (total -115px) — still below calibrated 160px trigger
      const r3 = tracker.feed({
        deltaX: -60,
        deltaY: -3,
        deltaMode: 0,
        canScrollLeft: false,
        canScrollRight: false,
        nowMs: 140,
      });
      expect(r3.action).toBeNull();
      expect(r3.indicator?.direction).toBe('back');
      expect(r3.indicator?.progress).toBeGreaterThan(r2.indicator!.progress);

      // Small nudge up to -150px still shows indicator progress without firing
      const r3b = tracker.feed({
        deltaX: -35,
        deltaY: 0,
        deltaMode: 0,
        canScrollLeft: false,
        canScrollRight: false,
        nowMs: 150,
      });
      expect(r3b.action).toBeNull();
      expect(r3b.indicator?.direction).toBe('back');
      expect(r3b.indicator?.progress).toBeLessThan(1);

      // Crosses calibrated trigger threshold (total -170px >= 160px)
      const r4 = tracker.feed({
        deltaX: -20,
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
          deltaX: 60,
          deltaY: 0,
          canScrollLeft: false,
          canScrollRight: false,
          nowMs: 100,
        }).indicator?.direction,
      ).toBe('forward');

      expect(
        tracker.feed({
          deltaX: 110,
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

      // Following small horizontal delta starts from zero, so -55px does not trigger 160px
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

    it('locks motion across 1500ms+ of continuous inertia events until a genuine idle pause', () => {
      const tracker = createTrackpadSwipeTracker();

      const trigger = tracker.feed({
        deltaX: -180,
        deltaY: 0,
        canScrollLeft: false,
        canScrollRight: false,
        nowMs: 1000,
      });
      expect(trigger).toEqual({ action: 'back', indicator: null });

      // Continuous inertia tail arriving every 20ms for 1600ms must NEVER fire a second jump
      for (let t = 1020; t <= 2600; t += 20) {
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

      // After a genuine >= 220ms pause (and >= 400ms since trigger), a fresh swipe triggers cleanly
      expect(
        tracker.feed({
          deltaX: -180,
          deltaY: 0,
          canScrollLeft: false,
          canScrollRight: false,
          nowMs: 2820,
        }),
      ).toEqual({ action: 'back', indicator: null });
    });

    it('keeps motion locked if gap >= 220ms occurs before minCooldownMs (400ms) elapses', () => {
      const tracker = createTrackpadSwipeTracker({ gestureGapMs: 220, minCooldownMs: 400 });

      expect(
        tracker.feed({
          deltaX: -180,
          deltaY: 0,
          canScrollLeft: false,
          canScrollRight: false,
          nowMs: 1000,
        }),
      ).toEqual({ action: 'back', indicator: null });

      // 250ms pause (>= gestureGapMs), but only 250ms since trigger (< minCooldownMs 400ms)
      expect(
        tracker.feed({
          deltaX: -180,
          deltaY: 0,
          canScrollLeft: false,
          canScrollRight: false,
          nowMs: 1250,
        }),
      ).toEqual({ action: null, indicator: null });

      // Still locked 170ms later even though now 420ms past trigger, because gap from 1250 is < 220ms
      expect(
        tracker.feed({
          deltaX: -180,
          deltaY: 0,
          canScrollLeft: false,
          canScrollRight: false,
          nowMs: 1420,
        }),
      ).toEqual({ action: null, indicator: null });

      // After >= 220ms idle pause from 1420 (and >= 400ms from trigger), fresh swipe fires
      expect(
        tracker.feed({
          deltaX: -180,
          deltaY: 0,
          canScrollLeft: false,
          canScrollRight: false,
          nowMs: 1640,
        }),
      ).toEqual({ action: 'back', indicator: null });
    });

    it('absorbs leftover inertia tail on newly loaded page via lockCurrentMotion(now)', () => {
      const tracker = createTrackpadSwipeTracker();

      // Newly loaded page receives first wheel event at t=40ms and locks the current motion
      tracker.lockCurrentMotion(40);
      expect(
        tracker.feed({
          deltaX: -190,
          deltaY: 0,
          canScrollLeft: false,
          canScrollRight: false,
          nowMs: 40,
        }),
      ).toEqual({ action: null, indicator: null });

      // Residual inertia stream every 20ms for 1000ms is completely absorbed
      for (let t = 60; t <= 1040; t += 20) {
        expect(
          tracker.feed({
            deltaX: -150,
            deltaY: 0,
            canScrollLeft: false,
            canScrollRight: false,
            nowMs: t,
          }),
        ).toEqual({ action: null, indicator: null });
      }

      // After >= 220ms pause (at t=1260), a deliberate new swipe triggers
      expect(
        tracker.feed({
          deltaX: -170,
          deltaY: 0,
          canScrollLeft: false,
          canScrollRight: false,
          nowMs: 1260,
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
