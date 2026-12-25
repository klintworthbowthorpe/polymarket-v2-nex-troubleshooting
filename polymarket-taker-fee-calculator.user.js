// ==UserScript==
// @name         Polymarket Dynamic Taker Fee & Break-Even Calculator (Read-Only)
// @namespace    https://github.com/klintworthbowthorpe
// @version      0.1.0
// @description  Pure read-only floating calculator estimating Polymarket dynamic taker fees (Fee = C * feeRate * p * (1 - p)) and break-even exit prices. Zero wallet access, zero network requests.
// @author       klintworthbowthorpe
// @match        https://polymarket.com/*
// @grant        none
// @run-at       document-idle
// @license      MIT
// ==/UserScript==

(function () {
  'use strict';

  const PANEL_ID = 'pm-taker-fee-calc-panel';
  if (document.getElementById(PANEL_ID)) return;

  // Dynamic taker fee formula (USDC estimate):
  //   Fee = C * feeRate * p * (1 - p)
  // Peak occurs at p = 0.50 (p*(1-p) = 0.25). Makers pay 0.
  const calcFeePerShare = (p, rate) => rate * p * (1 - p);

  // Solve exit price q in [0, 1] where net proceeds after taker exit fee
  // equal entry cost per share: q - rate*q*(1-q) = targetCost.
  function solveRoundTripBE(targetCost, rate) {
    if (targetCost <= 0) return 0;
    if (targetCost >= 1) return null; // unreachable even at 100c
    let lo = targetCost;
    let hi = 1;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const net = mid - calcFeePerShare(mid, rate);
      if (net < targetCost) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  const root = document.createElement('div');
  root.id = PANEL_ID;
  Object.assign(root.style, {
    position: 'fixed',
    right: '16px',
    bottom: '16px',
    zIndex: '2147483647',
    width: '258px',
    fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif',
    fontSize: '12px',
    lineHeight: '1.4',
    color: '#e5e7eb',
    background: 'rgba(17, 24, 39, 0.94)',
    border: '1px solid rgba(75, 85, 99, 0.8)',
    borderRadius: '10px',
    boxShadow: '0 10px 24px rgba(0, 0, 0, 0.35)',
    overflow: 'hidden',
    backdropFilter: 'blur(6px)',
  });

  root.innerHTML = `
    <div id="pm-calc-hdr" style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;background:rgba(31,41,55,0.95);cursor:pointer;user-select:none;">
      <strong style="font-size:12px;color:#f9fafb;">Taker Fee Calc (Read-Only)</strong>
      <span id="pm-calc-toggle" style="color:#9ca3af;font-weight:bold;">−</span>
    </div>
    <div id="pm-calc-body" style="padding:10px;display:flex;flex-direction:column;gap:7px;">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
        <label style="display:flex;flex-direction:column;gap:2px;color:#9ca3af;">
          Price (¢, 1–99)
          <input id="pm-calc-price" type="number" min="0.1" max="99.9" step="0.1" value="50" style="padding:4px 6px;border-radius:6px;border:1px solid #374151;background:#111827;color:#f9fafb;width:100%;box-sizing:border-box;" />
        </label>
        <label style="display:flex;flex-direction:column;gap:2px;color:#9ca3af;">
          Shares (C)
          <input id="pm-calc-shares" type="number" min="0.01" step="1" value="100" style="padding:4px 6px;border-radius:6px;border:1px solid #374151;background:#111827;color:#f9fafb;width:100%;box-sizing:border-box;" />
        </label>
      </div>
      <label style="display:flex;flex-direction:column;gap:2px;color:#9ca3af;">
        feeRate coeff (check market fee tier)
        <input id="pm-calc-rate" type="number" min="0" max="1" step="0.0005" value="0.0695" style="padding:4px 6px;border-radius:6px;border:1px solid #374151;background:#111827;color:#f9fafb;width:100%;box-sizing:border-box;" />
      </label>
      <div id="pm-calc-out" style="padding:8px;border-radius:6px;background:#0f172a;border:1px solid #1f2937;font-variant-numeric:tabular-nums;"></div>
      <div style="font-size:10px;color:#9ca3af;">
        Formula: <code>C × feeRate × p × (1−p)</code> · Maker: $0.<br/>
        Estimate only; verify exact fee in order ticket.
        <a href="https://github.com/klintworthbowthorpe" target="_blank" rel="noopener noreferrer" style="color:#60a5fa;text-decoration:none;">V2/NEX notes</a>
      </div>
    </div>
  `;

  document.body.appendChild(root);

  const hdr = root.querySelector('#pm-calc-hdr');
  const toggle = root.querySelector('#pm-calc-toggle');
  const body = root.querySelector('#pm-calc-body');
  const priceEl = root.querySelector('#pm-calc-price');
  const sharesEl = root.querySelector('#pm-calc-shares');
  const rateEl = root.querySelector('#pm-calc-rate');
  const outEl = root.querySelector('#pm-calc-out');

  let collapsed = false;
  hdr.addEventListener('click', () => {
    collapsed = !collapsed;
    body.style.display = collapsed ? 'none' : 'flex';
    toggle.textContent = collapsed ? '+' : '−';
  });

  function render() {
    const cents = Math.min(99.9, Math.max(0.1, parseFloat(priceEl.value) || 0));
    const p = cents / 100;
    const c = Math.max(0, parseFloat(sharesEl.value) || 0);
    const rate = Math.max(0, parseFloat(rateEl.value) || 0);

    const notional = c * p;
    const feeShare = calcFeePerShare(p, rate);
    const totalFee = c * feeShare;
    const totalCost = notional + totalFee;
    const feePctOfStake = notional > 0 ? (totalFee / notional) * 100 : 0;

    const holdBE = p + feeShare; // recover entry cost at $1 settlement
    const rtBE = solveRoundTripBE(holdBE, rate); // exit early as taker

    const fmtCents = (v) => (v === null || v > 1 ? '>100¢' : `${(v * 100).toFixed(2)}¢`);

    outEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;"><span>Notional (stake):</span><span>$${notional.toFixed(2)}</span></div>
      <div style="display:flex;justify-content:space-between;color:#fbbf24;"><span>Est. taker fee:</span><span>$${totalFee.toFixed(3)} (${feePctOfStake.toFixed(2)}%)</span></div>
      <div style="display:flex;justify-content:space-between;"><span>Total cost:</span><span>$${totalCost.toFixed(2)}</span></div>
      <hr style="border:none;border-top:1px solid #1f2937;margin:5px 0;" />
      <div style="display:flex;justify-content:space-between;"><span>Hold-to-resolve BE:</span><span style="color:#34d399;">${fmtCents(holdBE)}</span></div>
      <div style="display:flex;justify-content:space-between;"><span>Taker in+out BE:</span><span style="color:#60a5fa;">${fmtCents(rtBE)}</span></div>
    `;
  }

  [priceEl, sharesEl, rateEl].forEach((el) => el.addEventListener('input', render));
  render();
})();
