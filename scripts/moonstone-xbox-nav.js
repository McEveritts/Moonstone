/**
 * Moonstone Xbox / TV / Keyboard Navigation Companion for Jellyfin 12.2+
 *
 * Based on Obsidian's obsidian-xbox-nav.js (the logic is theme-agnostic). Both
 * scripts share one load guard, so installing Moonstone's copy next to an
 * existing Obsidian copy never attaches the handlers twice: whichever loads
 * first runs.
 *
 * Fixes three upstream Jellyfin 12.2 controller & keyboard regressions:
 *  1. Focus moves into an MUI popover opened with a keyboard or remote (the
 *     filter, sort and view popovers, and any other MUI popover), and
 *     <li class="MuiMenuItem-root"> items become focusable (plus legacy
 *     .dialog.filterDialog.opened in layout-tv).
 *  2. GamepadB (keyCode 196) / TV Back closes the top MUI popover or modal
 *     instead of bubbling to Jellyfin's inputManager("back") -> appRouter.back().
 *     Escape is left to MUI and to the controls inside the overlay (an open
 *     select or autocomplete closes first); it is only kept from reaching
 *     Jellyfin's back handler while an overlay is open. A classic Jellyfin
 *     dialog opened over the overlay handles Back and Escape itself.
 *  3. ArrowUp / ArrowDown roving focus inside #filter-popover, #sort-popover and
 *     #selectview-popover when not handled by Jellyfin's focusManager (e.g.
 *     layout-desktop).
 */
