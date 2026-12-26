// Keep the selected source and destination aligned across the three runs.
export const reviewStyles = `
body { max-width: 1130px; padding: 0 clamp(14px,4vw,56px) 24px }
header { min-height: 68px; flex-direction: row; align-items: center; gap: 8px; padding: 0 }
nav { display: flex; gap: 2px; padding: 3px; border-radius: 10px; background: #eceeea }
nav button { font-size: 14px; font-weight: 560; padding: 8px 16px; border-radius: 7px; color: var(--muted); white-space: nowrap }
nav [aria-pressed=true] { background: var(--teal); color: var(--teal-ink); font-weight: 620 }
.verdict { margin: 26px 0 12px }
.verdict small { margin-left: auto; font-size: 13px; color: var(--muted) }
.verdict i { font-style: normal }
.verdict strong { min-width: 7ch }
h1 { font-size: clamp(32px,5vw,46px); letter-spacing: -.04em; margin-bottom: 16px }
.subject, .result { white-space: nowrap }
.missing .branches { stroke-dasharray: 5 5; clip-path: inset(0 16% 0 0) }
.missing .node::before { background: #212426; border: 2px solid var(--bright); box-sizing: border-box }
.bar { margin-bottom: 16px }
.map { padding: 22px 4.5% 24px }
.route { display: flex; gap: 10px; align-items: center; color: var(--muted); font: 14px var(--mono) }
.route span { color: var(--ink) }
.route b { color: var(--tone); border-left: 1px solid var(--rule); padding-left: 12px }
.evidence { padding: 15px 24px; justify-content: space-between; flex-direction: row; align-items: center }
.run-info { border: 0; background: none; box-shadow: none; margin: 0; border-radius: 0 }
.run-info summary { width: fit-content; padding: 10px 0; gap: 5px; color: var(--muted); font-size: 14px; font-weight: 550 }
.run-info summary:hover { background: none; color: var(--ink) }
.run-info dl { display: grid; grid-template-columns: auto 1fr; gap: 12px 24px; margin: 4px 0 12px;
  border-top: 1px solid var(--rule); padding-top: 16px; font-size: 14px }
.run-info dt { color: var(--muted) }
.run-info dd { margin: 0; min-width: 0; overflow-wrap: anywhere }
.run-info code { font: 13px var(--mono) }
@media (max-width: 760px) {
  .bar { flex-direction: row; align-items: center; gap: 6px; margin-bottom: 10px }
  .bar > span { font-size: 12px; white-space: nowrap }
  .filters { gap: 18px; width: auto }
  .map { padding: 20px 3% }
  .labels,.diagram { display: grid; grid-template-columns: 60% 40% }
  .labels { margin-bottom: 10px }
  .labels span:last-child,.branches,.check { display: block }
  .check + .icon { margin-left: 0 }
  .batch { display: grid }
  .node { margin: 0; padding: 21px 17px }
  .node::before { width: 10px; height: 10px; left: -5px; top: calc(50% - 5px);
    background: var(--bright); box-shadow: 0 0 0 2px #212426 }
  .source button { gap: 7px; padding: 0 10px }
  .source small { font-size: 12px; max-width: 48% }
  .pager button { width: 36px; height: 36px }
  .evidence { padding: 14px 16px }
  .node strong { font-size: 21px }
  .node .result { font-size: 14px }
}
@media (max-width: 620px) {
  header { min-height: 62px }
  .brand b { font-size: 22px; padding-right: 9px; margin-right: 9px }
  .brand, .filters button { font-size: 13px }
  nav button { font-size: 13px; padding: 8px 10px }
  .verdict { margin: 18px 0 8px; font-size: 13px }
  .verdict span, .verdict small { font-size: 12px }
  .verdict span { margin-left: 0; padding-left: 8px }
  h1 { font-size: clamp(28px,8.2vw,38px); min-height: 2.2em; margin-bottom: 10px; text-wrap: balance }
  .filters { gap: 14px }
  .filters b { margin-left: 2px; padding: 2px 5px }
  .source small { display: none }
  .check { font-size: 12px }
  .labels { font-size: 10px; letter-spacing: .045em }
  .batch { grid-template-columns: 71% 29% }
  .branches { width: 29% }
  .source button { font-size: 12px; padding: 0 6px; gap: 6px }
  .source .icon { width: 15px }
  .node { padding: 16px 10px }
  .node strong { font-size: 17px }
  .node .result { font-size: 11px; gap: 5px }
  .route { font-size: 12px; gap: 6px }
  .route b { padding-left: 6px }
  .copy { padding: 10px; gap: 6px; font-size: 13px }
}
@media (max-width: 480px) {
  .brand span { display: none }
  .brand b { border: 0; padding: 0; margin: 0 }
  .filters { gap: 10px }
  .bar > span b:first-child { margin: 0 }
  .bar { gap: 3px }
  summary { gap: 8px; padding-inline: 12px }
  .verdict { min-height: 32px }
  .verdict small { max-width: 72px; flex: none; text-align: right; line-height: 1.3 }
  .verdict i { display: none }
  .missing .branches { clip-path: inset(0 28% 0 0) }
  .route { white-space: nowrap }
  .copy span { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden }
  .copy { width: 42px; height: 42px }
  .copy.copied { background: var(--teal-text); color: white }
  .evidence { padding: 10px 12px; gap: 4px }
}
@media (max-width: 390px) {
  .filters { gap: 8px }
  .filters button, .bar > span { font-size: 11px }
  .filters b { font-size: 11px; margin: 0; padding: 2px 3px }
  summary { gap: 6px; padding-inline: 10px }
  .check { font-size: 11px }
  .severity { font-size: 12px; gap: 5px }
  .verdict { gap: 5px }
  .brand { font-size: 12px }
  .brand b { font-size: 20px }
  nav button { font-size: 12px; padding-inline: 7px }
  .verdict small, .verdict span { font-size: 11px }
  .source .icon { display: none }
  .route { font-size: 11px; gap: 4px }
  .labels { font-size: 9px }
}
@media (prefers-reduced-motion: no-preference) {
  .branches path.active { animation: select-path .25s ease-out }
  @keyframes select-path { from { stroke-width: 4 } to { stroke-width: 2.4 } }
}
`;
