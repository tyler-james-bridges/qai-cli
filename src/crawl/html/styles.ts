export const styles = `
:root {
  --ink: #1c1e20; --muted: #616569; --rule: #d9dad7; --sheet: #fafaf8;
  --teal: #00b8a6; --teal-ink: #102421; --teal-text: #006d63;
  --teal-line: #00887b; --teal-light: #49e1cf; --teal-tint: #e4f9f5;
  --mono: 'SFMono-Regular', Menlo, Consolas, monospace;
  font: 15px/1.5 -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  color: var(--ink); background: var(--sheet); font-variant-numeric: tabular-nums;
}
* { box-sizing: border-box }
[hidden], html:not(.ready) .interactive, .ready h2 { display: none !important }
body { max-width: 1192px; margin: auto; padding: 0 clamp(20px,5vw,72px) 48px }
body, button, a { overflow-wrap: anywhere }
button, a { color: inherit; font: inherit; background: none; text-decoration: none }
button { padding: 0; border: 0; cursor: pointer }
button:disabled { opacity: .4; cursor: default }
:focus-visible { outline: 3px solid var(--teal-line); outline-offset: 4px }
a:hover { text-decoration: underline; text-underline-offset: .18em }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%) }
.icon { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.6;
  stroke-linecap: round; stroke-linejoin: round; flex: none; vertical-align: middle }
.error { --tone: #5456c9; --bright: #afb4ff; --tint: #f0f1ff }
.warn { --tone: #905309; --bright: #ffc366; --tint: #fff8e7 }
.pass { --tone: var(--teal-text); --bright: var(--teal-light); --tint: var(--teal-tint) }
.info { --tone: #484d53 }
header, .brand, .meta, .verdict, .bar, .filters, summary, .severity, .labels, .result,
.source, .source button, .pager, .evidence, .copy { display: flex; align-items: center }
header, .bar, .evidence { justify-content: space-between; gap: 16px }
header { min-height: 76px; border-bottom: 1px solid var(--rule) }
.brand { font-weight: 550; letter-spacing: -.025em; flex: none }
.brand b { font-size: 26px; line-height: .9; font-weight: 820; letter-spacing: -.055em;
  padding-right: 17px; margin-right: 16px; border-right: 1px solid #c9cac7 }
.meta { font: 12px/1.6 var(--mono); color: var(--muted); gap: 22px }
.meta span { color: var(--ink) }
.verdict { margin: 44px 0 12px; gap: 8px; color: var(--tone); font-size: 14px }
.verdict strong { flex-shrink: 0 }
.signal { display: inline-grid; place-items: center; width: 19px; height: 19px;
  color: white; border-radius: 50%; background: var(--tone); flex: none }
.signal .icon { width: 15px; stroke-width: 2.4 }
.verdict span { margin-left: 6px; color: var(--muted); border-left: 1px solid #c9cac7;
  padding-left: 14px; font-size: 13px }
h1 { font-size: clamp(32px,4vw,48px); line-height: 1.1; letter-spacing: -.032em;
  margin: 0 0 25px; font-weight: 610; text-wrap: balance }
.notice { padding: 10px 14px; background: #fff5db; color: #723e00; font-size: 14px }
.gaps { margin: 18px 0; padding: 16px 20px; border-radius: 10px; line-height: 1.5 }
.gaps ul { margin: 10px 0; padding: 0; max-height: 12rem; overflow: auto }
.gaps li { display: flex; gap: 12px; justify-content: space-between; padding: 6px 0; border-top: 1px solid #e9d5a7 }
.gaps code { overflow-wrap: anywhere }
.gaps li span { flex: none }
.coverage-ok { font-size: 14px; margin: 12px 0; color: var(--muted) }
.bar { min-height: 48px; border-bottom: 1px solid var(--rule); margin-bottom: 22px }
.bar > span { font-size: 13px; color: var(--muted) }
.bar > span b { font-weight: 500; color: var(--ink) }
.bar > span b:first-child { margin-left: 8px }
.filters { gap: 30px }
.filters button { color: var(--muted); font-weight: 550; padding: 13px 0;
  border-bottom: 2px solid transparent; margin-bottom: -1px }
.filters button:hover, .filters [aria-pressed=true] { color: var(--ink); border-color: var(--teal-line) }
.filters b { background: #eaeae7; padding: 2px 7px; margin-left: 4px;
  border-radius: 5px; font: 12px/1.4 var(--mono) }
.filters [aria-pressed=true] b { background: var(--teal-text); color: white }
details, .empty { background: white; border: 1px solid var(--rule); border-radius: 14px;
  margin: 12px 0; box-shadow: 0 2px 4px #21222105, 0 6px 16px #21222103 }
.empty { padding: 36px; text-align: center; color: var(--muted) }
summary { cursor: pointer; list-style: none; gap: 18px; padding: 19px 26px; border-radius: inherit }
summary::-webkit-details-marker { display: none }
summary:hover { background: #00000003 }
summary > .icon { color: var(--muted); transition: transform .15s }
details[open] summary > .icon { transform: rotate(180deg) }
.severity { gap: 7px; font-size: 13px; font-weight: 600; color: var(--tone); flex: none }
.severity .signal { width: 16px; height: 16px }
.severity .icon { width: 13px; height: 13px }
.subject { font: 600 15px/1.45 var(--mono); letter-spacing: -.035em }
.check { margin-left: auto; color: var(--muted); font-size: 13px; white-space: nowrap }
.map { background-color: #f8f9f7; background-image: radial-gradient(#dedfdb .78px,transparent .9px);
  background-size: 14px 14px; border-block: 1px solid #e4e5e1; padding: 25px 5% 32px }
.labels, .diagram { display: grid; grid-template-columns: 60% 40%; align-items: center }
.labels, h3 { font: 600 11px/1.4 var(--mono); color: var(--muted); text-transform: uppercase;
  letter-spacing: .09em; margin: 0 0 12px }
.labels b { color: var(--ink); margin-left: 4px }
.batch { position: relative; display: grid; grid-template-columns: 65% 35% }
.source { height: 48px; margin: 8px 0; position: relative; border: 1px solid #d1d4d3;
  border-radius: 8px; background: white; box-shadow: 0 2px 4px #23252b08 }
.sources { display: grid; grid-template-columns: minmax(0,1fr); grid-auto-rows: 64px }
.source button { flex: 1; font: 14px/1.5 var(--mono); min-width: 0; gap: 12px; padding: 0 14px;
  height: 100%; border-radius: 8px; letter-spacing: -.02em }
.source button span, .source small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.source small { margin-left: auto; color: var(--muted); max-width: 46%; flex-shrink: 0;
  font: 13px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif }
.source .icon { color: var(--muted) }
.source a { width: 42px; height: 100%; display: grid; place-items: center; flex: none }
.source a:hover .icon { color: var(--ink); transform: translate(1px,-1px) }
.source:hover { border-color: #7a807e }
.source:has([aria-pressed=true]) { border-color: var(--tone); background: var(--tint);
  box-shadow: 0 0 0 1px var(--tone) }
.source [aria-pressed=true], .source [aria-pressed=true] .icon { color: var(--tone); font-weight: 600 }
.branches { position: absolute; right: 0; top: 0; width: 35%; height: 100%;
  fill: none; stroke: #acb2b4; stroke-width: 1.5 }
.branches .active { stroke: var(--tone); stroke-width: 2.4 }
.pass .branches .active { stroke: var(--teal-line) }
.node { position: relative; padding: 24px; background: #212426; color: white; border-radius: 10px;
  container-type: inline-size;
  box-shadow: 0 5px 12px #181e2512, 0 2px 3px #181e2512 }
.node::before { content: ''; position: absolute; left: -5px; width: 10px; height: 10px;
  top: calc(50% - 5px); background: var(--bright); border-radius: 50%; box-shadow: 0 0 0 2px #212426 }
.node strong { font: 550 clamp(17px,2vw,22px)/1.35 var(--mono); letter-spacing: -.05em }
.node a .icon { margin: 0 0 3px 8px; color: #ced0d1 }
.result { color: var(--bright); font: 600 13px/1.5 var(--mono); gap: 8px; margin-bottom: 8px }
.result .signal { color: var(--ink); background: var(--bright); width: 17px; height: 17px }
.result .icon { width: 14px; height: 14px }
.source-stack { display: none; position: absolute; right: 16px; top: 50%; transform: translateY(-50%);
  width: clamp(32px, 26cqi, 52px); fill: #292d30; stroke: #697174; stroke-linejoin: round;
  stroke-linecap: round; pointer-events: none }
.source-stack path { vector-effect: non-scaling-stroke; stroke-width: 1 }
.source-stack .ruling { fill: none; stroke: #717a7c }
.source-stack .omitted { display: none }
.source-stack .picked { stroke: var(--bright); fill: color-mix(in srgb, var(--bright) 12%, #212426) }
.source-stack .picked .ruling { stroke: var(--bright) }
@container (min-width: 116px) {
  .source-stack { display: block }
  .node:has(.source-stack) > :is(.result, strong) { padding-right: clamp(40px, 30cqi, 60px) }
  .node:has(.source-stack) strong { display: block }
}
@container (max-width: 165px) { .source-stack { right: 9px } }
.pager { gap: 12px; margin-top: 10px; color: var(--muted); font: 12px var(--mono) }
.pager button { color: var(--ink); width: 32px; height: 32px; background: white;
  border-radius: 6px; border: 1px solid var(--rule); font-size: 17px }
.evidence { padding: 22px 26px }
summary + .evidence { border-top: 1px solid var(--rule) }
h3 { margin-bottom: 7px }
.steps { white-space: pre-wrap; font-size: 14px; line-height: 1.65; color: #555b60 }
.steps span { font: 13px/1.7 var(--mono); letter-spacing: -.018em; color: var(--ink) }
.steps a .icon { margin-left: 4px }
.coverage { list-style: none; padding: 0; margin: 0; border-top: 1px solid var(--rule) }
.coverage li { display: flex; gap: 20px; align-items: center; font: 13px/1.5 var(--mono);
  border-bottom: 1px solid #eee; padding: 12px 26px }
.coverage b { color: var(--muted); white-space: nowrap }
.coverage a .icon { margin-left: 5px }
.copy { background: var(--teal); color: var(--teal-ink); padding: 11px 16px; border-radius: 8px;
  gap: 9px; font-size: 14px; font-weight: 600; flex: none }
.copy:hover { background: var(--teal-text); color: white }
.copy:active { transform: translateY(1px) }
@media (max-width: 760px) {
  header, .bar { flex-direction: column; align-items: stretch; gap: 10px }
  header { padding: 20px 0 16px }
  .meta { justify-content: space-between; flex-wrap: wrap; gap: 4px 12px; font-size: 11px }
  .verdict { margin-top: 28px }
  h1 { margin-bottom: 14px }
  .bar { flex-direction: column-reverse; align-items: flex-start; margin-bottom: 16px; gap: 5px }
  .bar > strong { padding: 10px 0 }
  .filters { justify-content: space-between; width: 100%; gap: 5px }
  .filters button { font-size: 14px }
  summary { gap: 12px; padding: 16px }
  .check { display: none }
  summary > .icon { margin-left: auto }
  .subject { font-size: 13px }
  .map, .evidence { padding: 18px 16px }
  .batch, .diagram { display: block }
  .sources { grid-auto-rows: 54px }
  .source { margin: 5px 0; height: 44px }
  .labels { display: block; margin-bottom: 6px }
  .branches, .labels span:last-child { display: none }
  .node { margin-top: 18px; padding: 15px 17px }
  .node::before { width: 1px; height: 23px; background: var(--tone); top: -23px; left: 50%; box-shadow: none }
  .result { margin-bottom: 4px }
  .evidence { flex-direction: column; align-items: stretch }
  .copy { justify-content: center }
  .steps { font-size: 13px }
  .steps span { font-size: 12px }
}
@media (prefers-reduced-motion: no-preference) {
  .source-stack g { transition: fill .16s, stroke .16s }
  .branches path { transition: stroke .2s, stroke-width .2s }
  .source { transition: border-color .15s, background .15s, box-shadow .15s }
}
@media (prefers-reduced-motion: reduce) { * { transition: none !important } }
`;