(function () {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  // Shared guard with obsidian-xbox-nav.js: whichever loads first wins.
  if (window.__moonstoneXboxNavLoaded || window.__obsidianXboxNavLoaded) return;
  window.__moonstoneXboxNavLoaded = true;
  window.__obsidianXboxNavLoaded = true;

  // MUI keeps some overlays mounted while they are closed (Jellyfin's header
  // menus and the drawer): it hides them with .MuiModal-hidden, and adds
  // aria-hidden only once one has been open.
  var POPOVER_SELECTOR = '#filter-popover, #selectview-popover, #sort-popover, .MuiPopover-root:not([aria-hidden="true"]):not(.MuiModal-hidden)';
  var CLOSED_OVERLAY_SELECTOR = '.MuiPopover-root[aria-hidden="true"], .MuiPopover-root.MuiModal-hidden, ' +
    '.MuiModal-root[aria-hidden="true"], .MuiModal-root.MuiModal-hidden';
  var CONTROL_SELECTOR = [
    '.MuiAccordionSummary-root',
    'input:not(:disabled):not([type="hidden"])',
    'button:not(:disabled)',
    'select:not(:disabled)',
    'a[href]',
    '[tabindex="0"]:not([aria-disabled="true"])',
    '.MuiMenuItem-root:not(.Mui-disabled)',
    '.focusable'
  ].join(',');

  var lastKeyboardTime = 0;
  var lastPointerTime = 0;
  var lastNonModalFocusedElement = null;
  var modalTriggers = new WeakMap();
  var autoEnteredPopovers = new WeakSet();
  var autoEnteredLegacyDialogs = new WeakSet();
  var pendingFocusRaf = 0;
  var pendingObserverRaf = 0;
  var OVERLAY_SELECTOR = '.MuiPopover-root, .MuiModal-root, .dialog';
  var CLOSE_WAIT_FRAMES = 90;

  function isTvLayout() {
    return Boolean(
      (document.documentElement && document.documentElement.classList.contains('layout-tv')) ||
      (document.body && document.body.classList.contains('layout-tv'))
    );
  }

  function shouldAutoEnter() {
    if (isTvLayout()) return true;
    return lastKeyboardTime >= lastPointerTime || (Date.now() - lastPointerTime) > 800;
  }

  function isClosedOverlay(el) {
    return el.getAttribute('aria-hidden') === 'true' || el.classList.contains('MuiModal-hidden');
  }

  function isElementVisible(el) {
    if (!el || el.nodeType !== 1 || !el.isConnected) return false;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true' || el.classList.contains('Mui-disabled')) {
      return false;
    }
    if (el.closest('[aria-hidden="true"], .MuiCollapse-hidden, .hide')) {
      return false;
    }
    var collapse = el.closest('.MuiCollapse-root');
    if (collapse && collapse.getBoundingClientRect().height <= 0) {
      return false;
    }
    var style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (el.offsetParent === null && style.position !== 'fixed') return false;
    var rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    var rects = el.getClientRects();
    return Boolean(rects && rects.length > 0);
  }

  function getPopoverPaper(popover) {
    if (!popover) return null;
    return popover.querySelector('.MuiPopover-paper') || popover;
  }

  function upgradePopoverMenuItems(root) {
    if (!root || !root.querySelectorAll) return;
    var items = root.querySelectorAll('li.MuiMenuItem-root');
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (item.getAttribute('aria-disabled') === 'true' || item.classList.contains('Mui-disabled')) {
        continue;
      }
      if (!item.classList.contains('focusable')) {
        item.classList.add('focusable');
      }
      if (item.getAttribute('tabindex') !== '0') {
        item.setAttribute('tabindex', '0');
      }
    }
  }

  function getInteractiveControls(container) {
    if (!container) return [];
    var raw = container.querySelectorAll(CONTROL_SELECTOR);
    var result = [];
    var seen = new Set();
    for (var i = 0; i < raw.length; i++) {
      var el = raw[i];
      if (seen.has(el) || el === container) continue;
      if (el.classList.contains('MuiPopover-paper') || el.classList.contains('MuiBackdrop-root')) continue;
      if (el.getAttribute('tabindex') === '-1' && !el.classList.contains('MuiMenuItem-root')) continue;
      if (!isElementVisible(el)) continue;
      seen.add(el);
      result.push(el);
    }
    return result;
  }

  function safeFocus(el) {
    if (!el || typeof el.focus !== 'function') return;
    try {
      el.focus({ preventScroll: false });
    } catch (_e) {
      el.focus();
    }
  }

  function focusFirstControlInPopover(popover) {
    if (!popover || !popover.isConnected) return;
    if (isClosedOverlay(popover)) return;
    var paper = getPopoverPaper(popover);
    if (!paper) return;

    upgradePopoverMenuItems(popover);
    var controls = getInteractiveControls(paper);
    if (!controls.length) return;

    var active = document.activeElement;
    var alreadyOnControl =
      active &&
      active !== paper &&
      active !== document.body &&
      active !== document.documentElement &&
      paper.contains(active) &&
      active.offsetParent !== null;

    if (alreadyOnControl) return;
    safeFocus(controls[0]);
  }

  function schedulePopoverAutoEntry(popover) {
    if (!popover || !shouldAutoEnter()) return;
    if (pendingFocusRaf) {
      window.cancelAnimationFrame(pendingFocusRaf);
    }
    pendingFocusRaf = window.requestAnimationFrame(function () {
      pendingFocusRaf = 0;
      if (!shouldAutoEnter()) return;
      focusFirstControlInPopover(popover);
    });
  }

  function focusFirstControlInLegacyFilterDialog(dialog) {
    if (!dialog || !dialog.isConnected || !dialog.classList.contains('opened')) return;
    if (!isTvLayout()) return;
    var active = document.activeElement;
    var activeHiddenOrBody =
      !active ||
      active === document.body ||
      active === document.documentElement ||
      active.offsetParent === null;
    if (!activeHiddenOrBody && dialog.contains(active)) return;

    var scope = dialog.querySelector('.filterDialogContent') || dialog;
    var candidates = scope.querySelectorAll(
      '.emby-collapsible-button, button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), .focusable'
    );
    for (var i = 0; i < candidates.length; i++) {
      if (isElementVisible(candidates[i])) {
        safeFocus(candidates[i]);
        break;
      }
    }
  }

  function isOverlayVisible(el) {
    if (!el || el.nodeType !== 1 || !el.isConnected) return false;
    if (isClosedOverlay(el)) return false;
    var style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (parseFloat(style.opacity) === 0) return false;

    var paper = el.querySelector('.MuiPopover-paper, .MuiDialog-paper, .MuiMenu-paper');
    if (paper) {
      var pStyle = window.getComputedStyle(paper);
      if (pStyle.display === 'none' || pStyle.visibility === 'hidden') return false;
      var pRect = paper.getBoundingClientRect();
      return pRect.width > 0 && pRect.height > 0;
    }

    var rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getOpenOverlays() {
    var nodes = document.querySelectorAll('.MuiPopover-root:not([aria-hidden="true"]):not(.MuiModal-hidden), .MuiModal-root:not([aria-hidden="true"]):not(.MuiModal-hidden)');
    var open = [];
    for (var i = 0; i < nodes.length; i++) {
      if (isOverlayVisible(nodes[i])) {
        open.push(nodes[i]);
      }
    }
    if (open.length > 1) {
      open.sort(function (a, b) {
        var za = parseInt(window.getComputedStyle(a).zIndex, 10) || 0;
        var zb = parseInt(window.getComputedStyle(b).zIndex, 10) || 0;
        return za - zb;
      });
    }
    return open;
  }

  // The z-index of the element's top-level container under <body>: Jellyfin's
  // .dialogContainer for a classic dialog, the portal root for an MUI overlay.
  function layerOf(el) {
    var node = el;
    while (node.parentElement && node.parentElement !== document.body) {
      node = node.parentElement;
    }
    return parseInt(window.getComputedStyle(node).zIndex, 10) || 0;
  }

  // A classic Jellyfin dialog (an action sheet, a confirmation) opened over
  // the top MUI overlay. Back and Escape are then its to handle, through
  // Jellyfin's dialog helper, so the overlay under it stays open.
  function hasClassicDialogAbove(topModal) {
    var dialogs = document.querySelectorAll('.dialog.opened');
    var topLayer = layerOf(topModal);
    for (var i = 0; i < dialogs.length; i++) {
      var dlg = dialogs[i];
      if (topModal.contains(dlg) || dlg.closest('.MuiPopover-root, .MuiModal-root') || !isOverlayVisible(dlg)) continue;
      var layer = layerOf(dlg);
      if (layer > topLayer) return true;
      if (layer === topLayer && (topModal.compareDocumentPosition(dlg) & Node.DOCUMENT_POSITION_FOLLOWING)) return true;
    }
    return false;
  }

  function recordTriggerForOverlay(overlay) {
    if (!overlay || modalTriggers.has(overlay)) return;
    var candidate =
      lastNonModalFocusedElement &&
      lastNonModalFocusedElement.isConnected &&
      !overlay.contains(lastNonModalFocusedElement)
        ? lastNonModalFocusedElement
        : null;
    if (!candidate) {
      var active = document.activeElement;
      if (
        active &&
        active.nodeType === 1 &&
        active !== document.body &&
        active !== document.documentElement &&
        !overlay.contains(active) &&
        !active.closest('.MuiPopover-root, .MuiModal-root')
      ) {
        candidate = active;
      }
    }
    if (candidate) {
      modalTriggers.set(overlay, candidate);
    }
  }

  function restoreFocusToTrigger(triggerEl, closedModal) {
    if (!triggerEl || !triggerEl.isConnected) return;
    if (closedModal && closedModal.isConnected && isOverlayVisible(closedModal)) return;
    var active = document.activeElement;
    var needsRestore =
      !active ||
      active === document.body ||
      active === document.documentElement ||
      (closedModal && closedModal.contains(active));
    if (needsRestore && isElementVisible(triggerEl)) {
      safeFocus(triggerEl);
    }
  }

  // MUI plays an exit transition before it removes or hides a closed overlay,
  // so wait for that (up to about 1.5s) before giving focus back.
  function restoreFocusWhenClosed(triggerEl, closedModal) {
    var frames = 0;
    function check() {
      frames += 1;
      if (closedModal.isConnected && isOverlayVisible(closedModal)) {
        if (frames < CLOSE_WAIT_FRAMES) window.requestAnimationFrame(check);
        return;
      }
      restoreFocusToTrigger(triggerEl, closedModal);
    }
    window.requestAnimationFrame(check);
  }

  function closeTopModal(topModal) {
    var triggerEl = modalTriggers.get(topModal) || null;
    var target =
      topModal.querySelector('.MuiPopover-paper, .MuiDialog-container, .MuiDialog-paper, .MuiMenu-paper') ||
      topModal.firstElementChild ||
      topModal;

    var escEvent = new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      keyCode: 27,
      which: 27,
      bubbles: true,
      cancelable: true
    });
    escEvent.__moonstoneSyntheticEscape = true;
    target.dispatchEvent(escEvent);

    // MUI closes on Escape and stops the event before it reaches the document.
    // Only if it got there did nothing handle it, so only then use the backdrop.
    if (escEvent.__moonstoneReachedDocument && topModal.isConnected && isOverlayVisible(topModal)) {
      var backdrop = topModal.querySelector('.MuiBackdrop-root');
      if (backdrop) {
        backdrop.click();
      }
    }
    restoreFocusWhenClosed(triggerEl, topModal);
  }

  function isBackKey(e) {
    return (
      e.key === 'GamepadB' ||
      e.keyCode === 196 ||
      e.key === 'Back' ||
      e.key === 'GoBack' ||
      e.key === 'BrowserBack' ||
      e.keyCode === 461 ||
      e.keyCode === 10009
    );
  }

  function isEscapeKey(e) {
    return e.key === 'Escape' || e.keyCode === 27;
  }

  function isActivateKey(e) {
    return (
      e.key === 'Enter' ||
      e.keyCode === 13 ||
      e.key === ' ' ||
      e.code === 'Space' ||
      e.keyCode === 32 ||
      e.key === 'GamepadA' ||
      e.keyCode === 195
    );
  }

  function processOpenOverlays() {
    if (!document.body) return;

    // A closed overlay forgets its trigger and its auto-entry, so the next
    // time it opens, from whichever control, it is entered and gives focus
    // back to that control.
    var closed = document.querySelectorAll(CLOSED_OVERLAY_SELECTOR);
    for (var h = 0; h < closed.length; h++) {
      autoEnteredPopovers.delete(closed[h]);
      modalTriggers.delete(closed[h]);
    }

    var popovers = document.querySelectorAll(POPOVER_SELECTOR);
    for (var i = 0; i < popovers.length; i++) {
      var popover = popovers[i];
      if (!isOverlayVisible(popover)) continue;
      recordTriggerForOverlay(popover);
      upgradePopoverMenuItems(popover);

      if (
        !autoEnteredPopovers.has(popover) &&
        (popover.id === 'filter-popover' || popover.id === 'selectview-popover' || popover.id === 'sort-popover' || popover.classList.contains('MuiPopover-root'))
      ) {
        autoEnteredPopovers.add(popover);
        schedulePopoverAutoEntry(popover);
      }
    }

    var modals = document.querySelectorAll('.MuiModal-root:not([aria-hidden="true"]):not(.MuiModal-hidden)');
    for (var m = 0; m < modals.length; m++) {
      if (isOverlayVisible(modals[m])) recordTriggerForOverlay(modals[m]);
    }

    var legacyDialogs = document.querySelectorAll('.dialog.filterDialog.opened');
    for (var d = 0; d < legacyDialogs.length; d++) {
      var dialog = legacyDialogs[d];
      if (!autoEnteredLegacyDialogs.has(dialog)) {
        autoEnteredLegacyDialogs.add(dialog);
        (function (dlg) {
          window.requestAnimationFrame(function () {
            focusFirstControlInLegacyFilterDialog(dlg);
          });
        })(dialog);
      }
    }
  }

  // Track input modality & non-modal trigger element
  document.addEventListener('pointerdown', function (e) {
    lastPointerTime = Date.now();
    if (pendingFocusRaf && !isTvLayout()) {
      window.cancelAnimationFrame(pendingFocusRaf);
      pendingFocusRaf = 0;
    }
    var target = e.target && e.target.nodeType === 1 ? e.target : null;
    if (target && !target.closest('.MuiPopover-root, .MuiModal-root')) {
      var focusableTarget = target.closest('button, a, input, select, .focusable, [tabindex]') || target;
      lastNonModalFocusedElement = focusableTarget;
    }
  }, true);

  document.addEventListener('focusin', function (e) {
    var target = e.target && e.target.nodeType === 1 ? e.target : null;
    if (!target) return;

    if (!target.closest('.MuiPopover-root, .MuiModal-root') && target !== document.body && target !== document.documentElement) {
      lastNonModalFocusedElement = target;
      return;
    }

    var popover = target.closest(POPOVER_SELECTOR);
    if (!popover || isClosedOverlay(popover)) return;

    recordTriggerForOverlay(popover);
    upgradePopoverMenuItems(popover);

    if (target.classList.contains('MuiPopover-paper')) {
      schedulePopoverAutoEntry(popover);
    }
  }, true);

  // Capture-phase window keydown: track keyboard usage & intercept GamepadB / Back on open MUI overlays.
  // Escape is intercepted only when focus is outside the top overlay, where MUI can't see it.
  window.addEventListener('keydown', function (e) {
    if (e.isTrusted === false && e.__moonstoneSyntheticEscape) {
      return;
    }

    lastKeyboardTime = Date.now();

    var active = document.activeElement;
    if (
      active &&
      active.nodeType === 1 &&
      active !== document.body &&
      active !== document.documentElement &&
      !active.closest('.MuiPopover-root, .MuiModal-root')
    ) {
      lastNonModalFocusedElement = active;
    }

    var back = isBackKey(e);
    if (!back && !isEscapeKey(e)) return;

    var openOverlays = getOpenOverlays();
    if (!openOverlays.length) return;
    var topModal = openOverlays[openOverlays.length - 1];
    if (hasClassicDialogAbove(topModal)) return;

    if (!back) {
      var keyTarget = e.target && e.target.nodeType === 1 ? e.target : null;
      if (keyTarget && topModal.contains(keyTarget)) return;
    }

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    closeTopModal(topModal);
  }, true);

  // Bubble-phase document keydown, before Jellyfin's window listener:
  // - our synthetic Escape stops here, and is marked as unhandled by MUI;
  // - a real Escape that nothing in an open overlay handled (a dialog that
  //   ignores Escape) is marked handled, so Jellyfin doesn't treat it as Back.
  document.addEventListener('keydown', function (e) {
    if (e.isTrusted === false && e.__moonstoneSyntheticEscape) {
      e.__moonstoneReachedDocument = true;
      e.stopPropagation();
      return;
    }
    if (e.defaultPrevented || !isEscapeKey(e)) return;
    var open = getOpenOverlays();
    if (open.length && !hasClassicDialogAbove(open[open.length - 1])) {
      e.preventDefault();
    }
  }, false);

  // Bubble-phase document keydown: activate <li class="MuiMenuItem-root focusable">
  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (!isActivateKey(e)) return;

    var active = document.activeElement;
    if (!active || active.nodeType !== 1) return;
    if (active.tagName !== 'LI' || !active.classList.contains('MuiMenuItem-root') || !active.classList.contains('focusable')) {
      return;
    }
    if (active.classList.contains('Mui-disabled') || active.getAttribute('aria-disabled') === 'true') {
      return;
    }

    var targetEl = e.target && e.target.nodeType === 1 ? e.target : null;
    if (targetEl && targetEl !== active) {
      var nestedInteractive = targetEl.closest('button, a, input, select, textarea, [role="button"]');
      if (nestedInteractive && nestedInteractive !== active && active.contains(nestedInteractive)) {
        return;
      }
    }

    e.preventDefault();
    e.stopPropagation();
    active.click();
  }, false);

  // Bubble-phase window keydown: ArrowUp / ArrowDown roving focus in #filter-popover, #sort-popover & #selectview-popover
  window.addEventListener('keydown', function (e) {
    if (e.defaultPrevented) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;

    var isDown = e.key === 'ArrowDown' || e.keyCode === 40;
    var isUp = e.key === 'ArrowUp' || e.keyCode === 38;
    if (!isDown && !isUp) return;

    var active = document.activeElement;
    var targetEl = e.target && e.target.nodeType === 1 ? e.target : null;
    var contextEl = active && active !== document.body && active !== document.documentElement ? active : targetEl;
    if (!contextEl || !contextEl.closest) return;

    var popover = contextEl.closest('#filter-popover, #sort-popover, #selectview-popover');
    if (!popover || isClosedOverlay(popover)) return;
    if (active && (active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) return;

    var paper = getPopoverPaper(popover);
    if (!paper) return;

    upgradePopoverMenuItems(popover);
    var controls = getInteractiveControls(paper);
    if (!controls.length) return;

    var idx = controls.indexOf(active);
    var nextIdx;
    if (idx === -1) {
      nextIdx = isDown ? 0 : controls.length - 1;
    } else {
      nextIdx = isDown ? (idx + 1) % controls.length : (idx - 1 + controls.length) % controls.length;
    }

    var nextEl = controls[nextIdx];
    if (nextEl) {
      e.preventDefault();
      safeFocus(nextEl);
      if (typeof nextEl.scrollIntoView === 'function') {
        nextEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, false);

  // Only mutations that add, show or hide an overlay (or touch one) matter,
  // and they are handled at most once per frame.
  function touchesOverlay(records) {
    for (var i = 0; i < records.length; i++) {
      var record = records[i];
      if (record.type === 'attributes') {
        if (record.target.nodeType === 1 && record.target.closest(OVERLAY_SELECTOR)) return true;
        continue;
      }
      var added = record.addedNodes;
      for (var j = 0; j < added.length; j++) {
        var node = added[j];
        if (node.nodeType !== 1) continue;
        if (node.matches(OVERLAY_SELECTOR) || node.closest(OVERLAY_SELECTOR) || node.querySelector(OVERLAY_SELECTOR)) {
          return true;
        }
      }
    }
    return false;
  }

  function startObserver() {
    if (!document.body) return;
    processOpenOverlays();
    var observer = new MutationObserver(function (records) {
      if (pendingObserverRaf || !touchesOverlay(records)) return;
      pendingObserverRaf = window.requestAnimationFrame(function () {
        pendingObserverRaf = 0;
        processOpenOverlays();
      });
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-hidden', 'class']
    });
  }

  if (document.body) {
    startObserver();
  } else {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  }
})();
