// Only the challenge serves these pages. Browser evidence comes from the rendered responses.
const shell = `<!doctype html><html lang="en"><meta charset="utf-8">
<title>Range</title><style>
  body{margin:0;color:#102c2a;background:#ffefd2;font:20px system-ui}
  main{padding:30px 38px} header{display:flex;justify-content:space-between;align-items:center}
  b{font:italic bold 30px/1.2 Georgia,serif;letter-spacing:-1px}
  small{font-size:15px;font-weight:600}
  h1{font:normal 64px/1 Georgia,serif;letter-spacing:-3px;margin:30px 0 10px}
  p{margin:10px 0}
  section{display:flex;gap:16px;margin-top:32px}
  section p{flex:1;background:#fffaf0;padding:20px;font-weight:600;border-radius:8px}
  section p:last-child{background:#133e3c;color:#fffaf0}
  strong{font-size:38px;line-height:1.4;letter-spacing:-1.8px}
  svg{position:absolute;bottom:0;z-index:-1}
</style>
<svg width="640" height="360" viewBox="0 0 640 360" aria-hidden="true">
  <circle cx="515" cy="142" r="71" fill="#ff7447"/>
  <path fill="#e49a5e" d="M0 300l88-36 35 10 116-46 52 24 63-30 34 5 89-52 28 7 50-26 85-40v244H0"/>
  <path fill="#c45a39" d="M0 270l54-20 35 8 49-15 111 43 87-50 60 6 72-40 21 7 151-57v208H0"/>
  <path fill="#33625b" d="M0 217l72 26 44 7 100 31 36-2 29 18 65-5 114-43 55-2 125-59v172H0"/>
  <path fill="#102c2a" d="M0 250l55 14 85 31 81 10 88 37 90-42 78-9 93-49 70-17v135H0"/>
  <path fill="#fadb94" d="M0 301q158-9 267 29t94 30h-78q22-7-30-24Q154 297 0 307"/>
</svg><main><header><b>Range</b><small>Team workspaces</small></header>`;

const home = `${shell}<h1>Welcome home.</h1><p>Your team's field guide.</p></main></html>`;
const plans = `${shell}<h1>Pricing</h1><section>
  <p>Starter <strong>$9</strong>/month</p>
  <p>Team <strong>$29</strong>/month</p>
</section></main></html>`;

module.exports = { home, plans };
